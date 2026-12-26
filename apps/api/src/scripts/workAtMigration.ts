import { asSeenFromHome, placeDayKind, type DayPlace } from '@/modules/field-activity/application/taDaCalculator.js';

/** A planned day as the migration reads it: just its places, and the choice if one is already saved. */
export interface WorkAtDay {
  fromPlaceId: string | null;
  toPlaceId: string | null;
  workAt?: string | null | undefined;
  returnDay?: boolean | null | undefined;
  routeIds?: string[] | undefined;
}

/** What the migration needs to know about the day's owner. */
export interface WorkAtOwner {
  ownHqId: string;
  place(id: string): DayPlace | undefined;
  /** The route from the owner's HQ town to a place of another HQ (how a "near town" is read), or null. */
  routeFromHomeTown(placeId: string): { routeType: DayPlace['type']; status?: string } | null;
  /** Whether the day's route is typed Out-station. */
  isOutStationRoute?(routeId: string): boolean;
}

/**
 * What `workAt` a saved day should get (decision 2026-12-04): `FROM` on a day the TA/DA rule reads as a return (From away, To not — the person
 * works where they left from), `TO` on any other day between two places. `null` — leave the day alone — when it already has a choice, has no two
 * different places (older days, a day at one place, meetings), or a place can't be found.
 */
export function workAtFor(day: WorkAtDay, owner: WorkAtOwner): 'FROM' | 'TO' | null {
  if (day.workAt === 'FROM' || day.workAt === 'TO') return null;
  const kind = kindOf(day, owner);
  return kind === null ? null : kind === 'RETURN' ? 'FROM' : 'TO';
}

/** The "Return day" a saved Out-station day gets (2026-12-07): what its pay already reads it as, so no amount changes. */
export function returnDayFor(day: WorkAtDay, owner: WorkAtOwner): boolean | null {
  if (day.returnDay != null || !day.routeIds?.[0] || !owner.isOutStationRoute?.(day.routeIds[0])) return null;
  const kind = kindOf(day, owner);
  return kind === null ? null : kind === 'RETURN';
}

function kindOf(day: WorkAtDay, owner: WorkAtOwner) {
  if (!day.fromPlaceId || !day.toPlaceId || day.fromPlaceId === day.toPlaceId) return null;
  const rawFrom = owner.place(day.fromPlaceId);
  const rawTo = owner.place(day.toPlaceId);
  if (!rawFrom || !rawTo) return null;
  const from = asSeenFromHome(rawFrom, owner.ownHqId, rawFrom.hqId === owner.ownHqId ? null : owner.routeFromHomeTown(rawFrom.id));
  const to = asSeenFromHome(rawTo, owner.ownHqId, rawTo.hqId === owner.ownHqId ? null : owner.routeFromHomeTown(rawTo.id));
  return placeDayKind(from, to, owner.ownHqId);
}

/** One document's change: the `$set` paths (each a day that had no choice), and the day's date for the report. */
export interface WorkAtChange {
  collection: 'monthlyplans' | 'dailyplans';
  id: string;
  /** `planMonth` or `planDate`, for the report. */
  label: string;
  set: Record<string, 'FROM' | 'TO' | boolean>;
}

type Doc = Record<string, unknown> & { _id: unknown };
const str = (v: unknown): string | null => (v == null ? null : String(v));
const dayOf = (d: Record<string, unknown> | null | undefined): WorkAtDay => ({ fromPlaceId: str(d?.fromPlaceId), toPlaceId: str(d?.toPlaceId), workAt: str(d?.workAt),
  returnDay: (d?.returnDay as boolean | null | undefined) ?? null,
  routeIds: ((d?.routeIds as unknown[] | undefined) ?? []).map(String),
});

/** Adds what one saved day is missing, under `prefix`. */
function fill(set: WorkAtChange['set'], prefix: string, raw: Record<string, unknown> | null | undefined, owner: WorkAtOwner): void {
  const day = dayOf(raw);
  const workAt = workAtFor(day, owner);
  if (workAt) set[`${prefix}workAt`] = workAt;
  const returnDay = returnDayFor(day, owner);
  if (returnDay !== null) set[`${prefix}returnDay`] = returnDay;
}

/** Every day of a Monthly Plan (`entries` and the `approvedEntries` snapshot a diff compares against) that needs a choice. */
export function planMonthlyWorkAt(doc: Doc, owner: WorkAtOwner): WorkAtChange | null {
  const set: WorkAtChange['set'] = {};
  for (const field of ['entries', 'approvedEntries'] as const) {
    ((doc[field] as Array<Record<string, unknown>> | undefined) ?? []).forEach((e, i) => fill(set, `${field}.${i}.`, e, owner));
  }
  return Object.keys(set).length > 0 ? { collection: 'monthlyplans', id: String(doc._id), label: String(doc.planMonth), set } : null;
}

/** A Daily Plan's own day, and the Monthly Plan's version it was changed from (`plannedFrom`), which a "changed from monthly" test compares. */
export function planDailyWorkAt(doc: Doc, owner: WorkAtOwner): WorkAtChange | null {
  const set: WorkAtChange['set'] = {};
  fill(set, '', doc, owner);
  fill(set, 'plannedFrom.', doc.plannedFrom as Record<string, unknown> | null, owner);
  return Object.keys(set).length > 0 ? { collection: 'dailyplans', id: String(doc._id), label: String(doc.planDate), set } : null;
}

/** What `--restore` does with a backup: each change's paths, unset (every one was absent before, so unsetting is the exact inverse). */
export interface WorkAtBackup {
  createdAt: string;
  database: string;
  changes: WorkAtChange[];
}
export const unsetOf = (change: WorkAtChange): Record<string, ''> => Object.fromEntries(Object.keys(change.set).map((path) => [path, '' as const]));
