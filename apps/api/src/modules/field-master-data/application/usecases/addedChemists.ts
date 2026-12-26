import type { OutletLimits } from '../outletHolders.js';
import { isEditableBySubmitter } from '@/modules/approval/approval.public.js';
import type { TransactionContext, TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { parseBoolean, readConfigOr, type ConfigReader } from '@/shared/config/readConfig.js';
import { resolveOwnPlace } from '../requireActiveRoute.js';
import { AppError } from '@/shared/errors/AppError.js';
import { requireUniquePhone } from '../phoneUniqueness.js';
import { buildPaginatedResult, type PaginatedResult } from '@/shared/http/pagination.js';
import type { ApprovalsPort } from '../../domain/approvals.port.js';
import type { Chemist } from '../../domain/chemist.entity.js';
import type { ChemistAssignmentRepositoryPort } from '../../domain/chemistAssignment.repository.port.js';
import type { ChemistRepositoryPort } from '../../domain/chemist.repository.port.js';
import { DuplicateRecordError } from '../../domain/duplicateRecord.error.js';
import type { GeoPoint, PageQuery } from '../../domain/masterStatus.js';
import type { TerritoryPort } from '../../domain/territory.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import { NEW_CHEMIST_KIND } from '../chemistApproval.js';

/** The request states in which the employee may delete what they added: withdrawn, or not approved. */
const DELETABLE = ['WITHDRAWN', 'REJECTED'];

/** What an employee fills when adding a Chemist: no status — that comes from the approval. */
export interface AddedChemistInput {
  /** The place (2026-11-26). The phone still sends a route: its To place is used. One of the two is needed. */
  placeId?: string | undefined;
  routeId?: string | undefined;
  name: string;
  address: string;
  /** Required by the API's request schema (`addChemistBodySchema`). */
  phone?: string | null;
  /** The phone's GPS when the employee added the Chemist — becomes the registered location until Admin corrects it. */
  location: GeoPoint;
}

export type AddedChemistView = Chemist & {
  approval: { requestId: string; cycle: number; status: string } | null;
  /** Whether the person who added it holds it now (2026-12-08): approval alone doesn't give it to them. */
  assignedToMe?: boolean;
};

/**
 * An employee adds a Chemist — the same flow as adding a Doctor: the Chemist is created `pending` and submitted
 * as a `NEW_CHEMIST` request in one transaction, so it never exists without its request. Offline-first: the phone
 * sends a `clientRequestId` with the create, and a retry of the same one returns the Chemist already made.
 */
export class AddedChemists {
  constructor(
    private readonly chemists: ChemistRepositoryPort,
    private readonly territory: TerritoryPort,
    private readonly approvals: ApprovalsPort,
    private readonly transactions: TransactionRunnerPort,
    private readonly users: UserDirectoryPort,
    private readonly config: ConfigReader,
    /** The per-employee chemist limit (2026-11-29). */
    private readonly limits: OutletLimits | null = null,
    private readonly assignments: Pick<ChemistAssignmentRepositoryPort, 'isAssigned'> | null = null,
  ) {}

  /** `created: false` means this was a retry of an earlier, successful create. */
  async add(userId: string, input: AddedChemistInput & { clientRequestId: string }): Promise<{ chemist: AddedChemistView; created: boolean }> {
    const earlier = await this.chemists.findByClientRequest(userId, input.clientRequestId);
    if (earlier) return { chemist: await this.view(earlier), created: false };

    await this.requireMayAdd(userId);
    const placed = { ...input, ...(await resolveOwnPlace(this.territory, userId, input)) };
    try {
      const created = await this.transactions.run((ctx) => this.insertAndSubmit(userId, placed, ctx));
      return { chemist: await this.view(created), created: true };
    } catch (err) {
      if (!(err instanceof DuplicateRecordError)) throw err;
      // A racing retry of the same create got there first — hand back its Chemist.
      const winner = await this.chemists.findByClientRequest(userId, input.clientRequestId);
      if (!winner) throw AppError.conflict('This chemist was added at the same time. Reload and try again.');
      return { chemist: await this.view(winner), created: false };
    }
  }

  /** The same create, inside a transaction the caller already opened — the sync push's, for a Chemist added offline. */
  async addWithin(userId: string, input: AddedChemistInput & { clientRequestId: string }, ctx: TransactionContext): Promise<Chemist> {
    const earlier = await this.chemists.findByClientRequest(userId, input.clientRequestId);
    if (earlier) return earlier;
    await this.requireMayAdd(userId);
    return this.insertAndSubmit(userId, { ...input, ...(await resolveOwnPlace(this.territory, userId, input)) }, ctx);
  }

  private async insertAndSubmit(userId: string, input: AddedChemistInput & { clientRequestId: string; placeId: string; routeId: string }, ctx: TransactionContext): Promise<Chemist> {
    await requireUniquePhone((phone, exclude) => this.chemists.findByPhone(phone, exclude), input.phone, 'chemist');
    const { clientRequestId, location, ...fields } = input;
    const chemist = await this.chemists.createProposed(
      { phone: null, ...fields, location, capturedLocation: location, clientRequestId, status: 'pending', addedBy: userId, approvedAt: null },
      ctx,
    );
    await this.approvals.submit({ kind: NEW_CHEMIST_KIND, recordId: chemist.id, submitterId: userId }, ctx);
    return chemist;
  }

  /** After a rejection, withdrawal or Admin reopen: change the Chemist and resubmit it as a new cycle. */
  async edit(userId: string, chemistId: string, input: AddedChemistInput): Promise<AddedChemistView> {
    const existing = await this.chemists.findById(chemistId);
    if (!existing || existing.addedBy !== userId || existing.clientRequestId === null) throw AppError.notFound('No such chemist.');
    const request = await this.approvals.getForRecord(NEW_CHEMIST_KIND, existing.id);
    if (!request || !isEditableBySubmitter(request.status)) {
      throw AppError.conflict(
        request?.status === 'APPROVED'
          ? 'This chemist is approved and can’t be changed. Ask Admin.'
          : 'This chemist is waiting for approval and can’t be changed. Withdraw it first.',
      );
    }
    await this.requireMayAdd(userId);
    const moved = input.placeId !== undefined ? input.placeId !== existing.placeId : input.routeId !== undefined && input.routeId !== existing.routeId;
    const where = moved ? await resolveOwnPlace(this.territory, userId, input) : { placeId: existing.placeId, routeId: existing.routeId };
    await requireUniquePhone((phone, exclude) => this.chemists.findByPhone(phone, exclude), input.phone, 'chemist', existing.id);

    const updated = await this.transactions.run(async (ctx) => {
      const { location, ...fields } = { ...input, ...where };
      const chemist = await this.chemists.update(existing.id, { ...fields, location, capturedLocation: location }, ctx);
      if (!chemist) throw AppError.notFound('No such chemist.');
      await this.approvals.submit({ kind: NEW_CHEMIST_KIND, recordId: chemist.id, submitterId: userId }, ctx);
      return chemist;
    });
    return this.view(updated);
  }

  /** The employee deletes a chemist they added that was withdrawn or not approved (2026-11-28): it and its request go for good. */
  async discard(userId: string, chemistId: string): Promise<{ id: string }> {
    const existing = await this.chemists.findById(chemistId);
    if (!existing || existing.addedBy !== userId || existing.clientRequestId === null) throw AppError.notFound('No such chemist.');
    const request = await this.approvals.getForRecord(NEW_CHEMIST_KIND, existing.id);
    if (existing.status === 'active' || !request || !DELETABLE.includes(request.status)) {
      throw AppError.conflict(
        request?.status === 'APPROVED' || existing.status === 'active'
          ? 'This chemist is approved and can’t be deleted. Ask Admin.'
          : 'Only a chemist that was withdrawn or not approved can be deleted. Withdraw it first.',
      );
    }
    await this.transactions.run(async (ctx) => {
      if (!(await this.chemists.deleteProposed(existing.id, ctx))) throw AppError.notFound('No such chemist.');
      await this.approvals.deleteForRecord(NEW_CHEMIST_KIND, existing.id, ctx);
    });
    return { id: existing.id };
  }

  /** The Chemists this employee added, any status, newest first — with where each one is in its approval. */
  async list(userId: string, page: PageQuery): Promise<PaginatedResult<AddedChemistView>> {
    const { items, total } = await this.chemists.listAdded(userId, page);
    const views = await Promise.all(
      items.map(async (c) => ({ ...(await this.view(c)), ...(this.assignments ? { assignedToMe: await this.assignments.isAssigned(userId, c.id) } : {}) })),
    );
    return buildPaginatedResult(views, total, page);
  }

  private async view(chemist: Chemist): Promise<AddedChemistView> {
    const request = await this.approvals.getForRecord(NEW_CHEMIST_KIND, chemist.id);
    return { ...chemist, approval: request && { requestId: request.id, cycle: request.cycle, status: request.status } };
  }

  /** A manager (someone with a team) may add a Chemist only while Admin has `MANAGER_CAN_ADD_CHEMISTS` on; read on every call, so turning it off applies at once. */
  private async requireMayAdd(userId: string): Promise<void> {
    if (!(await readConfigOr(this.config, 'MANAGER_CAN_ADD_CHEMISTS', parseBoolean, false)) && (await this.users.getDownline(userId)).length > 0) {
      throw AppError.forbidden('Managers can’t add chemists. Ask Admin.');
    }
    // At the per-employee limit (2026-11-29): their adds wait for approval and would come to them, so they count too.
    const overLimit = await this.limits?.problem(userId, 'chemists', { self: true });
    if (overLimit) throw AppError.conflict(overLimit, { field: 'limit', reason: 'CHEMIST_LIMIT' });
  }
}
