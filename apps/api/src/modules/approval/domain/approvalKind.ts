import type { RoleName } from '@edhas/contracts';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { ApprovalAction, ApprovalRequest, ApprovalStatus } from './approvalRequest.entity.js';

/** What the owning module is told after every status change it didn't initiate itself. */
export interface ApprovalStatusChange {
  requestId: string;
  kind: string;
  recordId: string;
  submitterId: string;
  previousStatus: ApprovalStatus;
  status: ApprovalStatus;
  /** The action that caused the change, as appended to the history. */
  action: ApprovalAction;
  request: ApprovalRequest;
}

/** What a request is about, for a list row: "Dr Rao" over "Siliguri · Naxalbari". */
export interface ApprovalSubject {
  title: string;
  subtitle: string | null;
}

/** What an owning module declares about one kind of request when it registers it. */
export interface ApprovalKindDefinition {
  kind: string;
  /**
   * Who may act at the final stage. Always includes `ADMIN` (Admin is the superuser of every
   * workflow); Leave adds `HR`.
   */
  finalApproverRoles: RoleName[];
  /**
   * Who may decide at any stage, ahead of the manager (`ADMIN_OVERRIDE`), besides Admin, who always may. Must be a subset of
   * `finalApproverRoles`, so the kind's queue already lists the role. Plans add `HR`; Leave does not (manager, then HR).
   */
  overrideRoles?: RoleName[];
  /**
   * The kind never has a final stage: the manager's approval is the decision, whatever
   * `APPROVAL_MANAGER_ONLY_KINDS` says. For a kind whose design is "the manager decides" (no kind uses it today), as opposed to one Admin may relax later through that setting.
   */
  managerOnly?: boolean;
  /**
   * Which other routings Admin may switch this kind to (`APPROVAL_FULL_CHAIN_KINDS`, `APPROVAL_AUTO_APPROVE_KINDS`). A kind that does not
   * declare a mode is never routed that way, whatever those settings hold. The kind's own routing with both settings off is `managerOnly`, or
   * manager-then-final. Keep in step with `ROUTABLE_APPROVAL_KINDS` in the config module, which stops an unsuitable kind being listed at all.
   */
  routableAs?: Array<'FULL_CHAIN' | 'AUTO_APPROVE'>;
  /**
   * A field manager may reopen an approved request of someone below them, not only Admin (decision-log 2026-11-19): the Tour Plan, which the employee then
   * edits and sends again. Other kinds stay with Admin and the roles in `overrideRoles`.
   */
  managerReopen?: boolean;
  /** `false`: once sent, the submitter cannot pull it back (doctor-wise sales, 2026-12-08). Default: they may until someone acts. */
  submitterMayWithdraw?: boolean;
  /** What each record is about, for the rows of a list (one batched call per page); a record left out shows by its kind alone. */
  describeRecords?: (recordIds: string[]) => Promise<Map<string, ApprovalSubject>>;
  /**
   * Runs inside the same MongoDB transaction as the status change, on every decision, withdrawal
   * and reopen — not on submit/resubmit, which the owning module starts itself. Write through
   * `ctx` so both commit or neither does; throwing rolls the status change back too. May run
   * more than once on a transient-error retry, so keep it to database writes on `ctx` — no
   * notifications or other external side effects here.
   */
  onStatusChange?: (change: ApprovalStatusChange, ctx: TransactionContext) => Promise<void>;
  /**
   * Runs when a request is recorded already approved at submit (`APPROVAL_AUTO_APPROVE_KINDS`), where no decision follows and so
   * `onStatusChange` never fires: the same follow-up the owner does on an approval (a doctor becomes active, a plan is copied into its
   * Tour Plan, a month of expenses becomes payable). Same rules as `onStatusChange`: write through `ctx`, throwing rolls the submit back, no
   * external side effects. `change.status` is `APPROVED`, the action's authority is `AUTO`, and the submitter is the actor. Leave it unset for a
   * kind with nothing to do, or whose own submit already does it (the daily report).
   */
  onAutoApproved?: (change: ApprovalStatusChange, ctx: TransactionContext) => Promise<void>;
}
