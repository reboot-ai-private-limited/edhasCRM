import { parseBoolean, readConfigOr, type ConfigReader } from '@/shared/config/readConfig.js';
import { AppError } from '@/shared/errors/AppError.js';
import { asSeenFromHome, placeDayKind } from '@/shared/pay/placeDay.js';
import { isFieldDay, type PlanDay } from '../domain/plan.js';
import type { RouteDirectoryPort } from '../domain/routeDirectory.port.js';

/**
 * A field day is one From → To along a route Admin typed (decision-log 2026-11-26). This fills in what the other half of a day implies:
 * - From and To given: the route between them, kept as the day's route (none when From = To, a day spent at one place). No route between
 *   them is refused: the day can't be planned until Admin adds one.
 * - From and To missing but exactly one route (an older phone): that route's two places.
 * Anything else is left for `assertPlanDay` and `PlanSubmitter.validateDays` to judge.
 */
export class PlanPlaces {
  constructor(
    private readonly routes: Pick<RouteDirectoryPort, 'findRouteBetween' | 'getRoute' | 'getPlace' | 'getUserHq' | 'getHqTown'>,
    private readonly config?: ConfigReader,
  ) {}

  async normalize<T extends PlanDay>(day: T, ownerId: string, field = ''): Promise<T> {
    if (!isFieldDay(day.workingType)) return day.workAt || day.returnDay != null ? { ...day, workAt: null, returnDay: null } : day;
    if (day.fromPlaceId && day.toPlaceId) {
      if (day.fromPlaceId === day.toPlaceId) return { ...day, routeIds: [], workAt: null, returnDay: null };
      const route = await this.routes.findRouteBetween(day.fromPlaceId, day.toPlaceId);
      if (!route) {
        throw AppError.badRequest('There is no route between these two places. Ask Admin to add one under Territory → Routes.', { field: `${field}toPlaceId` });
      }
      if (route.status !== 'active') throw AppError.conflict('The route between these two places is inactive.', { field: `${field}toPlaceId` });
      // The "Return day" switch exists on an Out-station route only (2026-12-07).
      return { ...day, routeIds: [route.id], returnDay: route.routeType === 'OUT_STATION' ? await this.returnDay(day, ownerId) : null };
    }
    if (!day.fromPlaceId && !day.toPlaceId && day.routeIds.length === 1) {
      const route = await this.routes.getRoute(day.routeIds[0]!);
      if (route?.fromPlaceId && route.toPlaceId) return { ...day, fromPlaceId: route.fromPlaceId, toPlaceId: route.toPlaceId };
    }
    return day;
  }

  normalizeAll<T extends PlanDay>(days: T[], ownerId: string, field: (i: number) => string): Promise<T[]> {
    return Promise.all(days.map((d, i) => this.normalize(d, ownerId, field(i))));
  }

  /**
   * An Out-station day is always a yes or a no (2026-12-07): what From and To say for this person (from away back home = yes), or — only
   * while `RETURN_DAY_CAN_BE_CHANGED` is on — what they switched it to.
   */
  private async returnDay(day: PlanDay, ownerId: string): Promise<boolean | null> {
    const canChange = this.config ? await readConfigOr(this.config, 'RETURN_DAY_CAN_BE_CHANGED', parseBoolean, false) : false;
    if (canChange && day.returnDay != null) return day.returnDay;
    const { getPlace, getUserHq, getHqTown } = this.routes;
    if (!getPlace || !getUserHq || !getHqTown) return null;
    const [from, to, home] = await Promise.all([getPlace.call(this.routes, day.fromPlaceId!), getPlace.call(this.routes, day.toPlaceId!), getUserHq.call(this.routes, ownerId)]);
    if (!from || !to || !home) return null;
    const town = from.hqId !== home.hqId || to.hqId !== home.hqId ? await getHqTown.call(this.routes, home.hqId) : null;
    const seen = async (p: typeof from) => asSeenFromHome(p, home.hqId, town && p.hqId !== home.hqId ? await this.routes.findRouteBetween(town.id, p.id) : null);
    return placeDayKind(await seen(from), await seen(to), home.hqId) === 'RETURN';
  }
}
