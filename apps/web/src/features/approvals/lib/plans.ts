import type { AmendMonthlyPlanDto, MonthlyPlanEntryDto, PlanLeaveDayDto, PlanOffDayDto, PlanRouteDto } from '@edhas/contracts';
import { WORKING_TYPE_LABEL } from './review';

/** A whole month at a glance: how many days of each working type. */
export function monthSummary(entries: readonly Pick<MonthlyPlanEntryDto, 'workingType'>[]): string {
  if (entries.length === 0) return 'No days planned.';
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.workingType, (counts.get(e.workingType) ?? 0) + 1);
  return [...counts]
    .map(
      ([type, n]) => `${n} ${WORKING_TYPE_LABEL[type as keyof typeof WORKING_TYPE_LABEL] ?? type}`,
    )
    .join(' · ');
}

/** Today as `YYYY-MM-DD` in the browser's zone. Only for what the screen offers: the server decides which days are still open. */
export const localToday = (): string => new Date().toLocaleDateString('en-CA');

/** The day after `date` (`YYYY-MM-DD`). */
export const nextDay = (date: string): string => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * What a trip means, day by day, for the editor to confirm: the day they leave, a stay on each day between, and the day they
 * travel back — each with the real route(s) of the trip.
 */
export function tripLines(date: string, returnDate: string, outStationRouteNames: readonly string[]): string[] {
  const routes = outStationRouteNames.join(', ');
  const lines = [`${planDayLabel(date)} · Leaves (${routes})`];
  for (let d = nextDay(date); d < returnDate; d = nextDay(d)) lines.push(`${planDayLabel(d)} · Stay (${routes})`);
  lines.push(`${planDayLabel(returnDate)} · In transit, back home (${routes})`);
  return lines;
}

/** `Mon 5 Oct`, for a plan's `YYYY-MM-DD` day, whatever the browser's zone. */
export function planDayLabel(date: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${date}T00:00:00Z`));
}

export function sortedEntries<T extends Pick<MonthlyPlanEntryDto, 'planDate'>>(
  entries: readonly T[],
): T[] {
  return [...entries].sort((a, b) => a.planDate.localeCompare(b.planDate));
}

/** "Weekly off" or "Holiday · Durga Puja". */
export const offDayLabel = (day: PlanOffDayDto): string => (day.reason === 'HOLIDAY' ? `Holiday · ${day.name ?? ''}` : 'Weekly off');

/** "Leave · Casual" or "Leave · Casual · waiting" (2026-11-30). */
export const leaveDayLabel = (day: PlanLeaveDayDto): string => ['Leave', day.leaveType, day.status === 'WAITING' ? 'waiting' : null].filter(Boolean).join(' · ');

/**
 * The month as the reviewer reads it: every planned day, every locked day (weekly off, holiday) and every leave day, in date order.
 * A day can have both an entry and a lock only in a plan saved before the lock (a holiday HR added, a leave asked for after the plan
 * was sent); the screen flags it.
 */
export function monthRows<T extends Pick<MonthlyPlanEntryDto, 'planDate'>>(
  entries: readonly T[],
  offDays: readonly PlanOffDayDto[],
  leaveDays: readonly PlanLeaveDayDto[] = [],
): Array<{ date: string; entry: T | null; off: PlanOffDayDto | null; leave: PlanLeaveDayDto | null }> {
  const off = new Map(offDays.map((d) => [d.date, d]));
  const leave = new Map(leaveDays.map((d) => [d.date, d]));
  const rows = new Map<string, { date: string; entry: T | null; off: PlanOffDayDto | null; leave: PlanLeaveDayDto | null }>();
  for (const entry of entries) rows.set(entry.planDate, { date: entry.planDate, entry, off: off.get(entry.planDate) ?? null, leave: leave.get(entry.planDate) ?? null });
  for (const d of offDays) if (!rows.has(d.date)) rows.set(d.date, { date: d.date, entry: null, off: d, leave: leave.get(d.date) ?? null });
  for (const d of leaveDays) if (!rows.has(d.date)) rows.set(d.date, { date: d.date, entry: null, off: null, leave: d });
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** A day while it is being edited: a plan entry whose `returnDate` may be unset. */
export type DraftDay = Pick<MonthlyPlanEntryDto, 'workingType' | 'workWith' | 'routeIds' | 'remarks' | 'dayKind' | 'fromPlaceId' | 'toPlaceId' | 'workAt' | 'returnDay'> & { returnDate: string | null };

/** A day planned From → To (2026-11-26), rather than by a list of routes (older days). */
export const hasPlaces = (day: Pick<DraftDay, 'fromPlaceId' | 'toPlaceId'>) => Boolean(day.fromPlaceId || day.toPlaceId);

export const isTripDay = (kind: DraftDay['dayKind'] | undefined) => kind === 'STAY' || kind === 'TRANSIT';
/** Only these use routes, colleagues and trips (the server refuses routes on any other type). */
export const isFieldDay = (t: DraftDay['workingType']) => t === 'FIELD_WORK' || t === 'DOCTOR_CAMPAIGN';

/** A day after its working type changed: a type that isn't a field day drops its routes, colleagues and trip, as the phone does. */
export const clearedForType = (day: DraftDay): DraftDay =>
  isFieldDay(day.workingType) ? day : { ...day, routeIds: [], workWith: [], returnDate: null, fromPlaceId: null, toPlaceId: null, workAt: null, returnDay: null };

export const draftsOf = (entries: readonly MonthlyPlanEntryDto[]): Record<string, DraftDay> =>
  Object.fromEntries(entries.map(({ planDate, ...day }) => [planDate, { ...day, returnDate: day.returnDate ?? null }]));

const sameSet = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
const sameDay = (a: DraftDay | undefined, b: DraftDay | undefined) =>
  !!a &&
  !!b &&
  a.workingType === b.workingType &&
  (a.remarks ?? '') === (b.remarks ?? '') &&
  a.returnDate === b.returnDate &&
  (a.fromPlaceId ?? null) === (b.fromPlaceId ?? null) &&
  (a.toPlaceId ?? null) === (b.toPlaceId ?? null) &&
  (a.workAt ?? null) === (b.workAt ?? null) &&
  (a.returnDay ?? null) === (b.returnDay ?? null) &&
  sameSet(a.routeIds, b.routeIds) &&
  sameSet(a.workWith, b.workWith);

/** The days the editor changed, added or removed against the plan as loaded. A trip's stay and return days follow their first day, so they are not counted. */
export function changedDates(original: Record<string, DraftDay>, edited: Record<string, DraftDay>): string[] {
  return [...new Set([...Object.keys(original), ...Object.keys(edited)])]
    .filter((d) => !isTripDay(original[d]?.dayKind) && !isTripDay(edited[d]?.dayKind) && !sameDay(original[d], edited[d]))
    .sort();
}

/** What the server takes (`PATCH /planning/monthly/:id/amend`): no stay/transit days, `returnDate` only on a trip's first day. */
export function amendEntries(edited: Record<string, DraftDay>): AmendMonthlyPlanDto['entries'] {
  return Object.keys(edited)
    .sort()
    .filter((d) => !isTripDay(edited[d]!.dayKind))
    .map((planDate) => {
      const day = edited[planDate]!;
      const { workingType, workWith, routeIds, remarks, returnDate } = day;
      const field = isFieldDay(workingType);
      // A From → To day sends its places; the server finds the route between them. No trips on such a day.
      const placed = field && hasPlaces(day);
      return {
        planDate,
        workingType,
        workWith: field ? workWith : [],
        routeIds: field && !placed ? routeIds : [],
        fromPlaceId: placed ? (day.fromPlaceId ?? null) : null,
        toPlaceId: placed ? (day.toPlaceId ?? null) : null,
        workAt: placed ? (day.workAt ?? null) : null,
        returnDay: placed ? (day.returnDay ?? null) : null,
        remarks: remarks?.trim() ? remarks.trim() : null,
        ...(field && !placed && returnDate ? { returnDate } : {}),
      };
    });
}

/** The same day checks the employee's own plan makes, so a mistake is caught before the server says so; null when the day is fine. */
export function dayProblem(
  day: DraftDay,
  date: string,
  ctx: { routes: readonly PlanRouteDto[]; edited: Record<string, DraftDay>; offDates: readonly string[] },
): string | null {
  if (!isFieldDay(day.workingType)) return day.routeIds.length > 0 || day.returnDate || hasPlaces(day) ? 'Only a field work or doctor campaign day has places, routes or a trip.' : null;
  if (hasPlaces(day)) return !day.fromPlaceId ? 'Choose where you work that day.' : !day.toPlaceId ? 'Choose where you work that day.' : null;
  if (day.routeIds.length === 0) return 'Choose where the day starts and where it goes.';
  if (!day.returnDate) return null;
  if (!ctx.routes.some((r) => r.routeType === 'OUT_STATION' && day.routeIds.includes(r.id))) return 'A trip needs an out-station route. Add one, or clear the return date.';
  if (day.returnDate <= date) return 'The return date must be after the day they leave.';
  const clash = Object.keys(ctx.edited).find((d) => d > date && d <= day.returnDate! && !isTripDay(ctx.edited[d]!.dayKind) && !ctx.offDates.includes(d));
  if (clash) return `${planDayLabel(clash)} is already planned. Clear it, or choose an earlier return date.`;
  // A weekly off or holiday inside the trip (or the return day) is fine: it stays what it is, with no stay entry and no DA (decision-log 2026-11-19).
  return null;
}

/** Puts a day into the month; a trip's old stay and return days go (the server writes the new ones on save). `day` null removes it. */
export function withDay(edited: Record<string, DraftDay>, date: string, day: DraftDay | null): Record<string, DraftDay> {
  const next = { ...edited };
  const oldReturn = edited[date]?.returnDate;
  if (day) next[date] = { ...day, dayKind: 'NORMAL' };
  else delete next[date];
  if (oldReturn) for (const d of Object.keys(next)) if (d > date && d <= oldReturn && isTripDay(next[d]!.dayKind)) delete next[d];
  return next;
}
