import { isFieldDay, type WorkingType } from '@edhas/contracts';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { ApprovalStatus } from '@/modules/approval/approval.public.js';
import type { DcrRepositoryPort } from '../../domain/dcr.repository.port.js';
import type { PlanningPort } from '../../domain/planning.port.js';
import type { ExpenseRepositoryPort } from '../../domain/records.repository.port.js';
import type { TerritoryPort } from '../../domain/territory.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { readConfig, parsePositiveInt, type ConfigReader } from '@/shared/config/readConfig.js';
import { asSeenFromHome, calculatePlaceTaDa, calculateTaDa, type AutoExpense, type PayRates } from '../taDaCalculator.js';

/** Past the manager: the claim is accepted, so TA/DA exists. */
const APPROVED_STATUSES: ReadonlySet<ApprovalStatus> = new Set(['MANAGER_APPROVED', 'APPROVED']);
/** Back out of approval: an unpaid computed claim no longer counts. */
const WITHDRAWN_STATUSES: ReadonlySet<ApprovalStatus> = new Set(['REJECTED', 'REOPENED', 'WITHDRAWN']);

/**
 * TA/DA over a DCR's life (LLD field-activity.md, *When TA/DA is generated*), run from the approval module's
 * status-change hook, inside its transaction:
 *
 * - Once the DCR is past the manager (`MANAGER_APPROVED`, or `APPROVED` for a submitter with no manager or an
 *   Admin override), the server computes the `AUTO` rows from the day's Plan, the Routes and the Pay Band — never
 *   from anything the phone sent — and writes them `UNPAID`. Only if the DCR has no live `AUTO` rows yet, so a
 *   second hook for the same approval, or `MANAGER_APPROVED → APPROVED`, adds nothing.
 * - If it goes back (Admin's final rejection, a reopen, a withdrawal), its `UNPAID` `AUTO` rows are `CANCELLED`;
 *   a `PAID` one is left. A later approval after a resubmission generates fresh rows.
 * - The DCR's rows carry `accepted` while it stands past the manager, which is what the Accountant's list and
 *   mark-paid rest on. `MANUAL` expenses are otherwise never touched here.
 */
export class TaDaLifecycle {
  constructor(
    private readonly dcrs: DcrRepositoryPort,
    private readonly planning: PlanningPort,
    private readonly territory: TerritoryPort,
    private readonly users: UserDirectoryPort,
    private readonly expenses: ExpenseRepositoryPort,
    private readonly config: ConfigReader,
  ) {}

  async onStatusChange(dcrId: string, status: ApprovalStatus, ctx: TransactionContext, now: Date = new Date()): Promise<void> {
    if (WITHDRAWN_STATUSES.has(status)) {
      await this.expenses.cancelUnpaidAuto(dcrId, ctx);
      await this.expenses.setAccepted(dcrId, false, ctx);
      return;
    }
    if (APPROVED_STATUSES.has(status)) {
      // The claim is accepted: the MR's manual rows become auditable and payable, and the computed ones are written.
      await this.expenses.setAccepted(dcrId, true, ctx);
      await this.generate(dcrId, ctx, now);
    }
  }

  private async generate(dcrId: string, ctx: TransactionContext, now: Date): Promise<void> {
    const dcr = await this.dcrs.findById(dcrId);
    if (!dcr) return;
    if (await this.expenses.hasActiveAuto(dcrId, ctx)) return;
    // No Plan for the day, nothing to compute from: a gap for the Accountant's audit, not a number to invent.
    const day = await this.planning.getDailyPlanDay(dcr.userId, dcr.reportDate);
    if (!day) return;
    const rates = await this.users.getPayBandRates(dcr.userId);
    const maxKm = await readConfig(this.config, 'TA_MAX_KM', parsePositiveInt(5000));
    const rows =
      (await this.fromTo(dcr.userId, day, rates, maxKm)) ??
      calculateTaDa(
        day.workingType as WorkingType,
        isFieldDay(day.workingType as WorkingType) ? await Promise.all(day.routeIds.map((id) => this.territory.getRoute(id))) : [],
        day.routeIds,
        rates,
        maxKm,
        day.dayKind ?? 'NORMAL',
      );
    for (const row of rows) {
      await this.expenses.create(
        { dcrId, userId: dcr.userId, reportDate: dcr.reportDate, routeId: row.routeId, type: row.type, source: 'AUTO', amountPaise: row.amountPaise, remarks: null, paymentStatus: 'UNPAID', accepted: true, monthApproved: false, distanceFlag: row.distanceFlag, paidBy: null, paidAt: null, clientId: null, recordedAt: now },
        ctx,
      );
    }
  }

  /**
   * A day planned From → To (decision-log 2026-11-26): TA/DA measured against the HQ the employee is based in. `null` — the route rules
   * apply instead — for a day from before places, or when a place or the employee's HQ can't be found.
   */
  private async fromTo(userId: string, day: { workingType: string; routeIds: string[]; fromPlaceId?: string | null; toPlaceId?: string | null; returnDay?: boolean | null }, rates: PayRates, maxKm: number): Promise<AutoExpense[] | null> {
    if (!day.fromPlaceId || !day.toPlaceId || !isFieldDay(day.workingType as WorkingType)) return null;
    const [rawFrom, rawTo, home] = await Promise.all([this.territory.getPlace(day.fromPlaceId), this.territory.getPlace(day.toPlaceId), this.territory.getUserHq(userId)]);
    if (!rawFrom || !rawTo || !home) return null;
    // A town of another HQ reached by an Ex-station route from the home town counts as a near town (2026-11-29).
    const town = rawFrom.hqId !== home.hqId || rawTo.hqId !== home.hqId ? await this.territory.getHqTown(home.hqId) : null;
    const fromHome = async (p: typeof rawFrom) => (town && p.hqId !== home.hqId ? await this.territory.findRouteBetween(town.id, p.id) : null);
    const [fromRoute, toRoute] = await Promise.all([fromHome(rawFrom), fromHome(rawTo)]);
    const from = asSeenFromHome(rawFrom, home.hqId, fromRoute);
    const to = asSeenFromHome(rawTo, home.hqId, toRoute);
    // The route the plan kept, else the one between the places now; a day at one place is paid, if at all, on the route that reaches it.
    const route = day.fromPlaceId === day.toPlaceId ? null : day.routeIds[0] ? await this.territory.getRoute(day.routeIds[0]) : await this.territory.findRouteBetween(day.fromPlaceId, day.toPlaceId);
    // A day at a near town of another HQ is paid on the route from the home town to it.
    const nearTown = day.fromPlaceId === day.toPlaceId && to !== rawTo ? toRoute : null;
    const anchor = day.fromPlaceId === day.toPlaceId && !nearTown ? await this.territory.anchorRouteForPlace(day.toPlaceId) : null;
    const homeRoute = nearTown ?? (anchor ? await this.territory.getRoute(anchor) : null);
    // A route outside the home HQ is theirs only as an onward route (2026-12-08); a manager on a team member's route is paid as before.
    const onwardSideTrip =
      route !== null && route.routeType !== 'OUT_STATION' && rawFrom.hqId !== home.hqId && rawTo.hqId !== home.hqId && (await this.territory.listRoutesForUser(userId)).some((r) => r.id === route.id);
    return calculatePlaceTaDa({ workingType: day.workingType as WorkingType, from, to, ownHqId: home.hqId, route, homeRoute, rates, maxKm, returnDay: day.returnDay, onwardSideTrip });
  }
}
