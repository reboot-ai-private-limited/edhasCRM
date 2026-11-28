import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { ApprovalAction, ApprovalRequest, ApprovalStatus, ApprovalWorkflow } from './approvalRequest.entity.js';

export interface ApprovalTransition {
  status: ApprovalStatus;
  decidedAt: Date | null;
  action: ApprovalAction;
  /** Set only by a resubmission, which starts a new cycle (and so starts a chain again from the first manager). */
  newCycle?: { cycle: number; workflow: ApprovalWorkflow; submittedAt: Date };
  /** `MANAGER_CHAIN`: an approval that passes the request up to the next manager records who approved. */
  lastApproverId?: string;
}

/**
 * The state a write was decided against. Status alone isn't enough: withdraw + resubmit brings a
 * request back to `SUBMITTED` on a new cycle, and a decision read on the old cycle must not land.
 */
export interface ExpectedState {
  status: ApprovalStatus;
  cycle: number;
  /** The chain position the decision was made at, so two approvals of the same level can't both advance it. Null/absent = no one has approved yet. */
  lastApproverId?: string | null;
}

export interface ApprovalListFilter {
  statuses?: ApprovalStatus[] | undefined;
  kinds?: string[] | undefined;
  submitterIds?: string[] | undefined;
  submittedFrom?: Date | undefined;
  submittedTo?: Date | undefined;
  /** `auto`: approved automatically (approval not required); `person`: every request that was not. */
  approval?: 'auto' | 'person' | undefined;
  /**
   * Requests whose turn is with the manager of one of these people: a request still at the first step (its submitter is one of them), or a chain
   * request whose last approver is. A manager passes their direct reports here to get exactly what waits on them, on every workflow.
   */
  awaitingManagerOf?: string[] | undefined;
}

export interface ApprovalListPage {
  /** Omit to get every match (callers cap this themselves). */
  page?: number;
  pageSize?: number;
  /** By `submittedAt`: queues show the longest-waiting first, history screens the newest. */
  sortOrder: 'asc' | 'desc';
}

export interface ApprovalRequestRepositoryPort {
  list(filter: ApprovalListFilter, page: ApprovalListPage): Promise<{ items: ApprovalRequest[]; total: number }>;
  findById(id: string): Promise<ApprovalRequest | null>;
  findByRecord(kind: string, recordId: string): Promise<ApprovalRequest | null>;
  /** The requests of one kind for these records, in one query; a record with no request is simply absent. */
  findByRecords(kind: string, recordIds: string[]): Promise<ApprovalRequest[]>;
  /** Throws a 409 if a request for this (kind, recordId) already exists. */
  create(input: Omit<ApprovalRequest, 'id'>, ctx?: TransactionContext): Promise<ApprovalRequest>;
  /** Removes the request for a record, with its history. For a record that is itself being deleted. */
  deleteByRecord(kind: string, recordId: string, ctx?: TransactionContext): Promise<void>;
  /**
   * Applies `change` and appends its action — only if the request is still in `expected` status
   * and cycle. Returns null when it isn't: someone else acted first.
   */
  transition(
    id: string,
    expected: ExpectedState,
    change: ApprovalTransition,
    ctx?: TransactionContext,
  ): Promise<ApprovalRequest | null>;
}
