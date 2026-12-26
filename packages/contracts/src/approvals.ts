/**
 * Approval requests over HTTP. One row shape serves the open queue (`/inbox`), the History (`/all`) and the
 * manager lists, so the portal and the app render one component. Dates are ISO strings on the wire.
 */
export const APPROVAL_STATUSES = ['SUBMITTED', 'MANAGER_APPROVED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REOPENED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** What Admin may do with one kind of request, and why not when it may not. A string is the reason, said on the settings screen. */
export interface ApprovalKindRouting {
  /** The name people know it by, as on the Approvals screen. */
  label: string;
  /** `always`: only the manager ever decides it, so "ends at the manager" has nothing to change. `optional`: it has a final HR/Admin stage Admin may drop. */
  managerOnly: 'always' | 'optional';
  /** `true`: it may be sent up every manager in turn. Otherwise why it may not. */
  chain: true | string;
  /** `true`: it may be approved the moment it is submitted. Otherwise why it may not. */
  autoApprove: true | string;
}

/**
 * Every kind of request that goes through approval, in the order of the Approvals screen, with what each may be switched to. This is the one
 * table: the settings screen offers exactly these (all of them, the ones that may not be chosen greyed out with their reason), the server
 * refuses what the table refuses, and each owning module registers its kind with `approvalRoutableAs`, so they cannot disagree. Add a kind
 * here when an owning module registers a new one; turn a mode on for a kind by changing it here AND making the owner ready for it.
 */
export const APPROVAL_KIND_ROUTING: Readonly<Record<string, ApprovalKindRouting>> = {
  DAILY_PLAN: { label: 'Daily plan', managerOnly: 'always', chain: 'Its deadline is the same day, so a long chain would run past it.', autoApprove: true },
  DCR: { label: 'Daily report', managerOnly: 'optional', chain: 'Its TA/DA is created at the manager’s approval, and there are many reports a day.', autoApprove: true },
  MONTHLY_PLAN: { label: 'Monthly plan', managerOnly: 'always', chain: 'Not offered yet: the employee cannot log days until the top manager approves.', autoApprove: true },
  EXPENSE_MONTH: { label: 'Monthly expenses', managerOnly: 'always', chain: 'Not offered yet: the approval deadline is only checked at the top.', autoApprove: true },
  SECONDARY_SALES: { label: 'Secondary sales', managerOnly: 'always', chain: 'A manager’s team report needs the MR reports approved first.', autoApprove: 'A manager’s team report is built from approved MR reports.' },
  DOCTOR_SALES: { label: 'Doctor-wise sales', managerOnly: 'always', chain: 'A manager’s team total is built from approved MR reports.', autoApprove: true },
  LEAVE: { label: 'Leave', managerOnly: 'optional', chain: 'HR still gives the final approval, which a chain does not have yet.', autoApprove: 'Leave balances and payroll depend on a real decision.' },
  NEW_DOCTOR: { label: 'New doctor', managerOnly: 'always', chain: true, autoApprove: true },
  NEW_CHEMIST: { label: 'New chemist', managerOnly: 'always', chain: true, autoApprove: true },
  DOCTOR_SERVICE: { label: 'Doctor service', managerOnly: 'always', chain: true, autoApprove: true },
};

/** Kind → the name people know it by. */
export const APPROVAL_KIND_LABEL: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(APPROVAL_KIND_ROUTING).map(([kind, r]) => [kind, r.label]));

/** The routings an owning module declares for its kind: what Admin may switch it to, from the table above. */
export function approvalRoutableAs(kind: string): Array<'FULL_CHAIN' | 'AUTO_APPROVE'> {
  const r = APPROVAL_KIND_ROUTING[kind];
  return [...(r?.chain === true ? (['FULL_CHAIN'] as const) : []), ...(r?.autoApprove === true ? (['AUTO_APPROVE'] as const) : [])];
}

/** Whether a request needs the final stage at all, fixed for each cycle when it is submitted. */
export type ApprovalWorkflow = 'MANAGER_THEN_FINAL' | 'MANAGER_ONLY' | 'MANAGER_CHAIN';

export type ApprovalActionType = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'WITHDRAW' | 'RESUBMIT' | 'REOPEN';

/** Why the actor was allowed to act: an Admin approving over the manager's head says so. */
export type ApprovalAuthority = 'SUBMITTER' | 'MANAGER' | 'ADMIN_OVERRIDE' | 'TOP_OF_CHAIN' | 'FINAL' | 'AUTO';

export interface ApprovalPersonDto {
  id: string;
  employeeCode: string;
  name: string;
}

export interface ApprovalActionDto {
  action: ApprovalActionType;
  authority: ApprovalAuthority;
  actorRole: string;
  /** Required on a rejection. */
  comment: string | null;
  at: string;
  /** The status the request moved to. */
  resultingStatus: ApprovalStatus;
  /** Which submission round this belongs to (1 = the first). */
  cycle: number;
  actor: ApprovalPersonDto | null;
}

/** One row of `GET /approvals/inbox` and `GET /approvals/all`. */
export interface ApprovalInboxItemDto {
  id: string;
  /** `NEW_DOCTOR`, `LEAVE`, `DCR`, … registered by the owning module. */
  kind: string;
  /** The owning module's record id. */
  recordId: string;
  status: ApprovalStatus;
  workflow: ApprovalWorkflow;
  cycle: number;
  submittedAt: string;
  decidedAt: string | null;
  submitter: ApprovalPersonDto | null;
  /** What the request is about (a doctor's name and place); null for a kind that does not say. */
  subject: { title: string; subtitle: string | null } | null;
  lastAction: ApprovalActionDto;
  /** Whether the caller may approve or reject it right now. */
  canAct: boolean;
  /** `MANAGER_CHAIN` only, while it waits: the manager whose turn it is; null on every other workflow. */
  awaiting: ApprovalPersonDto | null;
  /** `MANAGER_CHAIN`: which manager's turn this is, 1 being the employee's own manager. 1 on every other workflow. */
  level: number;
  /** When the current approver's turn ends (`APPROVAL_SLA_DAYS`); null once decided. */
  dueAt: string | null;
  /** Past `dueAt` and still open — a flag only; Admin can always act. */
  overdue: boolean;
}

/** `GET /approvals/:id`: the row, with the full named history and what the caller may do. */
export interface ApprovalDetailDto extends ApprovalInboxItemDto {
  history: ApprovalActionDto[];
  canWithdraw: boolean;
  canReopen: boolean;
}

/** `cycle` is the one displayed: a request resubmitted since then is a 409 telling you to reload. */
export interface ApproveDto {
  cycle: number;
  comment?: string;
}
export interface RejectDto {
  cycle: number;
  /** Required. */
  comment: string;
}
export interface ReopenDto {
  /** Required. */
  comment: string;
  /** How long the person has to send it again: `30m`, `1h` (default) or `12h`. Only a plan (Daily or Tour) uses it. */
  duration?: '30m' | '1h' | '12h';
}

export const MAX_BULK_DECISIONS = 100;

export interface BulkDecideDto {
  decision: 'APPROVE' | 'REJECT';
  requests: { id: string; cycle: number }[];
  /** Required when rejecting. */
  comment?: string;
}

export type BulkResultDto =
  | { requestId: string; ok: true; status: ApprovalStatus }
  | { requestId: string; ok: false; statusCode: number; message: string };

export interface BulkDecideResponseDto {
  results: BulkResultDto[];
}
