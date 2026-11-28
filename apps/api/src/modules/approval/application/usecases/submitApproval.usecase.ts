import type { TransactionContext } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import {
  isEditableBySubmitter,
  type ApprovalRequest,
  type ApprovalWorkflow,
} from '../../domain/approvalRequest.entity.js';
import type { ApprovalRequestRepositoryPort } from '../../domain/approvalRequest.repository.port.js';
import { parseManagerOnlyKinds, resolveRouting } from '../../domain/approvalRules.js';
import { AUTO_APPROVE_KINDS_KEY, FULL_CHAIN_KINDS_KEY, MANAGER_ONLY_KINDS_KEY, type ConfigProviderPort } from '../../domain/configProvider.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { ApprovalKindRegistry } from '../approvalKindRegistry.js';

export interface SubmitApprovalInput {
  kind: string;
  recordId: string;
  submitterId: string;
  /**
   * The owning module's switch says this kind needs no approval right now: the submission is recorded already `APPROVED`
   * (authority `AUTO`) and no approver ever sees it. The owning module runs its own follow-up, as for any submit.
   */
  autoApprove?: boolean;
}

/**
 * Called by an owning module when its record is submitted — the first time, or again after a
 * rejection, withdrawal or Admin reopen (a new cycle on the same request, history kept).
 *
 * `ctx` lets the owning module create/update its record and submit in one transaction. No
 * `onStatusChange` callback fires here: the owning module started this, so it already knows.
 */
export class SubmitApprovalUseCase {
  constructor(
    private readonly requests: ApprovalRequestRepositoryPort,
    private readonly users: UserDirectoryPort,
    private readonly kinds: ApprovalKindRegistry,
    private readonly config: ConfigProviderPort,
  ) {}

  async execute(input: SubmitApprovalInput, ctx?: TransactionContext): Promise<ApprovalRequest> {
    this.kinds.get(input.kind); // fail fast on an unregistered kind
    const submitter = await this.users.findUserSummary(input.submitterId);
    if (!submitter) throw AppError.badRequest('No such employee.', { field: 'submitterId' });

    const existing = await this.requests.findByRecord(input.kind, input.recordId);
    const routing = await this.routingFor(input.kind);
    // An auto-approved request keeps the kind's ordinary workflow: nobody is routed anywhere, and it reads like any other approved one.
    const workflow: ApprovalWorkflow = routing === 'AUTO_APPROVE' ? (this.kinds.get(input.kind).managerOnly ? 'MANAGER_ONLY' : 'MANAGER_THEN_FINAL') : routing;
    const now = new Date();
    const auto = input.autoApprove === true || routing === 'AUTO_APPROVE';
    const status = auto ? 'APPROVED' : 'SUBMITTED';
    const authority = auto ? 'AUTO' : 'SUBMITTER';

    const record = async (request: ApprovalRequest): Promise<ApprovalRequest> => {
      // Approved by the engine, so no decision will ever reach the owner's `onStatusChange`: run the follow-up it declared for this case.
      const onAutoApproved = this.kinds.get(input.kind).onAutoApproved;
      if (auto && onAutoApproved) {
        const action = request.history.at(-1);
        if (!action) throw AppError.internal('INTERNAL', { reason: 'APPROVAL_AUTO_WITHOUT_HISTORY' });
        await onAutoApproved(
          { requestId: request.id, kind: request.kind, recordId: request.recordId, submitterId: request.submitterId, previousStatus: 'SUBMITTED', status: 'APPROVED', action, request },
          ctx,
        );
      }
      return request;
    };

    if (!existing) {
      return record(await this.requests.create(
        {
          kind: input.kind,
          recordId: input.recordId,
          submitterId: input.submitterId,
          status,
          workflow,
          cycle: 1,
          submittedAt: now,
          decidedAt: auto ? now : null,
          history: [
            {
              action: 'SUBMIT',
              authority,
              actorId: submitter.id,
              actorRole: submitter.role,
              comment: null,
              at: now,
              resultingStatus: status,
              cycle: 1,
            },
          ],
        },
        ctx,
      ));
    }

    if (existing.submitterId !== input.submitterId) {
      throw AppError.forbidden('Only the employee who submitted this can resubmit it.');
    }
    if (!isEditableBySubmitter(existing.status)) {
      throw AppError.conflict(
        existing.status === 'APPROVED'
          ? 'This is already approved. Ask Admin to reopen it.'
          : 'This is already waiting for approval.',
      );
    }

    const cycle = existing.cycle + 1;
    const updated = await this.requests.transition(
      existing.id,
      { status: existing.status, cycle: existing.cycle, lastApproverId: existing.lastApproverId ?? null },
      {
        status,
        decidedAt: auto ? now : null,
        // Re-read, so a config change applies from the next cycle on — never mid-cycle.
        newCycle: { cycle, workflow, submittedAt: now },
        action: {
          action: 'RESUBMIT',
          authority,
          actorId: submitter.id,
          actorRole: submitter.role,
          comment: null,
          at: now,
          resultingStatus: status,
          cycle,
        },
      },
      ctx,
    );
    if (!updated) throw AppError.conflict('This request changed while you were resubmitting. Reload it.');
    return record(updated);
  }

  /** Re-read on every submit, so a settings change applies from the next submission on and never to one in flight. */
  private async routingFor(kind: string) {
    const [managerOnly, fullChain, autoApprove] = await Promise.all([
      this.config.get(MANAGER_ONLY_KINDS_KEY),
      this.config.get(FULL_CHAIN_KINDS_KEY),
      this.config.get(AUTO_APPROVE_KINDS_KEY),
    ]);
    return resolveRouting(this.kinds.get(kind), {
      managerOnly: parseManagerOnlyKinds(managerOnly),
      fullChain: parseManagerOnlyKinds(fullChain),
      autoApprove: parseManagerOnlyKinds(autoApprove),
    });
  }
}
