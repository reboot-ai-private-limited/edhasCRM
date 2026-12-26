import { APPROVAL_KIND_ROUTING, DEFAULT_PTAX_SLABS, DEFAULT_WEEKLY_OFF_SCHEDULE, parseSlabs, parseWeeklyOffSchedule, serialiseSlabs, serialiseWeeklyOffSchedule } from '@edhas/contracts';
import { MONTH_NAMES, WEEKDAY_NAMES, assertTimeZone, parseTimeOfDay } from '@/shared/time/businessTime.js';

/**
 * Every Admin-editable setting, in one place: what it is called, what it is, the type and limits a value must meet, its default,
 * and whether changing it needs care. The seed, the settings screen and the write-time validation all read this, so they cannot
 * drift apart.
 *
 * The limits here are the ones each reader enforces when it parses the value (`readConfig` throws a fault for anything else), so
 * a value this accepts is one the system will accept when it reads it back. Change a reader's limit and change it here too: a test
 * checks that every default passes its own definition, and the readers' own tests cover their side.
 */
/** The three approval-routing lists, which must not name the same kind twice (a kind has one way of being approved). */
export const FULL_CHAIN_KINDS_KEY = 'APPROVAL_FULL_CHAIN_KINDS';
export const AUTO_APPROVE_KINDS_KEY = 'APPROVAL_AUTO_APPROVE_KINDS';
export const MANAGER_ONLY_KINDS_KEY = 'APPROVAL_MANAGER_ONLY_KINDS';

export type ApprovalRouting = 'MANAGER_ONLY' | 'FULL_CHAIN' | 'AUTO_APPROVE';

/**
 * What a routing list offers: every approval, in the Approvals screen's order, each with the reason it cannot be chosen when it cannot
 * (`APPROVAL_KIND_ROUTING` in contracts is the one table; the owners register their kinds from it too).
 */
export function approvalKindChoices(routing: ApprovalRouting): Array<{ value: string; label: string; disabledReason?: string }> {
  return Object.entries(APPROVAL_KIND_ROUTING).map(([value, r]) => {
    const reason = routing === 'MANAGER_ONLY' ? (r.managerOnly === 'always' ? 'Always decided by the manager alone.' : undefined) : routing === 'FULL_CHAIN' ? (r.chain === true ? undefined : r.chain) : r.autoApprove === true ? undefined : r.autoApprove;
    return reason === undefined ? { value, label: r.label } : { value, label: r.label, disabledReason: reason };
  });
}

export const CONFIG_TYPES = ['BOOLEAN', 'INTEGER', 'TIME', 'MONTH', 'WEEKDAY', 'TIMEZONE', 'KIND_LIST', 'YEAR_LIST', 'SLAB_LIST', 'WEEKLY_OFF_SCHEDULE', 'TEXT'] as const;
export type ConfigType = (typeof CONFIG_TYPES)[number];

export const CONFIG_IMPACTS = ['NORMAL', 'HIGH'] as const;
export type ConfigImpact = (typeof CONFIG_IMPACTS)[number];

export interface ConfigDefinition {
  key: string;
  /** The module that reads it: groups the settings on the screen. */
  module: string;
  label: string;
  description: string;
  type: ConfigType;
  /** What the seed writes, and what "reset to default" restores. Always a value its own rules accept. */
  default: string;
  /** INTEGER only: inclusive limits. */
  min?: number;
  max?: number;
  /** A word for the number: `days`, `minutes`, `meters`, `bytes`. */
  unit?: string;
  /** KIND_LIST only: which routing this list switches approvals to. Every approval is offered; `APPROVAL_KIND_ROUTING` says which may be chosen. */
  routing?: ApprovalRouting;
  /** `HIGH` changes how the whole system reads dates or who can act, so the screen asks for a deliberate confirmation. */
  impact: ConfigImpact;
  /** What moves when a `HIGH` setting changes, said before it does. */
  impactNote?: string;
  /**
   * Set when the value is not edited as a setting but through its own action (the financial-year close). Such a setting is left off
   * the settings list and refused by `PATCH /config/:key`; the string is what the refusal says.
   */
  managedBy?: string;
}

const integer = (
  key: string,
  module: string,
  label: string,
  description: string,
  def: number,
  min: number,
  max: number,
  unit?: string,
): ConfigDefinition => ({ key, module, label, description, type: 'INTEGER', default: String(def), min, max, ...(unit && { unit }), impact: 'NORMAL' });

const toggle = (key: string, module: string, label: string, description: string, def: boolean): ConfigDefinition => ({
  key,
  module,
  label,
  description,
  type: 'BOOLEAN',
  default: String(def),
  impact: 'NORMAL',
});

export const CONFIG_DEFINITIONS: readonly ConfigDefinition[] = [
  // ── Planning ──
  { key: 'DAILY_PLAN_SUBMIT_CUTOFF_TIME', module: 'PLANNING', label: 'Daily plan deadline', description: 'Time of day by which a Daily Plan must be submitted.', type: 'TIME', default: '10:00', impact: 'NORMAL' },
  integer('MONTHLY_PLAN_SUBMIT_CUTOFF_DATE', 'PLANNING', 'Monthly plan deadline day', 'Day of the month by which a Monthly Plan must be submitted.', 28, 1, 31),
  toggle('LATE_PLAN_GRANT_BY_MANAGER', 'PLANNING', 'Managers can allow late plans', 'Whether a manager (not just Admin) may let someone in their team submit a Plan after its deadline.', false),
  integer('LATE_PLAN_GRANT_VALID_HOURS', 'PLANNING', 'Late-submission exception lasts', 'Hours a late-submission exception stays usable after it is granted.', 24, 1, 744, 'hours'),
  integer('LATE_PLAN_GRANT_MAX_HOURS', 'PLANNING', 'Longest late-submission exception', 'The furthest ahead (in hours from now) an Admin or manager can set the end of a late-submission exception.', 744, 1, 8760, 'hours'),
  integer('DAILY_PLAN_RESUBMIT_GRACE_MINUTES', 'PLANNING', 'Daily plan resubmit window', 'After a rejection, minutes a Daily Plan may still be resubmitted past its deadline.', 30, 1, 1440, 'minutes'),
  { key: 'DAILY_PLAN_RESUBMIT_LATEST_TIME', module: 'PLANNING', label: 'Latest daily plan resubmit time', description: 'Time of day on the plan date after which a rejected Daily Plan can no longer be resubmitted.', type: 'TIME', default: '11:30', impact: 'NORMAL' },
  integer('MONTHLY_PLAN_RESUBMIT_GRACE_HOURS', 'PLANNING', 'Monthly plan resubmit window', 'After a rejection, hours a Monthly Plan may still be resubmitted past its deadline (never after the month starts).', 24, 1, 744, 'hours'),
  integer('MANAGER_PLAN_DOCTORS_MAX', 'PLANNING', 'Most doctors on a manager’s day', 'Most doctors a manager’s Daily Plan may list. A manager’s list is built from the team members they work with, so it can be longer than an MR’s. 0: no limit.', 100, 0, 500),
  integer('MR_PLAN_DOCTORS_MAX', 'PLANNING', 'Most doctors on an MR’s day', 'Most doctors an MR’s Daily Plan may list. 0: no limit.', 0, 0, 500),
  integer('PLAN_RESUBMIT_GRACE_MAX', 'PLANNING', 'Most resubmits per plan', 'Most resubmits per Plan allowed through the after-rejection window. 0 switches the window off.', 2, 0, 99),

  // ── HR ──

  toggle('PROBATION_LEAVE_PAID', 'HR', 'Leave is paid during probation', 'Whether unpaid leave taken during an employee’s probation is paid anyway (no salary deduction). Off: probation is treated like any other time.', true),
  integer('PROBATION_MONTHS', 'HR', 'Probation length', 'Months of probation from the joining date, unless the employee has their own length set.', 6, 0, 36, 'months'),

  // ── Territory ──
  integer('EX_STATION_MIN_KM', 'TERRITORY', 'Ex-station from', 'A Route longer than this many km from its HQ is suggested as Ex-station. Whoever creates a Route may still choose another type; they are warned, not blocked.', 15, 1, 5000, 'km'),
  integer('OUT_STATION_MIN_KM', 'TERRITORY', 'Out-station from', 'A Route longer than this many km from its HQ is suggested as Out-station. Must be more than the Ex-station distance.', 50, 2, 5000, 'km'),

  // ── Field master data ──
  toggle('DOCTOR_VISIBILITY_FOLLOWS_ROUTE', 'FIELD_MASTER_DATA', 'Doctors follow the MR’s routes', 'Whether an MR sees only the assigned Doctors on the Routes they currently have. Off: an MR keeps every assigned Doctor after a Route change.', true),
  toggle('AUTO_ASSIGN_DOCTOR_ON_APPROVAL', 'FIELD_MASTER_DATA', 'Assign a new doctor to the MR who added it', 'Whether approving a Doctor an MR added assigns that Doctor to the MR who added it.', true),
  toggle('AUTO_ASSIGN_CHEMIST_ON_APPROVAL', 'FIELD_MASTER_DATA', 'Assign a new chemist to the MR who added it', 'Whether approving a Chemist an MR added assigns that Chemist to the MR who added it. Off: Admin assigns it.', true),
  integer('MAX_DOCTORS_PER_EMPLOYEE', 'FIELD_MASTER_DATA', 'Most doctors per employee', 'How many doctors one employee may hold, counting doctors they added that are waiting for approval. At the limit they cannot add or be given another; someone already over it keeps theirs. 0: no limit.', 130, 0, 5000, 'doctors'),
  integer('MAX_CHEMISTS_PER_EMPLOYEE', 'FIELD_MASTER_DATA', 'Most chemists per employee', 'How many chemists one employee may hold, counting chemists they added that are waiting for approval. At the limit they cannot add or be given another; someone already over it keeps theirs. 0: no limit.', 100, 0, 5000, 'chemists'),
  toggle('MANAGERS_CAN_HOLD_OUTLETS', 'FIELD_MASTER_DATA', 'Managers can hold doctors and chemists', 'Whether a manager (any designation above MR) can be assigned Doctors and Chemists. Off: only MRs hold them; managers see and call their team’s.', false),

  toggle('MANAGER_CAN_ADD_DOCTORS', 'FIELD_MASTER_DATA', 'Managers can add doctors', 'Whether a manager (anyone with a team under them) may add a Doctor from the app. Off: only MRs without a team, and Admin, can. A manager’s Doctor goes to their own manager, or Admin, for approval.', false),
  toggle('MANAGER_CAN_ADD_CHEMISTS', 'FIELD_MASTER_DATA', 'Managers can add chemists', 'Whether a manager (anyone with a team under them) may add a Chemist from the app. Off: only MRs without a team, and Admin, can. A manager’s Chemist goes to their own manager, or Admin, for approval.', false),

  // ── Devices ──
  integer('MAX_REGISTERED_DEVICES_FIELD', 'AUTH', 'Phones per field employee', 'Max devices (registered + awaiting approval) for a FIELD-role user.', 2, 1, 10),
  integer('REJECTED_DEVICE_TTL_DAYS', 'AUTH', 'Rejected phone blocked for', 'Days a device rejected by Admin stays blocked before it can request approval again.', 7, 1, 365, 'days'),

  // ── Field activity ──
  integer('GEO_FENCE_RADIUS_METERS', 'FIELD_ACTIVITY', 'Geofence radius', 'Radius, in meters, a Dr/Chemist Call must be logged within.', 100, 1, 100_000, 'meters'),
  // At most 9: with up to 4 visits a month (a doctor's visit frequency), a 9-day gap still fits 4 visits in February (1, 10, 19, 28).
  integer('DOCTOR_VISIT_GAP_DAYS', 'FIELD_ACTIVITY', 'Days between visits to a doctor', 'After an employee records a call on a doctor, how many days until they can record another call on that doctor. Follow-ups are not held back. 8: a call on the 1st allows the next from the 9th. 0 turns it off.', 8, 0, 9, 'days'),
  integer('GEO_MAX_ACCURACY_METERS', 'FIELD_ACTIVITY', 'Least accurate GPS reading trusted', 'A GPS reading less accurate than this (in meters) can’t confirm or refute a call’s location: the check is UNVERIFIED.', 100, 1, 100_000, 'meters'),
  {
    ...toggle('DCR_MISS_BLOCK_ENABLED', 'FIELD_ACTIVITY', 'Block employees who miss daily reports', 'Whether missing DCR submissions triggers the compliance block.', true),
    impact: 'HIGH',
    impactNote: 'Turning this off stops blocking anyone who misses a daily report, from the next check onward. Turning it on can block employees who have already missed days.',
  },
  { key: 'TEAM_NOT_STARTED_AFTER', module: 'FIELD_ACTIVITY', label: 'Manager sees “not started” after', description: 'Time of day after which a field employee with no calls or follow-ups logged for the day shows as “not started” on their manager’s Team screen. Display only: nothing is blocked or flagged to anyone else.', type: 'TIME', default: '11:00', impact: 'NORMAL' },
  integer('DCR_MISS_GRACE_DAYS', 'FIELD_ACTIVITY', 'Missed-report grace', 'Missed working days allowed before the compliance block. Set 0 for the rule "a daily report not submitted by the next day start blocks the employee until a manager or Admin unblocks them"; the seeded 1 allows one miss.', 1, 0, 365, 'days'),
  integer('DCR_SUBMIT_CUTOFF_DAY', 'FIELD_ACTIVITY', 'Daily report deadline day', 'A day’s report must be submitted before this day of the next month begins (1 = by the end of the month’s last day, in time for the salary run on the 1st). After it, only an Admin exception lets that day’s report be recorded and submitted. Must not be later than the salary day. 0 = no deadline.', 1, 0, 28),
  integer('LATE_DCR_GRANT_VALID_HOURS', 'FIELD_ACTIVITY', 'Late daily-report exception lasts', 'Hours a late daily-report exception stays usable after Admin grants it.', 24, 1, 744, 'hours'),
  integer('LATE_DCR_GRANT_MAX_HOURS', 'FIELD_ACTIVITY', 'Longest late daily-report exception', 'The furthest ahead (in hours from now) Admin can set the end of a late daily-report exception.', 336, 1, 8760, 'hours'),


  {
    ...toggle('RETURN_DAY_CAN_BE_CHANGED', 'FIELD_ACTIVITY', 'Return day can be changed', 'Whether the “Return day” of an Out-station Tour Plan day can be switched by hand. Off: it is worked out from From and To (from away back home = Yes).', false),
    impact: 'HIGH',
    impactNote: 'On: a return day can be switched off, which pays Out-station DA instead of Ex-station DA. Saved days keep their value until saved again.',
  },
  integer('TA_MAX_KM', 'FIELD_ACTIVITY', 'Most km paid as TA in a day', 'The km paid as TA across all of a day’s Routes together never exceeds this. Km beyond it are not paid.', 99, 1, 5000, 'km'),

  // ── Salary and payouts ──
  integer('SALARY_RUN_DAY', 'PAYROLL', 'Salary day', 'Day of the month the salary for the month just ended is run (1 = the 1st). Drives the "due" flag on the payroll screen, and the daily-report deadline day cannot be later than it. Once an employee’s payroll for a month is finalized, that month’s daily reports can no longer change.', 1, 1, 28),
  integer('EXPENSE_SUBMIT_CUTOFF_DAY', 'PAYROLL', 'Expense submit deadline day', 'Day of the next month by which an employee must send a month of expenses for approval (7 = the 7th of the following month). After it, only an Admin (or manager, if allowed) exception lets the month be sent.', 7, 1, 28),
  integer('EXPENSE_APPROVAL_CUTOFF_DAY', 'PAYROLL', 'Expense approval deadline day', 'Day of the next month by which a manager must approve a submitted month of expenses (10 = the 10th of the following month). After it, only an exception lets the approval go through. Must not be earlier than the submit deadline day.', 10, 1, 28),
  toggle('LATE_EXPENSE_GRANT_BY_MANAGER', 'PAYROLL', 'Managers can allow late expenses', 'Whether a manager (not just Admin) may let someone in their team send or approve a month of expenses after its deadline. Never possible once any of the month has been paid.', false),
  integer('LATE_EXPENSE_GRANT_VALID_HOURS', 'PAYROLL', 'Late-expense exception lasts', 'Hours a late-expense exception stays usable after it is granted.', 24, 1, 744, 'hours'),
  integer('LATE_EXPENSE_GRANT_MAX_HOURS', 'PAYROLL', 'Longest late-expense exception', 'The furthest ahead (in hours from now) an Admin or manager can set the end of a late-expense exception.', 168, 1, 8760, 'hours'),
  integer('EXPENSE_PAYOUT_DAY','PAYROLL', 'Expense payout day', 'Day of the month TA, DA and reimbursements of the month just ended are paid (15 = the 15th). Only drives the "due" and "overdue" flags; nothing is refused for being early or late.', 15, 1, 28),

  toggle('ABSENT_DEDUCTS_SALARY', 'PAYROLL', 'Absent days reduce salary', 'Whether a working day with no submitted report, no approved leave and no strike is deducted from salary, like an unpaid-leave day (monthly base ÷ the days in that month). Off: absent days are shown on the calendar but never deducted.', true),
  toggle('STRIKE_DEDUCTS_SALARY', 'PAYROLL', 'Strike days reduce salary', 'Whether a day the approved plan marks as Strike is deducted from salary like an absent day. Off (the default): a strike day costs no salary. Only matters while absent days are deducted.', false),

  toggle('LEAVE_LOCKED_AFTER_PAYROLL', 'PAYROLL', 'Lock leave once salary is finalized', 'Whether an employee\'s leave in a month can still change (be requested, edited, approved or reopened) after their salary run for that month is finalized. Daily reports and expenses are never locked by this.', true),

  integer('ESI_WAGE_CEILING', 'PAYROLL', 'ESI wage ceiling', 'Monthly gross (salary) at or below which an employee is covered by ESI. Payroll warns, and never blocks, when such an employee has no ESI number.', 21000, 1, 1_000_000, '₹'),
  {
    key: 'PTAX_SLABS',
    module: 'PAYROLL',
    label: 'Professional tax slabs',
    description: 'Professional tax taken from the monthly salary, by band of the total monthly salary (gross). A monthly salary below the first band pays no professional tax. Each band starts right after the one before; the last has no upper end. Salaries already set keep their tax until their CTC is re-applied.',
    type: 'SLAB_LIST',
    default: DEFAULT_PTAX_SLABS,
    impact: 'HIGH',
    impactNote: 'Applies to every CTC saved or re-applied from now on. Salaries already saved keep their tax until re-applied.',
  },
  integer('CTC_JUMP_WARN_PERCENT', 'PAYROLL', 'CTC jump warning', 'A new CTC this many percent above the employee\'s previous one shows a warning (a likely typo). Nothing is refused.', 50, 1, 1000, '%'),

  // ── Sales ──
  integer('MONTHLY_STOCK_DEADLINE_DAY', 'SALES', 'Monthly stock deadline day', 'Day of the next month by which a month’s opening and closing stock counts must be entered (5 = the 5th of the following month).', 5, 1, 28),

  integer('DOCTOR_SALES_DEADLINE_DAY', 'SALES', 'Doctor-wise sales deadline day', 'Day of the next month by which a month’s doctor-wise sales must be sent (7 = the 7th of the following month).', 7, 1, 28),
  toggle('DOCTOR_SALES_PROOF_REQUIRED', 'SALES', 'Doctor-wise sales need a proof file', 'Whether an MR must attach at least one photo or PDF before sending doctor-wise sales. Off: files can still be attached.', true),
  toggle('LATE_STOCK_GRANT_BY_MANAGER', 'SALES', 'Managers can allow late stock and secondary', 'Whether a manager (not just Admin) may let someone in their team enter a month’s stock counts or secondary sales (and their files) after the deadline.', false),
  integer('LATE_STOCK_GRANT_VALID_HOURS', 'SALES', 'Late stock/secondary exception lasts', 'Hours a late stock or secondary exception stays usable after it is granted.', 72, 1, 744, 'hours'),
  integer('LATE_STOCK_GRANT_MAX_HOURS', 'SALES', 'Longest late stock/secondary exception', 'The furthest ahead (in hours from now) an Admin or manager can set the end of a late stock or secondary exception.', 336, 1, 8760, 'hours'),

  // ── Sync ──
  integer('SYNC_MAX_BATCH', 'SYNC', 'Most records per push', 'Most records the app may send in one push. A bigger day is sent in chunks, the DCR’s own submit last.', 100, 1, 10_000),
  integer('SYNC_DRAFT_TTL_DAYS', 'SYNC', 'Backed-up record kept for', 'How long an unsent backed-up record is kept before it is purged.', 30, 1, 3650, 'days'),
  integer('SYNC_MAX_DRAFT_BYTES', 'SYNC', 'Largest backed-up record', 'Largest a single backed-up record may be, in bytes.', 65_536, 1, 10_000_000, 'bytes'),
  integer('SYNC_MAX_DRAFTS', 'SYNC', 'Most backed-up records per employee', 'Most unsent records one employee may keep backed up at once.', 2000, 1, 1_000_000),
  integer('SYNC_MAX_AGE_DAYS', 'SYNC', 'Oldest record accepted', 'How many days old a record’s creation time may be when it arrives.', 7, 1, 365, 'days'),
  integer('SYNC_CLOCK_SKEW_MINUTES', 'SYNC', 'Phone clock drift allowed', 'How far ahead of the server a record’s creation time may be (phone clocks drift).', 10, 1, 1440, 'minutes'),

  // ── Approval ──
  {
    key: 'APPROVAL_MANAGER_ONLY_KINDS',
    module: 'APPROVAL',
    routing: 'MANAGER_ONLY',
    label: 'Approvals that end at the manager',
    description: 'The approvals that end at the manager, with no Admin/HR final stage. Nothing chosen: every approval offered here goes manager, then HR or Admin. Plans, services, expenses and new doctors and chemists are always decided by the manager alone, so they are not offered. Applies from the next submission.',
    type: 'KIND_LIST',
    default: 'NONE',
    impact: 'HIGH',
    impactNote: 'Requests of a listed kind submitted from now on are decided by the manager alone, with no Admin or HR check. Requests already in progress are not affected.',
  },
  {
    key: 'APPROVAL_FULL_CHAIN_KINDS',
    module: 'APPROVAL',
    routing: 'FULL_CHAIN',
    label: 'Approvals that go up every layer',
    description: 'The approvals that go through every manager above the requester, one after another (MR, then ASM, then RSM, then ZSM, up to the top). Nothing chosen: none does. Only approvals that support it are offered. Applies from the next submission.',
    type: 'KIND_LIST',
    default: 'NONE',
    impact: 'HIGH',
    impactNote: 'Requests of a chosen kind submitted from now on need approval from every manager up the chain, and Admin or HR cannot approve them in place of a manager. Requests already in progress are not affected.',
  },
  {
    key: 'APPROVAL_AUTO_APPROVE_KINDS',
    module: 'APPROVAL',
    routing: 'AUTO_APPROVE',
    label: 'Approvals that need no approver',
    description: 'The approvals that are approved the moment they are submitted, with nobody reviewing them. Nothing chosen: every approval is reviewed. Only approvals that support it are offered. Applies from the next submission.',
    type: 'KIND_LIST',
    default: 'NONE',
    impact: 'HIGH',
    impactNote: 'Requests of a chosen kind submitted from now on are approved without anyone reviewing them. For a daily report that includes its TA/DA, which is generated the moment it is sent. Requests already in progress are not affected.',
  },

  toggle('TEAM_ALERTS_ENABLED', 'APPROVAL', 'Tell managers about their team’s requests', 'Whether a manager is sent an Inbox message for a new leave, monthly-expenses or new-doctor request from their team, for any request waiting past the approval turnaround, and when someone on their team is blocked for missed reports.', true),
  integer('APPROVAL_SLA_DAYS', 'APPROVAL', 'Approval turnaround', 'Days an approver has to act on a request. After that it is flagged overdue (nothing is approved automatically; Admin can always approve).', 3, 1, 30, 'days'),

  // ── Notifications (phone push + deadline reminders; docs/LLD/notifications.md) ──
  toggle('PUSH_ENABLED', 'NOTIFICATIONS', 'Send push notifications', 'Whether Inbox messages and reminders are also pushed to the phone (needs the Firebase key on the server). Off: they appear in the Inbox only.', true),
  toggle('REMINDERS_ENABLED', 'NOTIFICATIONS', 'Send deadline reminders', 'Whether employees are reminded before a plan, expense or stock deadline, and managers are told how many of their team have not submitted or are waiting for approval.', true),
  integer('INBOX_NOTIFICATION_RETENTION_DAYS', 'NOTIFICATIONS', 'Delete automatic notifications after', 'Days after which automatic Inbox notifications (new doctor sent, request approved, team summaries) are deleted for good, from the phone and the Admin Inbox screen. Mail an Admin sent is never touched. 0 keeps them for ever.', 7, 0, 365, 'days'),
  integer('REMINDER_DAILY_FIRST_MINUTES', 'NOTIFICATIONS', 'Daily plan: first reminder', 'Minutes before the Daily Plan deadline of the first reminder.', 120, 5, 720, 'minutes'),
  integer('REMINDER_DAILY_SECOND_MINUTES', 'NOTIFICATIONS', 'Daily plan: second reminder', 'Minutes before the Daily Plan deadline of the second reminder. Keep it smaller than the first.', 30, 5, 720, 'minutes'),
  integer('REMINDER_DAILY_AFTER_MINUTES', 'NOTIFICATIONS', 'Daily plan: manager told after', 'Minutes after the Daily Plan deadline when a manager is told how many of their team missed it.', 30, 5, 720, 'minutes'),
  integer('REMINDER_MONTHLY_FIRST_DAYS', 'NOTIFICATIONS', 'Monthly plan, expenses, stock: first reminder', 'Days before the Monthly Plan, expense or stock deadline of the first reminder.', 3, 1, 14, 'days'),
  integer('REMINDER_MONTHLY_SECOND_DAYS', 'NOTIFICATIONS', 'Monthly plan, expenses, stock: second reminder', 'Days before the Monthly Plan, expense or stock deadline of the second reminder. Keep it smaller than the first.', 1, 1, 14, 'days'),
  { key: 'REMINDER_DIGEST_MORNING_TIME', module: 'NOTIFICATIONS', label: 'Manager approvals digest: morning', description: 'Time of day a manager is told how many requests are waiting for them (only when something is).', type: 'TIME', default: '10:30', impact: 'NORMAL' },
  { key: 'REMINDER_DIGEST_EVENING_TIME', module: 'NOTIFICATIONS', label: 'Manager approvals digest: evening', description: 'Time of day of the second approvals digest.', type: 'TIME', default: '17:00', impact: 'NORMAL' },

  // ── Purchases (2026-12-08) ──
  integer('PURCHASE_DEFAULT_GST_PERCENT', 'PURCHASES', 'GST on a new purchase line', 'The GST rate a new line of a purchase invoice starts with; it can be changed on the line.', 5, 0, 28, 'percent'),
  { key: 'PURCHASE_BUYER_NAME', module: 'PURCHASES', label: 'Buyer name on purchases', description: 'Our name in the "Buyer (Bill to)" block of a purchase invoice; it can be changed on each invoice.', type: 'TEXT', default: 'EDHAS PHARMA', impact: 'NORMAL' },
  { key: 'PURCHASE_BUYER_ADDRESS', module: 'PURCHASES', label: 'Buyer address on purchases', description: 'Our billing address on a purchase invoice.', type: 'TEXT', default: 'SILIGURI, WEST BENGAL 734001', impact: 'NORMAL' },
  { key: 'PURCHASE_BUYER_GSTIN', module: 'PURCHASES', label: 'Buyer GSTIN on purchases', description: 'Our GSTIN. Its first two digits decide IGST (another state) or CGST + SGST (the same state).', type: 'TEXT', default: '19AAHCE5668A1ZK', impact: 'NORMAL' },
  { key: 'PURCHASE_BUYER_STATE', module: 'PURCHASES', label: 'Buyer state on purchases', description: 'Our state, also the place of supply on a new purchase invoice.', type: 'TEXT', default: 'West Bengal', impact: 'NORMAL' },

  // ── System ──
  {
    key: 'BUSINESS_TIMEZONE',
    module: 'SYSTEM',
    label: 'Business timezone',
    description: 'IANA timezone every business deadline is read in (e.g. the Daily Plan cutoff time).',
    type: 'TIMEZONE',
    default: 'Asia/Kolkata',
    impact: 'HIGH',
    impactNote: 'Every deadline and every "today" in the system moves to the new timezone: plan cutoffs, leave dates, the missed-report check and payroll months.',
  },
  {
    key: 'DAY_START_TIME',
    module: 'SYSTEM',
    label: 'Business day starts at',
    description: 'Time of day the business day rolls over. With 02:00, work done at 01:00 on the 11th still counts as the 10th, and the last day of a month ends at 02:00 on the 1st.',
    type: 'TIME',
    default: '00:00',
    impact: 'HIGH',
    impactNote: 'From the next moment, "today", the Daily Plan day, report dates and month ends all roll over at the new time. Records already saved keep the day they were saved under. Plan deadlines are still read as a time on the plan\'s own date.',
  },
  {
    key: 'FY_CLOSED_YEARS',
    module: 'SYSTEM',
    label: 'Closed financial years',
    description: 'The financial years an Admin has closed, named by the year they start in (2025 = 2025-26), oldest first. NONE = none closed.',
    type: 'YEAR_LIST',
    default: 'NONE',
    impact: 'NORMAL',
    managedBy: 'Use the "Close year" action under Financial year, not this setting.',
  },
  {
    key: 'FY_START_MONTH',
    module: 'SYSTEM',
    label: 'Financial year starts in',
    description: 'Month the financial year — and the leave year — starts in (JANUARY … DECEMBER).',
    type: 'MONTH',
    default: 'APRIL',
    impact: 'HIGH',
    impactNote: 'Moves the boundary of the financial year and the leave year. Which year a date, a leave balance or a payroll month belongs to changes, and so do the year selectors in the portal.',
  },
  {
    key: 'WEEKLY_OFF_SCHEDULE',
    module: 'SYSTEM',
    label: 'Weekly days off',
    description: 'The weekly days off, such as every Sunday and the 1st and 3rd Saturday — not counted inside a leave. Each set of rules starts on a date and holds until the next set starts.',
    type: 'WEEKLY_OFF_SCHEDULE',
    default: DEFAULT_WEEKLY_OFF_SCHEDULE,
    impact: 'HIGH',
    impactNote: 'Leaves requested, plans saved and attendance read from the start date use the new days off. Dates before it, and leaves already counted, keep theirs.',
  },
];

export const CONFIG_MODULE_LABEL: Record<string, string> = {
  PLANNING: 'Planning',
  HR: 'HR and leave',
  TERRITORY: 'Territory and routes',
  FIELD_MASTER_DATA: 'Doctors and field master data',
  AUTH: 'Devices',
  FIELD_ACTIVITY: 'Field activity and compliance',
  PAYROLL: 'Salary and payouts',
  SALES: 'Sales',
  PURCHASES: 'Purchases',
  SYNC: 'Phone sync',
  APPROVAL: 'Approvals',
  NOTIFICATIONS: 'Notifications',
  SYSTEM: 'System',
};

export function findConfigDefinition(key: string): ConfigDefinition | undefined {
  return CONFIG_DEFINITIONS.find((d) => d.key === key);
}

export type ConfigValidation = { ok: true; value: string } | { ok: false; message: string };

const fail = (message: string): ConfigValidation => ({ ok: false, message });

/**
 * Checks a value against its definition and returns it in the form the readers expect (a time as `HH:mm`, a name in capitals, a
 * timezone as `Intl` spells it). It never changes the meaning of what was typed, only its spelling.
 */
export function validateConfigValue(def: ConfigDefinition, raw: string): ConfigValidation {
  const value = raw.trim();
  switch (def.type) {
    case 'BOOLEAN': {
      const v = value.toLowerCase();
      return v === 'true' || v === 'false' ? { ok: true, value: v } : fail('Use true or false.');
    }
    case 'INTEGER': {
      const min = def.min ?? 0;
      const max = def.max ?? Number.MAX_SAFE_INTEGER;
      if (!/^\d+$/.test(value)) return fail(`Use a whole number from ${min} to ${max}.`);
      const n = Number(value);
      return n < min || n > max ? fail(`Use a whole number from ${min} to ${max}.`) : { ok: true, value: String(n) };
    }
    case 'TIME': {
      let parsed: { hour: number; minute: number };
      try {
        parsed = parseTimeOfDay(value);
      } catch {
        return fail('Use a time as HH:MM, 24-hour, e.g. 10:00.');
      }
      return { ok: true, value: `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}` };
    }
    case 'MONTH': {
      const v = value.toUpperCase();
      return (MONTH_NAMES as readonly string[]).includes(v) ? { ok: true, value: v } : fail(`Use a month name: ${MONTH_NAMES[0]} to ${MONTH_NAMES[11]}.`);
    }
    case 'WEEKDAY': {
      const v = value.toUpperCase();
      return (WEEKDAY_NAMES as readonly string[]).includes(v) ? { ok: true, value: v } : fail(`Use a weekday name: ${WEEKDAY_NAMES[0]} to ${WEEKDAY_NAMES[6]}.`);
    }
    case 'TIMEZONE': {
      try {
        assertTimeZone(value);
      } catch {
        return fail('Use an IANA timezone name, e.g. Asia/Kolkata.');
      }
      // Fix only the casing, and only against Intl's own list. Its resolved name is not used: it reports legacy aliases (it calls
      // Asia/Kolkata "Asia/Calcutta"), which would quietly change a zone Admin typed correctly.
      const known = Intl.supportedValuesOf('timeZone').find((z) => z.toLowerCase() === value.toLowerCase());
      return { ok: true, value: known ?? value };
    }
    case 'YEAR_LIST': {
      if (value.toUpperCase() === 'NONE') return { ok: true, value: 'NONE' };
      const years = value.split(',').map((y) => y.trim());
      if (years.some((y) => !/^\d{4}$/.test(y))) return fail('Use NONE, or comma-separated four-digit years.');
      const sorted = [...new Set(years.map(Number))].sort((a, b) => a - b);
      return { ok: true, value: sorted.join(',') };
    }
    case 'WEEKLY_OFF_SCHEDULE': {
      const parsed = parseWeeklyOffSchedule(value);
      return parsed.ok ? { ok: true, value: serialiseWeeklyOffSchedule(parsed.schedule) } : fail(parsed.error);
    }
    case 'SLAB_LIST': {
      const parsed = parseSlabs(value);
      return parsed.ok ? { ok: true, value: serialiseSlabs(parsed.slabs) } : fail(parsed.error);
    }
    case 'TEXT':
      return value.length === 0 || value.length > 300 ? fail('Enter 1 to 300 characters.') : { ok: true, value };
    case 'KIND_LIST': {
      if (value.toUpperCase() === 'NONE') return { ok: true, value: 'NONE' };
      const kinds = value.split(',').map((k) => k.trim().toUpperCase()).filter((k) => k !== '');
      if (kinds.length === 0) return fail('Use NONE, or a comma-separated list of approval kinds.');
      if (kinds.some((k) => !/^[A-Z][A-Z0-9_]*$/.test(k))) return fail('Approval kinds are capital letters, digits and underscores, e.g. DAILY_PLAN.');
      if (kinds.includes('NONE')) return fail('NONE cannot be mixed with kinds.');
      const unknown = kinds.filter((k) => !(k in APPROVAL_KIND_ROUTING));
      if (unknown.length > 0) return fail(`${unknown.join(', ')} ${unknown.length === 1 ? 'is not an approval' : 'are not approvals'} the system knows. Choose from: ${Object.keys(APPROVAL_KIND_ROUTING).join(', ')}.`);
      const unique = [...new Set(kinds)];
      return unique.length > 20 ? fail('At most 20 kinds.') : { ok: true, value: unique.join(',') };
    }
  }
}
