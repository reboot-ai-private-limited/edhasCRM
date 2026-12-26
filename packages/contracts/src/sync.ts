/**
 * The wire format of offline sync (docs/LLD/sync.md), shared by `apps/api` and the phone. Dates are ISO
 * 8601 strings with a timezone. Money is whole paise. `apps/api` builds its responses against these
 * types, so a field renamed here is a compile error there and in the app.
 */
import type { GeoPoint } from './geofence.js';
import type { HttpSuccessBody } from './http.js';
import type { PlanLeaveDayDto, PlanOffDayDto } from './planning.js';
import type { WeeklyOffVersion } from './weeklyOff.js';

// ---- Push: the daily report's Submit -----------------------------------------------------------

/** One record the phone sends at Submit. */
export interface SyncRecord<Kind extends string = string, Payload = unknown> {
  /** The phone's own UUID for it, made when the record was created — what makes a retry safe. */
  clientId: string;
  kind: Kind;
  /** Client ids of the records that must be applied first. A record whose parent failed fails too. */
  dependsOn: string[];
  /** When the MR made it on the phone; cutoffs are judged on this (sign-off G3). */
  clientCreatedAt: string;
  payload: Payload;
}

export interface SyncPushRequest {
  /** At most `SYNC_MAX_BATCH` (100): send a bigger day in chunks, the DCR's own submit in the last one. */
  records: SyncRecord[];
}

export const SYNC_RESULT_STATUSES = ['SYNCED', 'ALREADY_SYNCED', 'FAILED'] as const;
export type SyncResultStatus = (typeof SYNC_RESULT_STATUSES)[number];

/** Why a record failed: a code the app acts on, and a message the MR can read. */
export interface SyncReason {
  code: string;
  message: string;
  /** Facts beside the message for the phone to use (e.g. `DOCTOR_VISIT_TOO_SOON`: `lastVisit`, `nextAllowed`); absent for most codes. */
  details?: Record<string, string>;
}

/** One record's outcome. There is one per record sent, in the order sent — never one verdict for the batch. */
export interface SyncRecordResult {
  clientId: string;
  status: SyncResultStatus;
  /** The id of what the server created (or already had). */
  serverId?: string;
  /**
   * The server's own version of what it made — the values it computed or overwrote (a call's geofence
   * result, say) — that the phone takes in place of its local ones (sign-off G10). Same on a retry.
   * Its shape depends on the record's kind.
   */
  data?: unknown;
  reason?: SyncReason;
}

export interface SyncPushResponse {
  results: SyncRecordResult[];
  summary: { synced: number; alreadySynced: number; failed: number };
}

/**
 * The codes the sync engine itself answers with; a kind's handler adds its own (below).
 * `INTERNAL` means "try Submit again"; `DEPENDENCY_FAILED` means a parent *in this batch* failed — fix it
 * first; `INVALID_DEPENDENCY` means a parent that is neither in this batch nor already synced (never sent, a
 * loop, or — across chunks — a parent that failed earlier: the server only knows what synced, so send parents
 * first and hold back the children of one that failed); `UNKNOWN_KIND` means the app is older than the
 * server; the rest name a problem with the record for the MR to fix.
 */
export const SYNC_ENGINE_CODES = ['DEPENDENCY_FAILED', 'INVALID_DEPENDENCY', 'UNKNOWN_KIND', 'CLIENT_TIME_INVALID', 'INTERNAL'] as const;

/** The record kinds the server accepts today; Phase 6 adds the calls, expenses, orders, gifts, services and the DCR submit. */
export const SYNC_RECORD_KINDS = ['NEW_DOCTOR', 'NEW_CHEMIST', 'DCR_SUBMIT', 'DOCTOR_CALL', 'CHEMIST_CALL', 'DOCTOR_FOLLOWUP', 'CHEMIST_FOLLOWUP', 'EXPENSE', 'DOCTOR_SERVICE', 'GIFT_DONE'] as const;
export type SyncRecordKind = (typeof SYNC_RECORD_KINDS)[number];

/** A Doctor the MR added offline (the same fields as `POST /field-master-data/doctors/added`, minus the client id). */
export interface NewDoctorPayload {
  routeId: string;
  name: string;
  address: string;
  specialty: string;
  qualification: string;
  email?: string | null;
  /** Optional: the clinic or hospital. */
  clinicName?: string | null;
  /** Required: 10–15 digits, optional leading `+`. No two doctors may share one (`409` on the `phone` field). */
  phone: string;
  dateOfBirth?: string | null;
  anniversary?: string | null;
  /** Required: visits per month (1–4). */
  visitFrequency: number;
  /** The phone's GPS when adding. */
  location: GeoPoint;
}
export type NewDoctorSyncRecord = SyncRecord<'NEW_DOCTOR', NewDoctorPayload>;

/** A Chemist the employee added offline (the same fields as `POST /field-master-data/chemists/added`, minus the client id). */
export interface NewChemistPayload {
  routeId: string;
  name: string;
  address: string;
  /** Required: 10–15 digits, optional leading `+`. No two chemists may share one (`409` on the `phone` field). */
  phone: string;
  /** The phone's GPS when adding. */
  location: GeoPoint;
}
export type NewChemistSyncRecord = SyncRecord<'NEW_CHEMIST', NewChemistPayload>;

// ---- The day's records (Field Activity) --------------------------------------------------------

/**
 * A Doctor Call (`DOCTOR_CALL`). The phone's own geofence result isn't sent: the server computes it, and refuses the call
 * (`NOT_AT_LOCATION`) unless the MR is within the radius of the doctor. The work type is not sent either: the server stamps the
 * day's plan type and the doctor's route type.
 */
export interface DoctorCallPayload {
  reportDate: string;
  doctorId: string;
  workWith: string[];
  remarks?: string | null;
  /** The phone's GPS at the call; `null` if it got no reading at all (the server then refuses the call). */
  capturedLocation: GeoPoint | null;
  /** The phone's reported accuracy for that reading, in meters. */
  accuracyMeters?: number | null;
  /** Samples given during the call: any active product and a quantity. Nothing is checked against a balance (2026-11). */
  samples?: Array<{ productId: string; quantity: number }>;
  /** LBL given (the product's page): just the product, each counts as one. */
  lbl?: Array<{ productId: string }>;
}

/** A Chemist Call (`CHEMIST_CALL`) — the same, without samples and without `workWith` (an older build that sends one is ignored). */
export type ChemistCallPayload = Omit<DoctorCallPayload, 'doctorId' | 'samples' | 'lbl' | 'workWith'> & { chemistId: string };

/** A follow-up (`DOCTOR_FOLLOWUP`, `CHEMIST_FOLLOWUP`): the name and remarks, recorded where the MR is — the same location rule as a call. */
export interface DoctorFollowupPayload {
  reportDate: string;
  doctorId: string;
  remarks: string;
  capturedLocation: GeoPoint | null;
  accuracyMeters?: number | null;
}
export interface ChemistFollowupPayload {
  reportDate: string;
  chemistId: string;
  remarks: string;
  capturedLocation: GeoPoint | null;
  accuracyMeters?: number | null;
}

/** The final submit of the day (`DCR_SUBMIT`). `remarks` is required on a meeting or conference day, optional otherwise. */
export interface DcrSubmitPayload {
  reportDate: string;
  remarks?: string | null;
}

/** What an MR may claim by hand; TA and DA are the server's to compute and are never sent. */
export const MANUAL_EXPENSE_TYPES = ['TRAVEL', 'MEAL', 'MISC'] as const;
export type ManualExpenseType = (typeof MANUAL_EXPENSE_TYPES)[number];

/** A manual expense (`EXPENSE`), in whole paise and more than zero. */
export interface ExpensePayload {
  reportDate: string;
  type: ManualExpenseType;
  amountPaise: number;
  remarks?: string | null;
}

/** What a Doctor Service can be (sign-off H4). */
/** What a new Doctor Service can be (2026-11-19). The two older types stay on old rows. */
export const DOCTOR_SERVICE_TYPES = ['HONORARIUM', 'CME', 'TRAINING', 'ONLINE_PROMOTION', 'OTHERS'] as const;
export const LEGACY_DOCTOR_SERVICE_TYPES = ['TOUR_PACKAGE', 'GIFT'] as const;
export type DoctorServiceType = (typeof DOCTOR_SERVICE_TYPES)[number] | (typeof LEGACY_DOCTOR_SERVICE_TYPES)[number];

/** A Doctor Service request (`DOCTOR_SERVICE`): sent for approval, in whole paise above zero. */
export interface DoctorServicePayload {
  doctorId: string;
  serviceType: DoctorServiceType;
  amountPaise: number;
  remarks?: string | null;
}

/** A gift the MR marked as given (`GIFT_DONE`). */
export interface GiftDonePayload {
  giftId: string;
}

/** What a call's result `data` carries back: the server's own geofence answer, which replaces the phone's. */
export interface CallResultData {
  geofence: { status: 'PASS' | 'FAIL' | 'UNVERIFIED'; distanceMeters: number | null; reason: 'NO_REGISTERED_LOCATION' | 'NO_GPS_READING' | 'LOW_ACCURACY' | null };
}

/** What a call, follow-up or the DCR's submit refuses with, beyond the engine's codes. */
export const DCR_REFUSAL_CODES = [
  'USER_BLOCKED',
  'MONTHLY_PLAN_NOT_APPROVED',
  'DAILY_PLAN_NOT_APPROVED',
  'DATE_IN_FUTURE',
  'DATE_MISMATCH',
  'DCR_LOCKED',
  /** The day's report is past its monthly cutoff (`DCR_SUBMIT_CUTOFF_DAY`: reports are due before that day of the next month begins) and Admin has not allowed it late; `details`: `reportDate`, `deadline`. */
  'DCR_SUBMIT_LATE',
  /** The employee's salary for the report's month is finalized, so nothing in that month's reports can change any more. */
  'PAYROLL_FINALIZED',
  'DOCTOR_NOT_FOUND',
  'DOCTOR_NOT_ASSIGNED',
  /** A manager's doctor call for a doctor not on that day's work-with plans (2026-11-27): log a follow-up instead. */
  'DOCTOR_NOT_ON_TEAM_PLAN',
  'CHEMIST_NOT_FOUND',
  'CHEMIST_ROUTE_NOT_ASSIGNED',
  /** A chemist call away from the day's To place (2026-11-27): log a follow-up for that chemist instead. */
  'CHEMIST_NOT_AT_PLACE',
  'NOT_AT_LOCATION',
  'CALL_NOT_ALLOWED_FOR_WORK_TYPE',
  'REMARKS_REQUIRED',
  'INVALID_WORK_WITH',
  'NO_SAMPLE_ALLOCATION',
  'SAMPLES_EXHAUSTED',
  'PRODUCT_NOT_FOUND',
  'GIFT_NOT_FOUND',
  'GIFT_ALREADY_DONE',
  /** A doctor call or follow-up within `DOCTOR_VISIT_GAP_DAYS` of another by the same employee; `details`: `lastVisit`, `nextAllowed`, `gapDays`. */
  'DOCTOR_VISIT_TOO_SOON',
  'INVALID_PAYLOAD',
] as const;

/** What `NEW_CHEMIST` refuses with: the same codes as `NEW_DOCTOR`. */
export const NEW_CHEMIST_REASON_CODES = ['INVALID_PAYLOAD', 'ROUTE_NOT_ASSIGNED', 'ADDED_AT_THE_SAME_TIME', 'MANAGER_NOT_ALLOWED', 'PHONE_ALREADY_USED', 'LIMIT_REACHED'] as const;

/** What `NEW_DOCTOR` refuses with, beyond the engine's codes. */
export const NEW_DOCTOR_REASON_CODES = ['INVALID_PAYLOAD', 'ROUTE_NOT_ASSIGNED', 'ADDED_AT_THE_SAME_TIME', 'MANAGER_NOT_ALLOWED', 'PHONE_ALREADY_USED', 'LIMIT_REACHED'] as const;

// ---- Draft backup ------------------------------------------------------------------------------

/** A draft to keep, or a removal (`deleted: true`, which needs no kind or payload). */
export type SyncDraftUpload =
  | { clientId: string; clientUpdatedAt: string; deleted?: false; kind: string; payload: unknown }
  | { clientId: string; clientUpdatedAt: string; deleted: true };

export interface SyncPutDraftsRequest {
  drafts: SyncDraftUpload[];
}

export const SYNC_DRAFT_STATUSES = ['STORED', 'STALE', 'SUBMITTED', 'REJECTED'] as const;
export type SyncDraftStatus = (typeof SYNC_DRAFT_STATUSES)[number];

export interface SyncDraftResult {
  clientId: string;
  status: SyncDraftStatus;
  reason?: SyncReason;
}

export interface SyncPutDraftsResponse {
  results: SyncDraftResult[];
  summary: { stored: number; stale: number; submitted: number; rejected: number };
}

export const SYNC_DRAFT_REASON_CODES = ['DRAFT_TOO_LARGE', 'DRAFT_LIMIT_REACHED', 'CLIENT_TIME_INVALID'] as const;

export interface SyncDraft {
  clientId: string;
  kind: string;
  clientUpdatedAt: string;
  payload: unknown;
}

export interface SyncDraftsPage {
  drafts: SyncDraft[];
  /** Pass as `after` for the next page; `null` on the last. */
  nextCursor: string | null;
}

// ---- Pull: the phone's reference data ----------------------------------------------------------

export const SYNC_SOURCE_NAMES = ['config', 'fieldActivity', 'fieldMasterData', 'hr', 'planning', 'territory'] as const;
export type SyncSourceName = (typeof SYNC_SOURCE_NAMES)[number];

export type SyncSourceResult<Data> =
  | { version: string; unchanged: true }
  | { version: string; data: Data }
  | { error: { code: string; message: string } };

export interface SyncPullResponse {
  /** The server's clock, so the phone can tell how far its own is off. */
  serverTime: string;
  sources: {
    config?: SyncSourceResult<ConfigSnapshot>;
    fieldActivity?: SyncSourceResult<FieldActivitySnapshot>;
    fieldMasterData?: SyncSourceResult<FieldMasterDataSnapshot>;
    hr?: SyncSourceResult<HrSnapshot>;
    planning?: SyncSourceResult<PlanningSnapshot>;
    territory?: SyncSourceResult<TerritorySnapshot>;
  };
}

export interface ConfigSnapshot {
  /** Setting key → value, as text. */
  settings: Record<string, string>;
}

export interface FieldMasterDataSnapshot {
  doctors: Array<{
    id: string;
    /** Kept for older apps: the route the doctor is reached by. Since 2026-11-26 the doctor sits on `placeId`. */
    routeId: string;
    /** Where the doctor sits; a day whose To place is this one offers the doctor. Absent from older servers. */
    placeId?: string | undefined;
    name: string;
    address: string;
    email: string | null;
    clinicName: string | null;
    phone: string | null;
    /** Profile photo address, or `null`; show initials when `null`. */
    photoUrl: string | null;
    specialty: string;
    qualification: string;
    dateOfBirth: string | null;
    anniversary: string | null;
    mrfLakhs?: number | null;
    visitFrequency: number | null;
    location: GeoPoint | null;
  }>;
  /** Doctors the MR added that are still waiting for approval. */
  pendingDoctors: Array<{
    id: string;
    routeId: string;
    placeId?: string | undefined;
    name: string;
    address: string;
    specialty: string;
    qualification: string;
    location: GeoPoint | null;
    photoUrl: string | null;
    /** Where its request stands (`SUBMITTED`, `WITHDRAWN`, `REJECTED`…) (2026-11-27). Absent from older servers. */
    state?: string;
  }>;
  /** The active specialities, A–Z: the dropdown the app offers when adding a Doctor. A Doctor's speciality must be one of them. */
  specialties: string[];
  chemists: Array<{ id: string; routeId: string; placeId?: string | undefined; name: string; address: string; phone: string | null; location: GeoPoint | null }>;
  distributors: Array<{
    id: string;
    routeIds: string[];
    /** The places it serves (2026-11-26); absent from older servers. */
    placeIds?: string[] | undefined;
    name: string;
    gstNumber: string;
    contactPerson: string;
    mobile: string;
    address: string;
    location: GeoPoint | null;
  }>;
  products: Array<{
    id: string;
    name: string;
    sku: string;
    category: string;
    composition: string | null;
    type: string | null;
    packSize: string | null;
    shortName?: string | null;
    ptsPaise: number | null;
    ptrPaise: number | null;
    mrpPaise: number | null;
    gstPercent: number | null;
    division: string | null;
  }>;
  sampleAllocations: Array<{ id: string; doctorId: string; productId: string; quantityAllocated: number; quantityRemaining: number }>;
}

export interface TerritorySnapshot {
  routes: Array<{
    id: string;
    name: string;
    hqId: string;
    hqName: string;
    routeType: 'HQ' | 'EX_STATION' | 'OUT_STATION';
    /** Decimal kilometres as text; `null` when the distance could not be calculated. */
    distanceKm: string | null;
    distanceStatus: 'CALCULATED' | 'FAILED';
    /** Paise per km. */
    taPerKmRateOverridePaise: number | null;
    /** A fixed TA for a day on the route (2026-11-26). Absent from older servers. */
    taFixedPaise?: number | null | undefined;
    /** The route's two places (both ways); null on one not migrated. Absent from older servers. */
    fromPlaceId?: string | null | undefined;
    toPlaceId?: string | null | undefined;
  }>;
  /** The places of the HQ the employee is based in, HQ town first (2026-11-26). Absent from older servers. */
  places?: Array<{ id: string; hqId: string; name: string; type: 'HQ' | 'EX_STATION' | 'OUT_STATION'; isHqTown: boolean }> | undefined;
  hq: { hqId: string; hqName: string; zoneId: string; zoneName: string } | null;
}

export interface HrSnapshot {
  leaveYear: number;
  leaveYearFrom: string;
  leaveYearTo: string;
  /** The weekday that is off every week today; `SUNDAY` when none is. Kept for a phone that predates `weeklyOffSchedule`. */
  weeklyOffDay: string;
  /** The weekly off rule sets, each with the date it starts on (e.g. every Sunday plus the 1st and 3rd Saturday). */
  weeklyOffSchedule: WeeklyOffVersion[];
  leaveBackdateDays: number;
  leaveTypes: Array<{ id: string; name: string; isPaid: boolean }>;
  balances: Array<{ leaveTypeId: string; leaveTypeName: string; allocatedDays: number; usedDays: number; pendingDays: number; availableDays: number }>;
  holidays: Array<{ name: string; date: string; scope: 'NATIONAL' | 'ZONE' | 'HQ' }>;
}

/** A DCR's approval status as the phone shows it; `DRAFT` until it has been submitted. */
export type DcrStatusName = 'DRAFT' | 'SUBMITTED' | 'MANAGER_APPROVED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'REOPENED';

/**
 * What the phone caches of Field Activity (LLD sync.md, Pull): whether it is blocked, the last week's daily
 * reports with their status and money, its Doctor Services with their status, and the gifts still to give.
 * Money is whole paise. The server's answer at Submit is the one that counts; this is for showing the state.
 */
export interface FieldActivitySnapshot {
  /** A compliance block (missed reports): the phone can say so before the MR types anything. Only Admin clears it. */
  blocked: boolean;
  /** Today's date in the business timezone. */
  today: string;
  /** From a week back to today, oldest first. */
  dcrs: Array<{
    id: string;
    reportDate: string;
    status: DcrStatusName;
    approvalRequestId: string | null;
    doctorCalls: number;
    chemistCalls: number;
    followups: number;
    taPaise: number;
    daPaise: number;
    otherExpensesPaise: number;
    paidPaise: number;
  }>;
  /** The MR's own, newest first, at most 100. An Admin-made one is `APPROVED`. */
  doctorServices: Array<{
    id: string;
    doctorId: string;
    serviceType: DoctorServiceType;
    amountPaise: number;
    remarks: string | null;
    origin: 'MR' | 'ADMIN';
    status: DcrStatusName;
    approvalRequestId: string | null;
  }>;
  /** Gifts for the MR's Doctors that are still to be given, newest first. Marking one done is the `GIFT_DONE` record. */
  pendingGifts: Array<{ id: string; doctorId: string; productName: string; amountPaise: number }>;
}

export const PLAN_STATUSES = ['DRAFT', 'SUBMITTED', 'MANAGER_APPROVED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'REOPENED'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export const WORKING_TYPES = ['FIELD_WORK', 'DOCTOR_CAMPAIGN', 'MEETING', 'CONFERENCE', 'STRIKE'] as const;
export type WorkingType = (typeof WORKING_TYPES)[number];
/** The days that go to doctors and chemists: they have Routes and calls. A campaign pays DA but no TA. */
export const isFieldDay = (t: WorkingType): boolean => t === 'FIELD_WORK' || t === 'DOCTOR_CAMPAIGN';

export const DAY_KINDS = ['NORMAL', 'STAY', 'TRANSIT'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

/** A colleague named on a plan day: `label` is what to print, `Asha Rao (ASM)`, or just the name with no designation. */
export interface PlanPersonDto {
  id: string;
  name: string;
  designation: string | null;
  label: string;
}

/** A doctor on a manager's plan, as Dr Call shows it (2026-12-01). `assignedTo` is the MR who holds them. */
export interface PlanDoctorCard {
  id: string;
  routeId: string;
  placeId: string;
  name: string;
  address: string;
  clinicName: string | null;
  phone: string | null;
  photoUrl: string | null;
  specialty: string;
  visitFrequency: number | null;
  location: GeoPoint | null;
  assignedTo: { userId: string; name: string; employeeCode: string };
}

export interface PlanningSnapshot {
  /** Today's date in the business timezone. */
  today: string;
  /**
   * A manager's planned doctors (2026-12-01): today's plan doctors who are held by someone below them, with what Dr Call shows and checks,
   * so the phone needn't read the whole team's list first. Their own doctors are in Field Master Data. Only for a manager; older servers
   * and an MR's pull leave it out.
   */
  planDoctors?: PlanDoctorCard[];
  /**
   * This month's and next month's Tour Plan windows (2026-11-27), known whether or not a plan exists: past `submitDeadline` the month is
   * locked unless `lateSubmitAllowedUntil` (Admin's late-submission exception, or a reopen) is set. Older servers leave it out.
   */
  monthWindows?: Array<{ planMonth: string; submitDeadline: string; lateSubmitAllowedUntil: string | null }>;
  dailyPlans: Array<{
    id: string;
    planDate: string;
    workingType: WorkingType;
    dayKind: DayKind;
    workWith: string[];
    /** The same colleagues as `workWith`, named (current designation). */
    workWithPeople: PlanPersonDto[];
    routeIds: string[];
    /** Where the day starts and ends (2026-11-26); absent from older servers. */
    fromPlaceId?: string | null | undefined;
    toPlaceId?: string | null | undefined;
    /** Which end the person works at (2026-12-04): `FROM` on a day that ends back home, else `TO`; null or absent: the To place. */
    workAt?: 'FROM' | 'TO' | null | undefined;
    returnDay?: boolean | null | undefined;
    /** The places' names (2026-11-30); absent from older servers. */
    fromPlaceName?: string | null | undefined;
    toPlaceName?: string | null | undefined;
    /** The doctors to call: the MR's picks. */
    doctors: Array<{ doctorId: string }>;
    remarks: string | null;
    revision: number;
    status: PlanStatus;
    approvalRequestId: string | null;
    submitDeadline: string;
  }>;
  monthlyPlans: Array<{
    id: string;
    planMonth: string;
    /** Days nobody can change any more (over, or their Daily Plan has gone to approval). Absent from older servers. */
    lockedDays?: string[];
    /** Approved at some point, so a reopened or re-sent month still lets the days already approved be worked. Absent from older servers. */
    wasApproved?: boolean;
    entries: Array<{
      planDate: string;
      returnDate: string | null;
      workingType: WorkingType;
      dayKind: DayKind;
      workWith: string[];
      /** The same colleagues as `workWith`, named (current designation). */
      workWithPeople: PlanPersonDto[];
      routeIds: string[];
      fromPlaceId?: string | null | undefined;
      toPlaceId?: string | null | undefined;
      workAt?: 'FROM' | 'TO' | null | undefined;
      returnDay?: boolean | null | undefined;
      /** The places' names (2026-11-30); absent from older servers. */
      fromPlaceName?: string | null | undefined;
      toPlaceName?: string | null | undefined;
      remarks: string | null;
    }>;
    revision: number;
    status: PlanStatus;
    approvalRequestId: string | null;
    submitDeadline: string;
  }>;
  /**
   * The locked days of this month and the next (weekly off, holidays of the employee's main HQ), whether or not a plan exists yet:
   * what the Monthly Plan screen shows locked offline. Not the HR snapshot's holiday list, which follows every HQ they cover.
   */
  planOffDays: PlanOffDayDto[];
  /** The days of the employee's leaves still in play, this month and the next (2026-11-30): shown, and locked after today, on the Monthly Plan screen. */
  planLeaveDays: PlanLeaveDayDto[];
}

/** The enveloped responses, as the phone receives them. */
export type SyncPushHttpResponse = HttpSuccessBody<SyncPushResponse>;
export type SyncPutDraftsHttpResponse = HttpSuccessBody<SyncPutDraftsResponse>;
export type SyncDraftsHttpResponse = HttpSuccessBody<SyncDraftsPage>;
export type SyncPullHttpResponse = HttpSuccessBody<SyncPullResponse>;
