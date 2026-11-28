import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import { isOpen, type ApprovalRequest, type ApprovalStatus } from '../../domain/approvalRequest.entity.js';
import type { ApprovalRequestRepositoryPort } from '../../domain/approvalRequest.repository.port.js';
import { resolveAuthority, statusAfterApproval, turnHolderManagerId, type Actor } from '../../domain/approvalRules.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { ApprovalKindRegistry } from '../approvalKindRegistry.js';
import { applyTransition } from '../applyTransition.js';

export interface DecideApprovalInput {
  requestId: string;
  actor: Actor;
  decision: 'APPROVE' | 'REJECT';
  comment?: string | null | undefined;
  /**
   * The cycle the approver was looking at. Required over HTTP, so nobody approves a resubmission
   * they haven't seen; optional here for scripts and live checks.
   */
  expectedCycle?: number | undefined;
}

/** Approve or reject, as whichever authority `resolveAuthority` grants the actor right now. */
export class DecideApprovalUseCase {
  constructor(
    private readonly requests: ApprovalRequestRepositoryPort,
    private readonly users: UserDirectoryPort,
    private readonly kinds: ApprovalKindRegistry,
    private readonly transactions: TransactionRunnerPort,
  ) {}

  async execute(input: DecideApprovalInput): Promise<ApprovalRequest> {
    const request = await this.requests.findById(input.requestId);
    if (!request) throw AppError.notFound();
    if (input.expectedCycle !== undefined && input.expectedCycle !== request.cycle) {
      throw AppError.conflict('This was changed and resubmitted since you opened it. Reload it.');
    }
    if (!isOpen(request.status)) throw AppError.conflict(`This request is already ${request.status.toLowerCase()}.`);

    const comment = input.comment?.trim() || null;
    if (input.decision === 'REJECT' && comment === null) {
      throw AppError.badRequest('A reason is required to reject.', { field: 'comment' });
    }

    // Live, not snapshotted: whoever manages the submitter NOW is the Stage-1 approver. A
    // submitter who has since been deleted has no manager, so the final approvers can still act.
    const submitter = await this.users.findUserSummary(request.submitterId);
    // On a chain, whose turn it is follows the last approver up, not the submitter.
    const chain = request.workflow === 'MANAGER_CHAIN';
    const lastApprover = chain && request.lastApproverId ? await this.users.findUserSummary(request.lastApproverId) : null;
    const managerId = turnHolderManagerId(request, submitter?.managerId ?? null, lastApprover?.managerId ?? null);
    const authority = resolveAuthority(request, input.actor, managerId, this.kinds.get(request.kind));
    if (!authority) throw AppError.forbidden('You cannot approve or reject this request.');

    // The manager's manager, if any: that is who the request goes up to.
    const nextApproverId =
      chain && authority === 'MANAGER' && input.decision === 'APPROVE' ? ((await this.users.findUserSummary(input.actor.id))?.managerId ?? null) : null;
    const status: ApprovalStatus =
      input.decision === 'REJECT' ? 'REJECTED' : statusAfterApproval(authority, request.workflow, nextApproverId !== null);
    const now = new Date();

    return applyTransition({ requests: this.requests, kinds: this.kinds, transactions: this.transactions }, request, {
      status,
      decidedAt: isOpen(status) ? null : now,
      ...(chain && status === 'SUBMITTED' && { lastApproverId: input.actor.id }),
      action: {
        action: input.decision,
        authority,
        actorId: input.actor.id,
        actorRole: input.actor.role,
        comment,
        at: now,
        resultingStatus: status,
        cycle: request.cycle,
      },
    }, chain && status === 'SUBMITTED' ? nextApproverId : null);
  }
}
