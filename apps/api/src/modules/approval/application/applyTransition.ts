import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import { appEvents } from '@/shared/events/appEvents.js';
import type { ApprovalRequest } from '../domain/approvalRequest.entity.js';
import type { ApprovalRequestRepositoryPort, ApprovalTransition } from '../domain/approvalRequest.repository.port.js';
import type { ApprovalKindRegistry } from './approvalKindRegistry.js';

/**
 * The one way a request changes status after submission: the conditional write and the owning
 * module's `onStatusChange` commit in a single transaction, so the two can never disagree. A
 * write that loses a race (status or cycle moved on) becomes a 409 and nothing is committed.
 */
export async function applyTransition(
  deps: { requests: ApprovalRequestRepositoryPort; kinds: ApprovalKindRegistry; transactions: TransactionRunnerPort },
  request: ApprovalRequest,
  change: ApprovalTransition,
  /** `MANAGER_CHAIN` advance only: the manager whose turn it now is, for the announcement. */
  nextApproverId: string | null = null,
): Promise<ApprovalRequest> {
  const kind = deps.kinds.get(request.kind);
  const updated = await deps.transactions.run(async (ctx) => {
    const expected = { status: request.status, cycle: request.cycle, lastApproverId: request.lastApproverId ?? null };
    const updated = await deps.requests.transition(request.id, expected, change, ctx);
    if (!updated) throw AppError.conflict('Someone else acted on this request first. Reload it.');
    // A chain request passed up to the next manager has not changed status: the owning module is told of the final answer only.
    const passedUp = request.workflow === 'MANAGER_CHAIN' && !!change.lastApproverId && updated.status === 'SUBMITTED';
    if (!passedUp) await kind.onStatusChange?.(
      {
        requestId: updated.id,
        kind: updated.kind,
        recordId: updated.recordId,
        submitterId: updated.submitterId,
        previousStatus: request.status,
        status: updated.status,
        action: change.action,
        request: updated,
      },
      ctx,
    );
    return updated;
  });
  // After the commit, so a retried transaction never announces twice. The submitter hears the answer; not when they gave it themselves.
  if ((updated.status === 'APPROVED' || updated.status === 'REJECTED') && (change.action.authority === 'AUTO' || change.action.actorId !== updated.submitterId)) {
    appEvents.emit('approval.decided', {
      kind: updated.kind,
      recordId: updated.recordId,
      submitterId: updated.submitterId,
      status: updated.status,
      comment: change.action.comment,
      actorId: change.action.actorId,
      auto: change.action.authority === 'AUTO',
    });
  }
  // A chain request passed up to the next manager: tell that manager it is their turn, and the submitter where it is.
  if (updated.workflow === 'MANAGER_CHAIN' && change.lastApproverId && updated.status === 'SUBMITTED' && nextApproverId) {
    appEvents.emit('approval.advanced', { kind: updated.kind, recordId: updated.recordId, submitterId: updated.submitterId, actorId: change.action.actorId, nextApproverId, comment: change.action.comment });
  }
  if (updated.status === 'REOPENED') {
    appEvents.emit('approval.reopened', { kind: updated.kind, recordId: updated.recordId, submitterId: updated.submitterId, actorId: change.action.actorId, comment: change.action.comment });
  }
  return updated;
}
