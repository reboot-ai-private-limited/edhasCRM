import { useSyncExternalStore } from 'react';

import { addDays } from '@/offline/day';
import type { PlanLeaveDay, PlanOffDay, PlanStatus } from '@/types/sync';

import { ApiError, NetworkError, apiGet, apiPatch, apiPost } from './api';
import { rememberPlaceNames } from './places';
import { listTeam } from './approvals';

/**
 * The Planning endpoints (LLD/planning.md). Saving and submitting a Plan need a live connection —
 * the one documented exception to the offline queue, because the day's gate reads the live
 * approval status (HLD 10). Callers check `isOnline()` first and say so, rather than queueing.
 */

export type WorkingType = 'FIELD_WORK' | 'DOCTOR_CAMPAIGN' | 'MEETING' | 'CONFERENCE' | 'STRIKE';

export const WORKING_TYPES: { value: WorkingType; label: string }[] = [
  { value: 'FIELD_WORK', label: 'Field Work' },
  { value: 'DOCTOR_CAMPAIGN', label: 'Doctor Campaign' },
  { value: 'MEETING', label: 'Meeting' },
  { value: 'CONFERENCE', label: 'Conference' },
  { value: 'STRIKE', label: 'Strike' },
];

/**
 * The days that go to doctors and chemists (packages/contracts `isFieldDay`): they have routes, doctors and calls.
 * A campaign pays DA at the highest route type and no TA. Meeting, Conference and Strike days have no calls at all.
 */
export const isFieldDay = (t: WorkingType | string | null | undefined): boolean => t === 'FIELD_WORK' || t === 'DOCTOR_CAMPAIGN';

/** On a Meeting or Conference day the daily report needs a note (agenda, venue); on a Strike day it is optional. */
export const needsDayNote = (t: WorkingType | string | null | undefined): boolean => t === 'MEETING' || t === 'CONFERENCE';

/** A day after its working type changes. Only Field Work and Doctor Campaign take routes and places (the server refuses them on the other three). */
export function withWorkingType(day: PlanDay, workingType: WorkingType): PlanDay {
  const field = isFieldDay(workingType);
  return {
    ...day,
    workingType,
    routeIds: field ? day.routeIds : [],
    fromPlaceId: field ? (day.fromPlaceId ?? null) : null,
    toPlaceId: field ? (day.toPlaceId ?? null) : null,
    workAt: field ? (day.workAt ?? null) : null,
    returnDay: field ? (day.returnDay ?? null) : null,
    workWith: [],
    returnDate: field ? day.returnDate : null,
  };
}

export const workingTypeLabel = (t: WorkingType | string) => WORKING_TYPES.find((w) => w.value === t)?.label ?? t;

/** The kind of route a record was made on, as the server stamps it. */
export type RouteType = 'HQ' | 'EX_STATION' | 'OUT_STATION';
const ROUTE_TYPE_LABEL: Record<RouteType, string> = { HQ: 'HQ', EX_STATION: 'Ex-station', OUT_STATION: 'Out-station' };
export const routeTypeLabel = (t: string | null | undefined) => (t ? (ROUTE_TYPE_LABEL[t as RouteType] ?? t) : null);

/** A route a plan names, as the server sends it to a reader (a manager) who doesn't hold that route. Absent from older servers. */
export type NamedRoute = { id: string; name: string; routeType: string };

const countOf = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const doctorCountText = (n: number) => countOf(n, 'doctor');

/** "1 route (Ex-station)", "2 routes (HQ, Out-station)"; only the count when the server sent no route names. */
export function routeCountText(count: number, routes?: NamedRoute[]): string {
  const types = [...new Set((routes ?? []).map((r) => routeTypeLabel(r.routeType)).filter((t): t is string => t !== null))];
  return types.length > 0 ? `${countOf(count, 'route')} (${types.join(', ')})` : countOf(count, 'route');
}

/** "Naxalbari (Ex-station), Matigara (HQ)" for a day's route ids; the count instead when the server sent no route names. */
export function routeNamesText(routeIds: string[], routes?: NamedRoute[]): string {
  if (routeIds.length === 0) return 'None';
  if (!routes) return routeCountText(routeIds.length);
  const byId = new Map(routes.map((r) => [r.id, r]));
  return routeIds
    .map((id) => {
      const r = byId.get(id);
      return r ? `${r.name} (${routeTypeLabel(r.routeType)})` : 'Route no longer exists';
    })
    .join(', ');
}

/**
 * `STAY` / `TRANSIT`: a day of an out-station trip the server wrote from the first day's `returnDate` (docs/mobile/monthlyplan.md
 * rule 16). A stay day earns out-station DA only; a transit (return) day earns TA and ex-station DA. They are normal working days.
 */
export type DayKind = 'NORMAL' | 'STAY' | 'TRANSIT';
export const isTripDay = (kind: DayKind | undefined) => kind === 'STAY' || kind === 'TRANSIT';

/** One planned day: what a Daily Plan holds, and what each Monthly Plan entry holds. */
export type PlanDay = {
  workingType: WorkingType;
  /** Colleagues worked with (ids from `GET /identity/work-with`), at most 20. */
  workWith: string[];
  /**
   * The route travelled. On a day planned From → To (2026-11-26) the server fills it in from the two places (none when they are the same);
   * older days list their routes here.
   */
  routeIds: string[];
  /** Where a field day starts and ends (2026-11-26). Null or absent on other days and older ones. */
  fromPlaceId?: string | null;
  toPlaceId?: string | null;
  /** Which end the person works at (2026-12-04): `FROM` on a day that ends back home, else `TO`. Null or absent: the To place. */
  workAt?: 'FROM' | 'TO' | null;
  returnDay?: boolean | null;
  remarks: string | null;
  /** On a trip's first day: the day the employee comes back (after this day, this month or the next). Empty for a same-day return. */
  returnDate?: string | null;
  /** Read back from the server; the phone never sends it (the server rebuilds the stay/transit days from `returnDate`). */
  dayKind?: DayKind;
};

/**
 * The place a day's doctors, chemists and colleagues are at (2026-12-04): From when the day says so and has two different places, else To.
 * Matches the server's `workPlaceOf`; an older day or server that says nothing works at To.
 */
export const workPlaceOf = (day: { fromPlaceId?: string | null | undefined; toPlaceId?: string | null | undefined; workAt?: 'FROM' | 'TO' | null | undefined }): string | null =>
  day.workAt === 'FROM' && day.fromPlaceId && day.fromPlaceId !== day.toPlaceId ? day.fromPlaceId : (day.toPlaceId ?? null);

export const EMPTY_DAY: PlanDay = { workingType: 'FIELD_WORK', workWith: [], routeIds: [], fromPlaceId: null, toPlaceId: null, remarks: null };

/** A day planned From → To (2026-11-26), rather than by a list of routes (older days). */
export const hasPlaces = (day: Pick<PlanDay, 'fromPlaceId' | 'toPlaceId'>) => Boolean(day.fromPlaceId || day.toPlaceId);

/**
 * A saved Monthly Plan entry as the screens edit it. Keeps its From → To: without them a day spent at one place (Siliguri → Siliguri, no
 * route) read "Field Work" once saved, and saving the month again would have lost where it goes.
 */
export const toPlanDay = (e: MonthlyPlanEntry & { fromPlaceName?: string | null; toPlaceName?: string | null }): PlanDay => {
  rememberPlaceNames(e);
  return {
    workingType: e.workingType,
    workWith: e.workWith,
    routeIds: e.routeIds,
    fromPlaceId: e.fromPlaceId ?? null,
    toPlaceId: e.toPlaceId ?? null,
    workAt: e.workAt ?? null,
    returnDay: e.returnDay ?? null,
    remarks: e.remarks,
    returnDate: e.returnDate ?? null,
    dayKind: e.dayKind ?? 'NORMAL',
  };
};

/*
 * A trip's other days, as the server writes them when the month is saved (planning tripExpansion.ts): every day after the first
 * up to the one before the return is `STAY`, the return day `TRANSIT`, each a copy of the trip. The phone writes them the moment
 * the trip is set, so they read as already planned instead of open days to fill in; the server still rebuilds them on save
 * (`entriesToSend` leaves them out). Days that fall in the next month are not shown here: the server adds them to that month.
 */

/** A month's days being planned, by date. */
export type PlanEntries = Record<string, PlanDay>;

/** The trip's stay and return days that fall inside `month` (`YYYY-MM`). */
function tripDaysIn(month: string, date: string, trip: PlanDay, skip: ReadonlySet<string>): PlanEntries {
  const out: PlanEntries = {};
  if (!trip.returnDate) return out;
  for (let d = addDays(date, 1); d <= trip.returnDate; d = addDays(d, 1)) {
    // A weekly off or holiday inside the trip stays what it is: no stay entry, as the server writes none (decision-log 2026-11-19).
    if (d.startsWith(`${month}-`) && !skip.has(d)) out[d] = { ...trip, returnDate: null, dayKind: d === trip.returnDate ? 'TRANSIT' : 'STAY' };
  }
  return out;
}

/** `entries` without the day and, if it was a trip's first day, without that trip's stay and return days. */
export function clearPlanDay(entries: PlanEntries, date: string): PlanEntries {
  const next = { ...entries };
  const old = next[date];
  delete next[date];
  if (old?.returnDate) for (const d of Object.keys(next)) if (d > date && d <= old.returnDate && isTripDay(next[d]?.dayKind)) delete next[d];
  return next;
}

/** Puts a typed day in the month: the old trip's days (if the day was a trip) go, and the new trip's days come in, leaving out the `off` days (weekly off, holidays) it runs over. */
export function placePlanDay(entries: PlanEntries, month: string, date: string, day: PlanDay, off: ReadonlySet<string> = new Set()): PlanEntries {
  const typed: PlanDay = { ...day, dayKind: 'NORMAL' };
  return { ...clearPlanDay(entries, date), [date]: typed, ...tripDaysIn(month, date, typed, off) };
}

type StateView = {
  id: string;
  status: PlanStatus;
  /** Who/when: the approval request the plan sits in (`decidedAt` null while waiting). */
  approval: { requestId: string; cycle?: number; submittedAt?: string; decidedAt?: string | null } | null;
  submitDeadline: string;
  resubmitAllowedUntil: string | null;
  lateSubmitAllowedUntil: string | null;
};

/** A doctor on a day's plan. */
export type PlannedDoctor = { doctorId: string };

export type DailyPlanView = PlanDay & StateView & { planDate: string; doctors?: PlannedDoctor[] };
export type MonthlyPlanEntry = PlanDay & { planDate: string };

/** A manager's or Admin's change to a waiting month (docs/mobile/monthlyplan.md rule 19), with the days it replaced. `by` is a user id. */
export type MonthlyPlanAmendment = { by: string; at: string; reason: string; previous: MonthlyPlanEntry[] };

export type MonthlyPlanView = StateView & {
  /** Whose plan it is. */
  userId: string;
  planMonth: string;
  entries: MonthlyPlanEntry[];
  /** The month's locked days as they stand now (weekly off, holidays of the main HQ). Absent from older servers. */
  offDays?: PlanOffDay[];
  /** The month's leave days, waiting or approved (2026-11-30). Absent from older servers. */
  leaveDays?: PlanLeaveDay[];
  /** Changes a manager or Admin made while the plan waited, oldest first. Absent from older servers. */
  amendments?: MonthlyPlanAmendment[];
  /** Days nobody can change any more: over, or their Daily Plan already sent. */
  lockedDays?: string[];
};

/** How a locked day reads on the screen: "Weekly off" or "Holiday · Durga Puja". */
export const offDayLabel = (d: PlanOffDay) => (d.reason === 'HOLIDAY' ? `Holiday · ${d.name ?? 'Holiday'}` : 'Weekly off');

/** How a leave day reads on the Tour Plan: "Leave · Casual" or "Leave · Casual · waiting". */
export const leaveDayLabel = (d: PlanLeaveDay) => ['Leave', d.leaveType, d.status === 'WAITING' ? 'waiting' : null].filter(Boolean).join(' · ');

/** What tapping a leave day says. */
export const leaveDayReason = (d: PlanLeaveDay) =>
  d.status === 'APPROVED'
    ? `Approved leave${d.leaveType ? ` (${d.leaveType})` : ''}. This day can’t be changed.`
    : 'Leave waiting for approval. Withdraw it on the Leave screen to plan this day.';

/** Statuses in which the owner may still change the Plan (no request yet, or sent back to them). */
export const EDITABLE: (PlanStatus | null)[] = [null, 'DRAFT', 'REJECTED', 'WITHDRAWN', 'REOPENED'];

/*
 * A Daily Plan starts from the approved Monthly Plan (docs/mobile/dailyplan.md). While it is editable the employee can change
 * its working type, work with and doctors (`saveDailyPlan`); the routes and remarks stay the Monthly Plan's and the server sets
 * the routes. Changes to an approved day are made by the manager or Admin (amend), never requested in the app.
 */

/**
 * Changes the day's working type, work with and doctors together (POST /planning/daily/plan). Routes and remarks are not sent:
 * the server sets the routes (the Monthly Plan's, or for a manager those of the people named) and returns the whole plan.
 * `doctorIds` is at most 50 for an MR and 100 for a manager.
 */
export const saveDailyPlan = (planDate: string, day: { workingType: WorkingType; workWith: string[]; doctorIds: string[]; routeIds?: string[] }) =>
  apiPost<DailyPlanDetail>('/planning/daily/plan', { planDate, ...day }, { auth: true });

/**
 * A manager's route picker (docs/mobile/team-visibility.md §2a, 2026-11-17): the routes held by anyone below them (and their own), paged and
 * searched, with `hqs` to start from. Never load every route: pick an HQ, then search inside it. `403` for an MR.
 */
export type TeamRoute = {
  id: string;
  name: string;
  routeType: RouteType;
  hqId: string;
  hqName: string;
  holders: { id: string; name: string; label: string }[];
  doctorCount: number;
};
export type TeamRoutesPage = { items: TeamRoute[]; page: number; pageSize: number; total: number; totalPages: number; hqs: { id: string; name: string; routes: number }[] };

/**
 * The team routes the pickers have shown (and a preload of the first page): a manager's saved plan names routes they don't hold, so the screens
 * look their name and type up here. `useTeamRouteVersion()` re-renders a screen when something was added.
 */
const teamRouteMemory = new Map<string, TeamRoute>();
const teamRouteListeners = new Set<() => void>();
let teamRouteVersion = 0;

export function rememberTeamRoutes(routes: TeamRoute[]): void {
  if (routes.length === 0) return;
  for (const r of routes) teamRouteMemory.set(r.id, r);
  teamRouteVersion += 1;
  teamRouteListeners.forEach((l) => l());
}
export const knownTeamRoute = (id: string): TeamRoute | undefined => teamRouteMemory.get(id);
export const allKnownTeamRoutes = (): TeamRoute[] => [...teamRouteMemory.values()];
export function useTeamRouteVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      teamRouteListeners.add(cb);
      return () => teamRouteListeners.delete(cb);
    },
    () => teamRouteVersion,
    () => 0,
  );
}

export const listTeamRoutes = (q: { hqId?: string | null; search?: string; page?: number; pageSize?: number }) => {
  const params = new URLSearchParams();
  if (q.hqId) params.set('hqId', q.hqId);
  if (q.search) params.set('search', q.search);
  params.set('page', String(q.page ?? 1));
  params.set('pageSize', String(q.pageSize ?? 20));
  return apiGet<TeamRoutesPage>(`/planning/team-routes?${params.toString()}`, { auth: true });
};

/**
 * What a manager's Daily Plan offers once the route is chosen (online): the people below them who hold it, each with the chosen routes they
 * hold in brackets, and the doctors on those routes. Nobody and no doctors means: ask your manager or Admin to change the plan.
 */
export type RouteOptions = {
  routes: { id: string; name: string }[];
  people: { id: string; name: string; designation: string | null; label: string; routes: { id: string; name: string }[] }[];
  doctors: { id: string; name: string; routeId: string }[];
};

export const getRouteOptions = (date: string, routeIds: string[]) =>
  apiGet<RouteOptions>(`/planning/daily/route-options?date=${date}&routeIds=${routeIds.join(',')}`, { auth: true });

/**
 * A manager's "Works with" for a day (2026-11-27): the people below them whose plan that day is approved and goes to the same place, with the
 * doctors they planned. Those doctors are the manager's for the day; a manager picks none.
 */
export type WorkWithOptions = {
  toPlaceId: string | null;
  people: { id: string; name: string; designation: string | null; label: string; doctorIds: string[] }[];
};

export const getWorkWithOptions = (date: string) => apiGet<WorkWithOptions>(`/planning/daily/work-with-options?date=${date}`, { auth: true });

/** One team member's routes and doctors for a date: from their Daily Plan, else their Monthly Plan, else nothing. */
export type TeamSuggestPerson = {
  userId: string;
  name: string;
  source: 'DAILY_PLAN' | 'MONTHLY_PLAN' | 'NONE';
  planStatus?: PlanStatus | null;
  routeIds: string[];
  doctorIds: string[];
};
export type TeamSuggestion = { planDate: string; people: TeamSuggestPerson[]; routeIds: string[]; doctorIds: string[] };

/** Manager only: the routes and doctors of the people they would work with (at most 20, all in their downline). */
export const getTeamSuggest = (date: string, userIds: string[]) =>
  apiGet<TeamSuggestion>(`/planning/daily/team-suggest?date=${date}&userIds=${userIds.join(',')}`, { auth: true });

/** A plan's routes named by the server (dailyplan.md section 4), so a manager sees routes they don't hold themselves. */
export const getDailyPlanRoutes = async (id: string) =>
  (await apiGet<{ routes?: { id: string; name: string }[] }>(`/planning/daily/${id}`, { auth: true })).routes ?? [];

export const submitDailyPlan = (id: string) =>
  apiPost<DailyPlanView>(`/planning/daily/${id}/submit`, {}, { auth: true });

/**
 * Sets the doctors to call on a Field Work or Doctor Campaign day (at most 50). The server refuses (400 on `doctorIds`) a doctor
 * that isn't assigned to the employee or isn't on one of the day's routes.
 */
export const setDailyPlanDoctors = (planDate: string, doctorIds: string[]) =>
  apiPost<DailyPlanView>('/planning/daily/doctors', { planDate, doctorIds }, { auth: true });

/**
 * A manager or Admin changes an employee's plan for a day, with a reason; the old day is kept on the plan and the employee
 * sees it was changed. The plan's approval is untouched. Refused once the day is over or its report is submitted.
 */
export const amendDailyPlan = (planId: string, day: PlanDay, reason: string) =>
  apiPatch<DailyPlanView>(`/planning/daily/${planId}/amend`, { ...day, reason: reason.trim() });

/**
 * Saves the whole month as a draft. A trip's stay and transit days are left out: the server writes them again from the first
 * day's `returnDate` (and from a trip into the next month), so sending them would only get in its way.
 */
export const saveMonthlyPlan = (planMonth: string, entries: MonthlyPlanEntry[]) =>
  apiPost<MonthlyPlanView>('/planning/monthly', { planMonth, entries: entriesToSend(entries) }, { auth: true });

/** The entries as a save or an amend sends them: no stay/transit days, no `dayKind`, `returnDate` only on a trip's first day. */
const entriesToSend = (entries: MonthlyPlanEntry[]) =>
  entries
    .filter((e) => !isTripDay(e.dayKind))
    .map(({ dayKind: _kind, returnDate, ...rest }) =>
      // A From → To day sends its places; the server finds the route between them, and such a day has no trip.
      hasPlaces(rest)
        ? { ...rest, routeIds: [] as string[], fromPlaceId: rest.fromPlaceId ?? null, toPlaceId: rest.toPlaceId ?? null, workAt: rest.workAt ?? null, returnDay: rest.returnDay ?? null }
        : { ...rest, ...(returnDate ? { returnDate } : {}) },
    );

export const submitMonthlyPlan = (id: string) =>
  apiPost<MonthlyPlanView>(`/planning/monthly/${id}/submit`, {}, { auth: true });

/* ───────────── a manager edits an employee's waiting month (docs/mobile/monthlyplan.md rule 19, section 6) ───────────── */

/** One monthly plan by id, as its owner, a manager above them or Admin reads it; `routes` names every route the entries and amendments use. */
export const getMonthlyPlanById = (id: string) => apiGet<MonthlyPlanView & { routes: NamedRoute[] }>(`/planning/monthly/${id}`, { auth: true });

/**
 * A team member's Tour Plan for a month, as their manager reads it; null when they haven't submitted one. The server has no "this
 * person's plan for this month" list for a manager, so the plan is found through the person's Tour Plan approval requests (newest
 * first, one per round), then read by id. A plan never submitted has no request, so it isn't found. Online only.
 */
export async function findTeamMemberMonthlyPlan(userId: string, month: string) {
  const page = await listTeam('all', 100, { kind: 'MONTHLY_PLAN', submitterId: userId });
  for (const id of new Set(page.items.map((i) => i.recordId))) {
    const plan = await getMonthlyPlanById(id);
    if (plan.planMonth === month) return plan;
  }
  return null;
}

/**
 * One team member's Tour Plan for a month, in whatever state it is (a manager above them, or Admin, may read it): `null` when there is none. Unlike
 * `findTeamMemberMonthlyPlan` it does not depend on an approval request existing.
 */
export async function getTeamMemberTourPlan(userId: string, month: string) {
  try {
    return await apiGet<MonthlyPlanView & { routes: NamedRoute[] }>(`/planning/users/${userId}/monthly/${month}`, { auth: true });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The plan owner's active routes, A–Z: what a manager editing the plan may choose from. Online only. */
export const listPlanOwnerRoutes = (id: string) => apiGet<NamedRoute[]>(`/planning/monthly/${id}/routes`, { auth: true });

/** Replaces the whole month of a `SUBMITTED` plan, with a reason (≤ 500). The plan keeps waiting; the employee is told. */
export const amendMonthlyPlan = (id: string, entries: MonthlyPlanEntry[], reason: string) =>
  apiPatch<MonthlyPlanView>(`/planning/monthly/${id}/amend`, { entries: entriesToSend(entries), reason: reason.trim() }, { auth: true });

/** The server's 409 when the plan was saved by someone else while the manager was editing it: reload and redo. */
export const isAmendStale = (err: unknown) => err instanceof ApiError && err.status === 409 && /changed while/i.test(err.message);

/** The day a `400` is about (`field` like `entries.3.routeIds`, counted over the entries as sent), or null. */
export function errorDate(err: unknown, entries: MonthlyPlanEntry[]): string | null {
  const field = err instanceof ApiError && err.status === 400 ? err.data?.field : undefined;
  const index = typeof field === 'string' ? /^entries\.(\d+)\./.exec(field)?.[1] : undefined;
  return index === undefined ? null : (entries.filter((e) => !isTripDay(e.dayKind))[Number(index)]?.planDate ?? null);
}

/** An amend failure as the manager should read it (the server's own messages are already worded for them). */
export function amendErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404) return 'This plan isn’t one of your team’s, or it no longer exists.';
    if (isAmendStale(err)) return 'The plan changed while you were editing it. It has been loaded again: make your changes once more.';
    return err.message;
  }
  return err instanceof NetworkError ? err.message : 'Something went wrong. Please try again.';
}

export const withdrawPlan = (requestId: string) =>
  apiPost<unknown>(`/approvals/${requestId}/withdraw`, {}, { auth: true });

/** The manager's reason for the latest rejection, or null if there isn't one to show. */
export async function getRejectionReason(requestId: string): Promise<string | null> {
  const detail = await apiGet<{ history?: HistoryEntry[]; request?: { history?: HistoryEntry[] } }>(
    `/approvals/${requestId}`,
  );
  const history = detail.history ?? detail.request?.history ?? [];
  const rejection = [...history].reverse().find((h) => h.action === 'REJECT');
  return rejection?.comment ?? null;
}

/** The reason a manager or Admin gave when they reopened the plan (the newest REOPEN in the request's history), or null. */
export async function getReopenReason(requestId: string): Promise<string | null> {
  const detail = await apiGet<{ history?: HistoryEntry[]; request?: { history?: HistoryEntry[] } }>(`/approvals/${requestId}`);
  const history = detail.history ?? detail.request?.history ?? [];
  return [...history].reverse().find((h) => h.action === 'REOPEN')?.comment ?? null;
}

type HistoryEntry = { action: string; comment: string | null };

/* ───────────── the full plan views (everything the server knows about a plan) ───────────── */

/** A change a manager or Admin made to a day, with what it replaced. `by` is a user id, not a name. */
export type PlanAmendment = { by: string; at: string; reason: string; previous: PlanDay };

/**
 * What `GET /planning/daily` and `/monthly` return beyond the synced snapshot: where a day came from,
 * the manager's amendments, and the two windows that let a late submit through. Fetched online only.
 */
export type DailyPlanDetail = DailyPlanView & {
  /** `MONTHLY` = the day is as the Monthly Plan wrote it; `MANUAL` = the employee changed it (not overwritten when the month is approved again). */
  source: 'MONTHLY' | 'MANUAL';
  amendments: PlanAmendment[];
  /** True once the employee changed the day the Monthly Plan wrote; `plannedFrom` is what the Monthly Plan said (doctors are not part of it). */
  changedFromMonthly?: boolean;
  plannedFrom?: PlanDay | null;
};

export type MonthlyPlanDetail = MonthlyPlanView;

export async function getDailyPlanDetail(planDate: string): Promise<DailyPlanDetail | null> {
  const rows = await apiGet<DailyPlanDetail[]>(`/planning/daily?from=${planDate}&to=${planDate}`, { auth: true });
  return rows.find((r) => r.planDate === planDate) ?? null;
}

export async function getMonthlyPlanDetail(planMonth: string): Promise<MonthlyPlanDetail | null> {
  const rows = await apiGet<MonthlyPlanDetail[]>(`/planning/monthly?from=${planMonth}&to=${planMonth}`, { auth: true });
  return rows.find((r) => r.planMonth === planMonth) ?? null;
}

/** The deadline message the docs ask for when a submit is refused as late (`409 PLAN_SUBMIT_LATE`) or the deadline has passed. */
export const LATE_TEXT = 'The deadline has passed. Ask Admin for a late-submission exception.';
/** A blocked employee (a missed daily report) can't submit or log anything (`403`, `userBlocked`). */
export const BLOCKED_TEXT = 'You’re blocked for a missed daily report. Ask your manager or Admin to unblock you.';

/** A plan save or submit failure as the employee should read it: the docs' wording for blocked and late, else the server's message. */
export function planErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return BLOCKED_TEXT;
    if (err.status === 409 && /late|deadline/i.test(err.message)) return LATE_TEXT;
    return err.message;
  }
  return err instanceof NetworkError ? err.message : 'Something went wrong. Please try again.';
}

/**
 * A manager (or Admin) reopens an approved Tour Plan of someone below them (decision-log 2026-11-19): it goes back to the employee, who changes the days after today
 * and sends it again; days that are over or already sent can't change. A reason is required. Online only.
 */
export type ReopenDuration = '30m' | '1h' | '12h';
export const reopenTourPlan = (requestId: string, comment: string, duration: ReopenDuration = '1h') => apiPost<unknown>(`/approvals/${requestId}/reopen`, { comment: comment.trim(), duration }, { auth: true });
