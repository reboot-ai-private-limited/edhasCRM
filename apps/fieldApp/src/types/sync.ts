/**
 * The parts of the server's pull snapshots the app reads. Copied by hand from
 * packages/contracts/src/sync.ts (the app doesn't depend on that package) — keep in step.
 */

export type PlanStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'MANAGER_APPROVED'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'REOPENED';

export type WorkingTypeName = 'FIELD_WORK' | 'DOCTOR_CAMPAIGN' | 'MEETING' | 'CONFERENCE' | 'STRIKE';

/**
 * A day locked on the Monthly Plan (docs/mobile/monthlyplan.md rule 18): the weekly off, or a holiday of the main HQ.
 * `name` is the holiday's name (several joined with " / "), null for a weekly off.
 */
export type PlanOffDay = { date: string; reason: 'WEEKLY_OFF' | 'HOLIDAY'; name: string | null };
/** A day of one of the employee's leaves still in play (2026-11-30): `WAITING` with the manager, `APPROVED` once it counts. */
export type PlanLeaveDay = { date: string; leaveId: string; leaveType: string | null; status: 'WAITING' | 'APPROVED' };

/** A doctor on a manager's plan (2026-12-01); `assignedTo` is the MR who holds them. */
export type PlanDoctorCard = {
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
};

export type PlanningSnapshot = {
  /** Today's date in the business timezone, as of the pull. */
  today: string;
  /**
   * A manager's planned doctors with what Dr Call shows and checks (2026-12-01): today's plan doctors held by someone below them, so the
   * phone needn't read the whole team's list first. Their own doctors are in Field Master Data. Absent for an MR and from older servers.
   */
  planDoctors?: PlanDoctorCard[];
  /** This and next month's locked days. Absent from older servers, which lock only the weekly off day. */
  planOffDays?: PlanOffDay[];
  /** This and next month's leave days, waiting or approved: shown on the Tour Plan and locked after today. Absent from older servers. */
  planLeaveDays?: PlanLeaveDay[];
  dailyPlans: {
    id: string;
    planDate: string;
    workingType: WorkingTypeName;
    workWith: string[];
    routeIds: string[];
    /** Where the day starts and ends (2026-11-26); absent on older days. */
    fromPlaceId?: string | null;
    toPlaceId?: string | null;
    /** Which end the person works at (2026-12-04); null or absent: the To place. */
    workAt?: 'FROM' | 'TO' | null;
    returnDay?: boolean | null;
    /** The doctors to call: the MR's picks. Absent from older servers. */
    doctors?: { doctorId: string }[];
    /** A trip day the server wrote from the Tour Plan's `returnDate`. Absent from older servers. */
    dayKind?: 'NORMAL' | 'STAY' | 'TRANSIT';
    remarks: string | null;
    status: PlanStatus;
    approvalRequestId: string | null;
    submitDeadline: string;
  }[];
  /** This and next month's Tour Plan windows, whether or not a plan exists (2026-11-27). Absent from older servers. */
  monthWindows?: { planMonth: string; submitDeadline: string; lateSubmitAllowedUntil: string | null }[];
  monthlyPlans: {
    id: string;
    planMonth: string;
    /** Days nobody can change any more (over, or their Daily Plan has gone to approval). Absent from older servers. */
    lockedDays?: string[];
    /** Approved at some point, so a reopened or re-sent month still lets the days already approved be worked. Absent from older servers. */
    wasApproved?: boolean;
    entries: {
      planDate: string;
      workingType: WorkingTypeName;
      workWith: string[];
      routeIds: string[];
      /** Where the day starts and ends (2026-11-26); absent on older days. */
      fromPlaceId?: string | null;
      toPlaceId?: string | null;
      workAt?: 'FROM' | 'TO' | null;
      returnDay?: boolean | null;
      remarks: string | null;
      /** On a trip's first day: the day the employee comes back. Absent from older servers. */
      returnDate?: string | null;
      /** `STAY` / `TRANSIT` for the days the server wrote for an out-station trip. Absent from older servers. */
      dayKind?: 'NORMAL' | 'STAY' | 'TRANSIT';
    }[];
    status: PlanStatus;
    approvalRequestId: string | null;
    submitDeadline: string;
  }[];
};

export type FieldActivitySnapshot = {
  /** Compliance block: a missed daily report. Admin or a manager above the employee clears it, with a reason. */
  blocked: boolean;
  today: string;
  /** The last week's daily reports, oldest first. */
  dcrs?: { id: string; reportDate: string; status: PlanStatus; approvalRequestId?: string | null; doctorCalls: number; chemistCalls: number; followups: number }[];
  /** The MR's own Doctor Services, newest first (an Admin-made one is APPROVED). */
  doctorServices?: {
    id: string;
    doctorId: string;
    serviceType: DoctorServiceType;
    amountPaise: number;
    remarks: string | null;
    origin: 'MR' | 'ADMIN';
    status: PlanStatus;
    approvalRequestId: string | null;
  }[];
  /** Gifts for the MR's doctors still to be given, newest first. */
  pendingGifts?: { id: string; doctorId: string; productName: string; amountPaise: number }[];
};

/** The five a new request can be (2026-11-19) and the two older ones, which stay on old rows. */
export type DoctorServiceType = 'HONORARIUM' | 'CME' | 'TRAINING' | 'ONLINE_PROMOTION' | 'OTHERS' | 'TOUR_PACKAGE' | 'GIFT';

export type ConfigSnapshot = { settings: Record<string, string> };

export type TerritorySnapshot = {
  routes: {
    id: string;
    name: string;
    hqId: string;
    hqName: string;
    routeType: 'HQ' | 'EX_STATION' | 'OUT_STATION';
    distanceKm: string | null;
    /** Both ends of the route (2026-11-26; a route serves both ways). Absent from older servers. */
    fromPlaceId?: string | null;
    toPlaceId?: string | null;
  }[];
  /** The places of the HQ you are based in, HQ town first (2026-11-26): what your From and To are picked from. Absent from older servers. */
  places?: PlaceRow[];
  hq: { hqId: string; hqName: string; zoneId: string; zoneName: string } | null;
};

/** A town or station under an HQ. `type` is the DA a day there pays that HQ's own people. */
export type PlaceRow = { id: string; hqId: string; hqName?: string; name: string; type: 'HQ' | 'EX_STATION' | 'OUT_STATION'; isHqTown: boolean };

export type GeoPoint = { latitude: number; longitude: number };

/** What the Dr Call and Chemist Call screens read from the `fieldMasterData` pull source. */
export type FieldMasterDataSnapshot = {
  doctors: {
    id: string;
    routeId: string;
    /** Where it sits (2026-11-26): a day whose To place is this one offers it. Absent from older servers. */
    placeId?: string;
    name: string;
    address: string;
    email: string | null;
    /** The clinic or hospital, and a contact number; `null` when not set (absent from older servers). */
    clinicName?: string | null;
    phone?: string | null;
    specialty: string;
    qualification: string;
    location: GeoPoint | null;
    /** `YYYY-MM-DD`, optional. */
    dateOfBirth?: string | null;
    anniversary?: string | null;
    /** How many visits a month the MR should make (1–4); `null` = no target. */
    visitFrequency?: number | null;
    /** MRF in lakhs, for information. Absent from older servers. */
    mrfLakhs?: number | null;
    /** The doctor's photo, or `null` (show initials). Absent from older servers. */
    photoUrl?: string | null;
  }[];
  /** Doctors I added that are still waiting for approval. Absent from older servers. */
  pendingDoctors?: {
    id: string;
    routeId: string;
    /** Where it sits (2026-11-26): a day whose To place is this one offers it. Absent from older servers. */
    placeId?: string;
    name: string;
    address: string;
    specialty: string;
    qualification: string;
    location: GeoPoint | null;
    photoUrl: string | null;
    /** Where its request stands (2026-11-27); absent from older servers. */
    state?: string;
  }[];
  /** `phone` is `null` when not set (absent from older servers). */
  chemists: { id: string; routeId: string; /** Where it sits (2026-11-26): chemist calls are made at the day's To place. Absent from older servers. */ placeId?: string; name: string; address: string; phone?: string | null; location: GeoPoint | null }[];
  /** A distributor can be on several routes (the API sends `routeIds`; there is no single `routeId`). */
  /** `placeIds` (2026-11-27): the places it serves; `routeIds` is empty from newer servers. A manager's include their team's. */
  distributors?: { id: string; routeIds: string[]; placeIds?: string[]; name: string; address: string; location: GeoPoint | null; gstNumber?: string | null; contactPerson?: string | null; mobile?: string | null }[];
  products: {
    id: string;
    name: string;
    sku: string;
    packSize: string | null;
    shortName?: string | null;
    ptsPaise?: number | null;
    ptrPaise?: number | null;
    mrpPaise?: number | null;
  }[];
  /** The specialities the server accepts for a doctor, A–Z. */
  specialties: string[];
  sampleAllocations: { id: string; doctorId: string; productId: string; quantityAllocated: number; quantityRemaining: number }[];
};

/** A weekday that is off every week (`ALL`) or only in some occurrences (`[1, 3]`: the 1st Saturday is the Saturday on day 1-7). */
export type WeeklyOffRule = { weekday: string; weeks: 'ALL' | number[] };
export type WeeklyOffVersion = { effectiveFrom: string; rules: WeeklyOffRule[] };

/** What the Leave screen reads from the `hr` pull source (balances show offline from the last pull). */
export type HrSnapshot = {
  leaveYear: number;
  /** How many days back a leave may start. The server now always sends 366 (2026-11-02): use `leaveYearFrom` instead. */
  leaveBackdateDays: number;
  /** First and last day of the leave year (absent from an older server). A leave may start any day from `leaveYearFrom`, the past included. */
  leaveYearFrom?: string;
  leaveYearTo?: string;
  /** The one weekday that is off every week today (absent from an older server). */
  weeklyOffDay?: string;
  /** The weekly-off rule sets, each from its start date (absent from an older server). */
  weeklyOffSchedule?: WeeklyOffVersion[];
  leaveTypes: { id: string; name: string; isPaid: boolean }[];
  balances: {
    leaveTypeId: string;
    leaveTypeName: string;
    allocatedDays: number;
    usedDays: number;
    pendingDays: number;
    availableDays: number;
  }[];
};
