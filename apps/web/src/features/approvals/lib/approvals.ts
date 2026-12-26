import type {
  ApprovalActionDto,
  ApprovalAuthority,
  ApprovalActionType,
  ApprovalInboxItemDto,
  ApprovalStatus,
  BulkDecideDto,
  BulkResultDto,
} from '@edhas/contracts';
import { MAX_BULK_DECISIONS } from '@edhas/contracts';
import type { BadgeTone } from '@/components/ui/Badge';
import { addDays } from '@/lib/dates';
import { businessDayStart, zoneOffset } from '@/lib/siteConfig';

// ── Kinds ──────────────────────────────────────────────────────────────────────────────────

/** What each request kind is called. A kind the portal does not know is shown humanised, never hidden. */
export const KIND_LABEL: Record<string, string> = {
  NEW_DOCTOR: 'New doctor',
  NEW_CHEMIST: 'New chemist',
  LEAVE: 'Leave',
  DCR: 'Daily report',
  DOCTOR_SERVICE: 'Doctor service',
  DAILY_PLAN: 'Daily plan',
  MONTHLY_PLAN: 'Monthly plan',
  EXPENSE_MONTH: 'Monthly expenses',
  SECONDARY_SALES: 'Secondary sales',
  DOCTOR_SALES: 'Doctor-wise sales',
};

export function kindLabel(kind: string): string {
  const known = KIND_LABEL[kind];
  if (known) return known;
  const words = kind.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Kinds whose subject is a day or month rather than a thing with a name: their row leads with who it is from, "Asha - Nov 2026". */
const PERIOD_KINDS = new Set(['DAILY_PLAN', 'DCR', 'MONTHLY_PLAN', 'EXPENSE_MONTH', 'SECONDARY_SALES', 'DOCTOR_SALES']);
const leadsWithEmployee = (item: Pick<ApprovalInboxItemDto, 'kind' | 'subject' | 'submitter'>) => PERIOD_KINDS.has(item.kind) && !!item.subject && !!item.submitter;

/** What a row is called: the record's own name when its kind gives one (a doctor), "Employee - Nov 2026" for a plan, report or month, else the kind ("Leave"). */
export function requestTitle(item: Pick<ApprovalInboxItemDto, 'kind' | 'subject' | 'submitter'>): string {
  if (leadsWithEmployee(item)) return `${item.submitter!.name} - ${item.subject!.title}`;
  return item.subject?.title ?? kindLabel(item.kind);
}

/** The line under a row's title: the kind when the title is the record's name, then the place and who sent it. */
export function requestDetail(item: Pick<ApprovalInboxItemDto, 'kind' | 'subject' | 'submitter' | 'cycle'>): string {
  const sender = item.submitter ? (leadsWithEmployee(item) ? item.submitter.employeeCode : `${item.submitter.name} · ${item.submitter.employeeCode}`) : 'Unknown employee';
  return [item.subject ? kindLabel(item.kind) : null, item.subject?.subtitle, sender, item.cycle > 1 ? `resubmitted (round ${item.cycle})` : null]
    .filter(Boolean)
    .join(' · ');
}

/** The shortest name search worth sending: one letter matches nearly everyone. */
export const MIN_SEARCH_LENGTH = 2;

/** What a typed search sends: the trimmed text, or nothing while it is shorter than `MIN_SEARCH_LENGTH`. */
export const searchTerm = (typed: string): string => (typed.trim().length >= MIN_SEARCH_LENGTH ? typed.trim() : '');

export const KIND_OPTIONS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));

// ── Status and stage ───────────────────────────────────────────────────────────────────────

export const STATUS_LABEL: Record<ApprovalStatus, string> = {
  SUBMITTED: 'Submitted',
  MANAGER_APPROVED: 'Manager approved',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  REOPENED: 'Reopened',
};

export const STATUS_TONE: Record<ApprovalStatus, BadgeTone> = {
  SUBMITTED: 'warning',
  MANAGER_APPROVED: 'accent',
  APPROVED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
  REOPENED: 'neutral',
};

export const OPEN_STATUSES: readonly ApprovalStatus[] = ['SUBMITTED', 'MANAGER_APPROVED'];
export const isOpen = (status: ApprovalStatus): boolean => OPEN_STATUSES.includes(status);

/** Every kind is finalised by HR or Admin. Mirrors the kinds' registration in the API. */
export function finalApproverLabel(_kind: string): string {
  return 'HR or Admin';
}

/** Who a request is waiting on, or how it ended. */
export function stageLabel(
  item: Pick<ApprovalInboxItemDto, 'kind' | 'status' | 'workflow'> & Partial<Pick<ApprovalInboxItemDto, 'awaiting' | 'level'>>,
): string {
  switch (item.status) {
    case 'SUBMITTED':
      // Goes up every manager in turn: say whose turn it is. Nobody can decide in their place, Admin and HR included.
      if (item.workflow === 'MANAGER_CHAIN') {
        const step = item.level && item.level > 1 ? ` (step ${item.level})` : '';
        return item.awaiting ? `Waiting on ${item.awaiting.name}${step}` : 'Waiting on the next manager';
      }
      // One approval kinds: the manager decides, and Admin may decide in their place.
      return item.workflow === 'MANAGER_ONLY' ? 'Waiting on the manager, HR or Admin' : 'Waiting on the manager';
    case 'MANAGER_APPROVED':
      return `Waiting on ${finalApproverLabel(item.kind)}`;
    case 'APPROVED':
      return 'Approved';
    case 'REJECTED':
      return 'Rejected';
    case 'WITHDRAWN':
      return 'Withdrawn by the employee';
    case 'REOPENED':
      return 'Reopened for changes';
  }
}

/**
 * True when approving now would decide a request that is still waiting on the manager: Admin's override.
 * Said in the confirmation, because it skips a stage (not for one-approval kinds, where either may decide). (A request from someone with no manager is
 * decided by Admin as the ordinary top of the chain; the history records which it was.)
 */
export function skipsManager(
  item: Pick<ApprovalInboxItemDto, 'status' | 'workflow'>,
  actorRole: string | undefined,
): boolean {
  // A one-approval request is decided by the manager or Admin, so Admin acting first skips nothing.
  return item.status === 'SUBMITTED' && item.workflow === 'MANAGER_THEN_FINAL' && (actorRole === 'ADMIN' || actorRole === 'HR');
}

// ── History ────────────────────────────────────────────────────────────────────────────────

const ACTION_LABEL: Record<ApprovalActionType, string> = {
  SUBMIT: 'Submitted',
  APPROVE: 'Approved',
  REJECT: 'Rejected',
  WITHDRAW: 'Withdrawn',
  RESUBMIT: 'Resubmitted',
  REOPEN: 'Reopened',
};

const AUTHORITY_LABEL: Record<ApprovalAuthority, string> = {
  SUBMITTER: 'the employee',
  MANAGER: 'as the manager',
  ADMIN_OVERRIDE: 'as an Admin override',
  AUTO: 'automatically (approval not required)',
  TOP_OF_CHAIN: 'as the top of the chain',
  FINAL: 'as a final approver',
};

/** `Approved as an Admin override`, `Submitted`. The authority is shown for decisions, where it matters. */
export function actionLabel(a: Pick<ApprovalActionDto, 'action' | 'authority'>): string {
  const base = ACTION_LABEL[a.action];
  if (a.authority === 'AUTO' && (a.action === 'SUBMIT' || a.action === 'RESUBMIT')) return 'Auto-approved (approval not required)';
  const decision = a.action === 'APPROVE' || a.action === 'REJECT' || a.action === 'REOPEN';
  return decision ? `${base} ${AUTHORITY_LABEL[a.authority]}` : base;
}

export function actionTone(action: ApprovalActionType): BadgeTone {
  switch (action) {
    case 'APPROVE':
      return 'success';
    case 'REJECT':
      return 'danger';
    case 'SUBMIT':
    case 'RESUBMIT':
      return 'accent';
    default:
      return 'neutral';
  }
}

/** The history grouped by submission round, newest round first, so a resubmission reads as its own chapter. */
export function groupByCycle(
  history: readonly ApprovalActionDto[],
): { cycle: number; actions: ApprovalActionDto[] }[] {
  const byCycle = new Map<number, ApprovalActionDto[]>();
  for (const a of history) byCycle.set(a.cycle, [...(byCycle.get(a.cycle) ?? []), a]);
  return [...byCycle]
    .map(([cycle, actions]) => ({ cycle, actions }))
    .sort((a, b) => b.cycle - a.cycle);
}

// ── Dates ──────────────────────────────────────────────────────────────────────────────────

/**
 * The API takes instants with an offset, never a bare date, because the server has no business timezone.
 * "From the 1st to the 3rd" is the start of the 1st and the last millisecond of the 3rd, in the business timezone (with its offset on those days).
 */
export function dateRangeToInstants(from: string, to: string): { from?: string; to?: string } {
  const dayStart = businessDayStart();
  if (dayStart !== '00:00') {
    // A business day runs dayStart to dayStart: "the 1st to the 3rd" ends one millisecond before the 4th begins.
    const startOf = (date: string) => new Date(`${date}T${dayStart}:00.000${zoneOffset(date)}`);
    return {
      ...(from && { from: startOf(from).toISOString() }),
      ...(to && { to: new Date(startOf(addDays(to, 1)).getTime() - 1).toISOString() }),
    };
  }
  return {
    ...(from && { from: `${from}T00:00:00.000${zoneOffset(from)}` }),
    ...(to && { to: `${to}T23:59:59.999${zoneOffset(to)}` }),
  };
}

/** An error for a reversed range, so the form says so rather than the server's 400. */
export function dateRangeError(from: string, to: string): string | undefined {
  return from && to && from > to ? 'The end date is before the start date.' : undefined;
}

// ── Deciding ───────────────────────────────────────────────────────────────────────────────

export const REASON_MAX = 1000;

/** A rejection and a reopening need a reason; an approval does not. */
export function reasonError(reason: string, required: boolean): string | undefined {
  const text = reason.trim();
  if (required && text === '') return 'Give a reason.';
  if (text.length > REASON_MAX) return `Keep the reason to ${REASON_MAX} characters.`;
  return undefined;
}

// ── Bulk ───────────────────────────────────────────────────────────────────────────────────

/** Only rows the caller can act on, as the `{ id, cycle }` pairs the API wants. */
export function selectableRows<T extends Pick<ApprovalInboxItemDto, 'canAct' | 'status'>>(
  rows: readonly T[],
): T[] {
  return rows.filter((r) => r.canAct && isOpen(r.status));
}

export function buildBulkBody(
  decision: BulkDecideDto['decision'],
  rows: readonly Pick<ApprovalInboxItemDto, 'id' | 'cycle'>[],
  comment: string,
): BulkDecideDto {
  const text = comment.trim();
  return {
    decision,
    requests: rows.map((r) => ({ id: r.id, cycle: r.cycle })),
    ...(text !== '' && { comment: text }),
  };
}

/** More than 100 are sent in batches of 100, each its own request. */
export function chunkRows<T>(rows: readonly T[], size = MAX_BULK_DECISIONS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

export interface BulkSummary {
  done: number;
  failed: { requestId: string; statusCode: number; message: string }[];
}

export function summariseBulk(results: readonly BulkResultDto[]): BulkSummary {
  const failed: BulkSummary['failed'] = [];
  let done = 0;
  for (const r of results) {
    if (r.ok) done += 1;
    else failed.push({ requestId: r.requestId, statusCode: r.statusCode, message: r.message });
  }
  return { done, failed };
}

/** "3 of 5 done" and, when something failed, what it was: a stale cycle reads differently from a fault. */
export function bulkMessage(summary: BulkSummary, total: number): string {
  if (summary.failed.length === 0) return `${summary.done} of ${total} done.`;
  return `${summary.done} of ${total} done. ${summary.failed.length} could not be decided: reload them and try again.`;
}

export const UNCONFIRMED_MESSAGE =
  'Could not confirm: the connection failed. Reload and check before trying again.';

/**
 * Sends the rows in batches of 100, one request each, and always returns a result per row: a batch whose
 * request fails (a dropped connection, where the server may or may not have decided some) is reported as
 * unconfirmed for each of its rows, and the batches after it are not sent, so nothing is decided on a bad connection.
 */
export async function runBulk(
  send: (body: BulkDecideDto) => Promise<{ results: BulkResultDto[] }>,
  decision: BulkDecideDto['decision'],
  rows: readonly Pick<ApprovalInboxItemDto, 'id' | 'cycle'>[],
  comment: string,
): Promise<BulkResultDto[]> {
  const results: BulkResultDto[] = [];
  const batches = chunkRows(rows);
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i] ?? [];
    try {
      results.push(...(await send(buildBulkBody(decision, batch, comment))).results);
    } catch {
      for (const row of batches.slice(i).flat()) {
        results.push({ requestId: row.id, ok: false, statusCode: 0, message: UNCONFIRMED_MESSAGE });
      }
      break;
    }
  }
  return results;
}
