/** The designation level of an MR; every level above it is a manager (a manager needs no direct report to be one). */
export const MR_LEVEL = 1;

/** What a planned day is for (ERD Module 5). */
export const WORKING_TYPES = ['FIELD_WORK', 'DOCTOR_CAMPAIGN', 'MEETING', 'CONFERENCE', 'STRIKE'] as const;
export type WorkingType = (typeof WORKING_TYPES)[number];
/** Field work and a doctor campaign are the days that go to doctors and chemists: they have Routes and doctors. */
export const isFieldDay = (t: WorkingType): boolean => t === 'FIELD_WORK' || t === 'DOCTOR_CAMPAIGN';

/**
 * What a day is in an out-station trip. `NORMAL`: an ordinary day (the trip's first day is one too). `STAY`: a night away
 * between the trip's first day and its end — DA, no TA. `TRANSIT`: the day the employee travels back — TA, with DA at the
 * ex-station rate. Only the server sets STAY and TRANSIT, when it expands a trip entry's `returnDate`.
 */
export const DAY_KINDS = ['NORMAL', 'STAY', 'TRANSIT'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

/**
 * Where a Daily Plan's body came from. `MONTHLY`: written from an approved Monthly Plan's entry, so the owner can't edit it —
 * they submit it as it is, and only a manager or Admin can amend it. `MANUAL`: the owner wrote it (a day the Monthly Plan
 * didn't cover, or from before inheritance).
 */
export const PLAN_SOURCES = ['MANUAL', 'MONTHLY'] as const;
export type PlanSource = (typeof PLAN_SOURCES)[number];

/** The approval kinds Planning registers; `recordId` is the Plan's id. */
export const PLAN_KINDS = ['DAILY_PLAN', 'MONTHLY_PLAN'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** One planned day — a `DailyPlan`'s body, and each `MonthlyPlanEntry`. */
export interface PlanDay {
  workingType: WorkingType;
  dayKind: DayKind;
  /** Accompanying colleagues' user ids. */
  workWith: string[];
  /**
   * The route travelled. Since 2026-11-26 a field day is one From → To along a typed route, and the server keeps that route here (none when
   * From = To: a day spent at one place). A day from before then (or from an older phone sending several) may list several routes and no places.
   */
  routeIds: string[];
  /** Where the day starts and ends (2026-11-26). Both set on a field day planned From → To; null or absent otherwise. */
  fromPlaceId?: string | null | undefined;
  toPlaceId?: string | null | undefined;
  /**
   * Which end the person works at (2026-12-04): `FROM` on a day that ends back home after working at From (a return), `TO` otherwise.
   * Doctors, chemists and "Works with" follow this place. Null or absent: the To place, as before. Only the Tour Plan sets it.
   */
  workAt?: WorkAt | null | undefined;
  /** "Return day" as the person set it, on an Out-station route only (2026-12-07); null: pay reads it from From and To. */
  returnDay?: boolean | null | undefined;
  remarks: string | null;
}

export const WORK_AT = ['FROM', 'TO'] as const;
export type WorkAt = (typeof WORK_AT)[number];

/** The place a day's doctors, chemists and colleagues are at: From when the day says `FROM` (and has two different places), else To. */
export const workPlaceOf = (day: { fromPlaceId?: string | null | undefined; toPlaceId?: string | null | undefined; workAt?: WorkAt | null | undefined }): string | null =>
  day.workAt === 'FROM' && day.fromPlaceId && day.fromPlaceId !== day.toPlaceId ? day.fromPlaceId : (day.toPlaceId ?? null);

/** Two planned days say the same thing: working type, kind, remarks, and the same routes and colleagues in any order. */
export const sameDay = (a: PlanDay, b: PlanDay): boolean =>
  a.workingType === b.workingType &&
  a.dayKind === b.dayKind &&
  a.remarks === b.remarks &&
  [...a.routeIds].sort().join() === [...b.routeIds].sort().join() &&
  (a.fromPlaceId ?? null) === (b.fromPlaceId ?? null) &&
  (a.toPlaceId ?? null) === (b.toPlaceId ?? null) &&
  workPlaceOf(a) === workPlaceOf(b) &&
  // A day saved before "Return day" has none: that is not a change.
  (a.returnDay == null || b.returnDay == null || a.returnDay === b.returnDay) &&
  [...a.workWith].sort().join() === [...b.workWith].sort().join();

/** One doctor on a Daily Plan, picked by the MR for the day. */
export interface PlannedDoctor {
  doctorId: string;
}
