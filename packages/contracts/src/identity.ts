/** One row of `GET /identity/devices/pending` — a bare array, oldest request first. */
export interface PendingDeviceDto {
  id: string;
  userId: string;
  deviceName: string;
  deviceModel: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  status: string;
  requestedAt: string;
  employeeCode: string | null;
  employeeName: string | null;
}

export type UserListStatus = 'active' | 'pending' | 'inactive';

/** One row of `GET /identity/users`. */
export interface UserListItemDto {
  id: string;
  employeeCode: string;
  name: string;
  role: 'ADMIN' | 'HR' | 'ACCOUNTANT' | 'FIELD';
  designationId: string | null;
  managerId: string | null;
  /** The manager's name, so the list needs no second request. */
  managerName: string | null;
  /** The employee's current HQ and its zone (a copy kept on the profile); null for office staff or before an HQ is set. */
  hqId: string | null;
  zoneId: string | null;
  status: UserListStatus;
  photoUrl?: string | null;
  /** Office accounts only: what their salary still lacks, or that they have none. */
  payFlags?: PayFlag[];
}

export type PayFlag = 'NOT_ON_PAYROLL' | 'CTC_NOT_SET' | 'BANK_MISSING';

export const DESIGNATION_NAMES = ['MR', 'ASM', 'RSM', 'ZSM', 'NSM'] as const;
export type DesignationName = (typeof DESIGNATION_NAMES)[number];

/** One row of `GET /identity/designations` — a bare array, not paginated. `level` is the rank in the reporting chain (MR 1 … NSM 5), fixed by the name. */
export interface DesignationDto {
  id: string;
  name: DesignationName;
  level: number;
}
/** The level is not sent: it follows from the name. */
export type CreateDesignationDto = Pick<DesignationDto, 'name'>;

/** One row of `GET /identity/pay-bands` — a bare array. Money is whole paise (₹1 = 100). */
export interface PayBandDto {
  id: string;
  /** Free text, up to 20 characters, unique ignoring case (G1, Trainee, Senior …). */
  name: string;
  taPerKmRatePaise: number;
  /** DA for a day worked in an HQ / Ex-station / Out-station Area. */
  hqDaPaise: number;
  exStationDaPaise: number;
  outStationDaPaise: number;
}
export type CreatePayBandDto = Omit<PayBandDto, 'id'>;
export type UpdatePayBandDto = Partial<CreatePayBandDto>;

/** Body of `POST /identity/users`. Admin may create any role; HR only FIELD. Everything else is set later by the onboarding PATCH. */
export interface CreateUserDto {
  role: UserListItemDto['role'];
  /** Left out for office staff: the next GHC code is generated. */
  employeeCode?: string;
  name: string;
  password: string;
  email?: string;
  phone?: string;
}

export interface UserAddressDto {
  /** House / street. Absent on addresses saved before the onboarding wizard. */
  line1?: string | null;
  line2?: string | null;
  district: string;
  state: string;
  pincode: string;
  country: string;
}

export interface UserQualificationDto {
  degree: string;
  institute: string;
  yearOfPassing: number;
}

export interface UserPreviousEmploymentDto {
  companyName: string;
  joiningDate: string;
  endDate: string | null;
}

export interface UserBankDetailsDto {
  bankName: string;
  ifsc: string;
  accountNumber: string;
  accountHolderName: string;
  branchName: string | null;
}

export interface UserDocumentDto {
  id: string;
  type: string;
  url: string;
  publicId: string;
  uploadedAt: string;
}

/**
 * `GET /identity/users/:id` — the only place personal and bank details are returned.
 * `profile` is null until someone has filled in any of the details.
 */
export interface UserDetailDto {
  id: string;
  employeeCode: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: UserListItemDto['role'];
  status: UserListStatus;
  isBlocked: boolean;
  lastLoginAt: string | null;
  currentBlock: { reason: string; blockedAt: string } | null;
  /** Every block on the employee, newest first: who cleared each, in what role, and why. */
  blockHistory: Array<{
    reason: string;
    blockedAt: string;
    unblockedAt: string | null;
    unblockedBy: string | null;
    unblockedByRole: string | null;
    unblockReason: string | null;
  }>;
  profile: {
    designationId: string | null;
    payBandId: string | null;
    managerId: string | null;
    dateOfJoining: string | null;
    /** `YYYY-MM-DD`: the last day worked, set when deactivated (2026-10-22); null if they never left. */
    lastWorkingDay: string | null;
    /** `YYYY-MM-DD`: the first day back after a reactivation (rehire), or null. */
    rejoinedOn: string | null;
    /** On probation (off by default). While on, leave is paid for the probation months. */
    onProbation: boolean;
    /** Null: the probation length setting applies. 0: no probation. */
    probationMonths: number | null;
    /** Exactly 17 digits, or null. */
    esiNumber: string | null;
    epfNumber: string | null;
    hqId: string | null;
    zoneId: string | null;
    mobileNumber: string | null;
    alternateMobile: string | null;
    guardianName: string | null;
    dateOfBirth: string | null;
    address: UserAddressDto | null;
    permanentAddress: UserAddressDto | null;
    permanentSameAsPresent: boolean;
    /** Legacy free text from before `qualifications`. */
    qualification: string | null;
    qualifications: UserQualificationDto[];
    previousEmployment: UserPreviousEmploymentDto[];
    bankDetails: UserBankDetailsDto | null;
    documents: UserDocumentDto[];
    photoUrl?: string | null;
    /** Office accounts only. */
    onPayroll?: boolean;
    jobTitle?: string | null;
  } | null;
}

/** Body of `PATCH /identity/users/:id` — every section optional; an address or bank object is sent whole. */
export interface UpdateUserDto {
  /** The address password reset codes go to; `null` clears it. */
  email?: string | null;
  basicDetails?: {
    name?: string;
    mobileNumber?: string;
    alternateMobile?: string | null;
    /** `null` clears the three optional fields (guardian, joining date, qualification); a missing key leaves them alone. */
    guardianName?: string | null;
    dateOfBirth?: string;
    dateOfJoining?: string | null;
    onProbation?: boolean;
    /** Whole months 0–36; `null` goes back to the setting. */
    probationMonths?: number | null;
    /** Exactly 17 digits; `null` clears it. */
    esiNumber?: string | null;
    epfNumber?: string | null;
    qualification?: string | null;
    address?: UserAddressDto;
    permanentAddress?: UserAddressDto;
    permanentSameAsPresent?: boolean;
    qualifications?: UserQualificationDto[];
    previousEmployment?: UserPreviousEmploymentDto[];
  };
  bankDetails?: Omit<UserBankDetailsDto, 'branchName'> & { branchName?: string };
  designationId?: string;
  payBandId?: string;
  managerId?: string;
  /** Office accounts only. */
  onPayroll?: boolean;
  jobTitle?: string | null;
}

/** One address of the onboarding wizard; every field optional while a draft is half-filled. Pincode is 6 digits. */
export interface DraftAddressDto {
  line1?: string;
  line2?: string;
  district?: string;
  state?: string;
  pincode?: string;
  country?: string;
}

/** The wizard's data, a section per step. Dates are `YYYY-MM-DD`; money is whole paise. */
export interface EmployeeDraftDataDto {
  /** Read-only: the draft photo's address, set by `PUT /employee-drafts/:id/photo`, never by a save. */
  photoUrl?: string;
  personal?: {
    name?: string;
    /** 10 digits. */
    mobileNumber?: string;
    alternateMobile?: string;
    guardianName?: string;
    dateOfBirth?: string;
    /** Exactly 17 digits. */
    esiNumber?: string;
    epfNumber?: string;
    dateOfJoining?: string;
    onProbation?: boolean;
    probationMonths?: number;
  };
  /** Present: the draft is for an office account. */
  office?: { role?: 'ADMIN' | 'HR' | 'ACCOUNTANT'; jobTitle?: string; email?: string; onPayroll?: boolean };
  address?: { present?: DraftAddressDto; permanent?: DraftAddressDto; permanentSameAsPresent?: boolean };
  qualifications?: Array<{ degree?: string; institute?: string; yearOfPassing?: number }>;
  experience?: Array<{ companyName?: string; joiningDate?: string; endDate?: string }>;
  bank?: { bankName?: string; accountNumber?: string; accountHolderName?: string; ifsc?: string; branchName?: string };
  /** `managerId` is not needed when the designation is the top of the hierarchy. */
  work?: {
    designationId?: string;
    /** The main HQ; the first of `hqIds` when those are sent. Older drafts carry only this. */
    hqId?: string;
    managerId?: string;
    /** Zones covered: a ZSM's or NSM's. */
    zoneIds?: string[];
    /** HQs covered: an MR's, ASM's or RSM's (a ZSM may narrow a Zone to some of its HQs). */
    hqIds?: string[];
    /** The routes the new employee will hold; required for an MR. */
    routeIds?: string[];
  };
  compensation?: {
    payBandId?: string;
    ctcAnnualPaise?: number;
    /** `YYYY-MM` */
    effectiveFrom?: string;
    /** This employee's own Basic %, changed, removed and added lines. */
    structure?: CtcStructureDto;
  };
}

/** `GET /identity/employee-drafts` (a bare array, newest first) and `/:id`. */
export interface EmployeeDraftDto {
  id: string;
  createdBy: string;
  /** The furthest step reached (1–8). */
  step: number;
  data: EmployeeDraftDataDto;
  createdUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Body of `POST` and `PATCH /identity/employee-drafts`. A section sent replaces that section whole. */
export interface SaveEmployeeDraftDto {
  step?: number;
  data?: EmployeeDraftDataDto;
}

/** `POST /identity/employee-drafts/:id/finalize` — the password is shown once and never again. */
export interface FinalizedEmployeeDto {
  userId: string;
  employeeCode: string;
  password: string;
}

export const DEVICE_STATUSES = ['PENDING', 'REGISTERED', 'REJECTED', 'REMOVED'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** One row of `GET /identity/users/:id/devices` — every status, newest first. */
export interface UserDeviceDto {
  id: string;
  userId: string;
  deviceId: string;
  deviceName: string;
  deviceModel: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  status: DeviceStatus;
  requestedAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  /** A rejected phone is blocked until this passes, then it counts as new. */
  expiresAt: string | null;
  /** A live session exists on this phone. Only a registered phone can be logged in. */
  loggedIn: boolean;
  lastActiveAt: string | null;
}

/** One line of the org-wide CTC formula (`GET /identity/pay-components`, a bare array in display order). */
export type PayComponentKind = 'EARNING' | 'DEDUCTION';
/** A saved line can also be an employer contribution: CTC revisions from before employer EPF/ESI left the CTC (2026-10-14) still carry them. */
export type CtcLineKind = PayComponentKind | 'EMPLOYER_CONTRIBUTION';

/** Percentages are whole basis points (1% = 100, so ESI 0.75% is `75`); money is annual whole paise. */
export type PayComponentRuleDto =
  | { type: 'PERCENT_OF_CTC'; basisPoints: number }
  | { type: 'PERCENT_OF_COMPONENTS'; basisPoints: number; of: string[] }
  | { type: 'FIXED'; amountPaise: number }
  | { type: 'BALANCER' }
  /** Deduction: a share of the total earnings, only while the monthly salary is at or below the ESI wage ceiling. */
  | { type: 'ESI_PERCENT'; basisPoints: number }
  /** Deduction: the professional tax for the monthly salary, from the PTAX_SLABS setting. */
  | { type: 'PTAX_SLAB' };

export interface PayComponentDto {
  id: string;
  /** Upper-case and unique; what other components and an employee's overrides refer to. Fixed once created. */
  code: string;
  name: string;
  kind: PayComponentKind;
  rule: PayComponentRuleDto;
  order: number;
  isActive: boolean;
  /** Every employee has this line: it cannot be switched off, removed for one employee or given another rule. */
  mandatory: boolean;
}
export type CreatePayComponentDto = Omit<PayComponentDto, 'id'>;
export type UpdatePayComponentDto = Partial<Omit<PayComponentDto, 'id' | 'code'>>;

/** One line of an employee's CTC breakdown, annual paise. */
export interface CtcLineDto {
  code: string;
  name: string;
  kind: CtcLineKind;
  amountPaise: number;
  /** HR typed this amount for this employee instead of taking the formula's. */
  isOverridden: boolean;
}

/** The 400 body's `data` when a preview's earnings add up to more than the CTC: every earning, with the balancer negative by the overshoot. */
export interface CtcOverAllocatedDto {
  lines: CtcLineDto[];
}

/** `POST /identity/ctc/preview` — the breakdown worked out, nothing saved. */
/**
 * How one employee's CTC breakdown differs from the org's pay components: their own Basic %, a changed rule for a line,
 * lines left out, lines added. Basic and the balancer (the rest of the CTC) can be neither removed nor re-ruled.
 */
export interface CtcStructureDto {
  /** Basic as a share of CTC in basis points (40% = 4000), up to 10000. The org's own when absent. Not together with `basicMonthlyPaise`. */
  basicBasisPoints?: number;
  /** Basic as a monthly amount in paise, instead of a share of the CTC. */
  basicMonthlyPaise?: number;
  ruleOverrides: Record<string, PayComponentRuleDto>;
  /** Codes of org components not used for this employee. */
  removed: string[];
  extras: Array<{ code: string; name: string; kind: PayComponentKind; rule: PayComponentRuleDto }>;
}

export interface PreviewCtcDto {
  ctcAnnualPaise: number;
  structure?: CtcStructureDto;
  /** Component code → annual paise, for lines HR is overriding. */
  overrides?: Record<string, number>;
}
export interface CtcPreviewDto {
  ctcAnnualPaise: number;
  lines: CtcLineDto[];
  /** The earnings, which add up to the CTC: what the employee is paid before any deduction. */
  grossAnnualPaise: number;
  grossMonthlyPaise: number;
  /** EPF, ESI and professional tax, a month at a time (each line rounded), and what is left of the monthly pay after them. */
  deductionsMonthlyPaise: number;
  takeHomeMonthlyPaise: number;
}

/** One saved revision of an employee's CTC. Never edited; a change is a new revision. */
export interface CtcAssignmentDto {
  id: string;
  userId: string;
  ctcAnnualPaise: number;
  /** `YYYY-MM`, the first payroll month it applies to. */
  effectiveFrom: string;
  overrides: Record<string, number>;
  /** Empty for revisions saved before 2026-10-09: they read as the org formula. */
  structure: CtcStructureDto;
  lines: CtcLineDto[];
  reason: string | null;
  createdBy: string;
  createdAt: string;
}
/** `POST /identity/users/:id/ctc`: the saved revision, and a warning (never a block) when it is far above the previous one. */
export interface AssignCtcResultDto extends CtcAssignmentDto {
  warning: string | null;
}
export interface AssignCtcDto {
  ctcAnnualPaise: number;
  structure?: CtcStructureDto;
  effectiveFrom: string;
  overrides?: Record<string, number>;
  reason?: string | null;
}

/** `POST /identity/ctc/reapply` — fresh revisions from the current formula, one outcome per employee. */
export interface ReapplyCtcDto {
  effectiveFrom: string;
  reason?: string | null;
  userIds?: string[];
}
export type ReapplyOutcomeDto =
  | { userId: string; outcome: 'revised'; revisionId: string }
  | { userId: string; outcome: 'skipped'; message: string };

// ── Promotion (decision-log 2026-10-06) ─────────────────────────────────────────────────────

export const PROMOTION_STATUSES = ['SCHEDULED', 'APPLIED', 'CANCELLED'] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

/** A direct report and who they report to from the effective month. The promoted person's own id means "stays with them". */
export interface PromotionTeamMoveDto {
  userId: string;
  toManagerId: string;
}

/**
 * Body of `POST /identity/users/:id/promotions/preview` and `.../promotions`. A promotion takes effect on the 1st of
 * `effectiveFrom` (the next month at the earliest). An omitted or null `to*` field is left as it is; every current direct report
 * must appear in `teamMoves`, or the promotion cannot be scheduled.
 */
export interface PromotionRequestDto {
  effectiveFrom: string;
  toDesignationId?: string | null;
  toPayBandId?: string | null;
  /** The promoted person's own new manager. */
  toManagerId?: string | null;
  /** A new CTC from the same month; it need not sit in any range. */
  ctc?: { ctcAnnualPaise: number; overrides?: Record<string, number> } | null;
  teamMoves: PromotionTeamMoveDto[];
  reason?: string | null;
}

export interface PromotionPersonDto {
  id: string;
  name: string;
  employeeCode: string;
  designation: DesignationName | null;
}

/** Designation, grade and manager at one moment. */
export interface PromotionPositionDto {
  designation: DesignationName | null;
  payBand: { id: string; name: string } | null;
  manager: PromotionPersonDto | null;
}

export interface PromotionTeamRowDto {
  person: PromotionPersonDto;
  toManager: PromotionPersonDto | null;
  /** Stays with the promoted person. */
  stays: boolean;
}

export interface PromotionProblemDto {
  field: string;
  message: string;
}

/** `POST .../promotions/preview`: what would change, without saving. Scheduling is allowed only when `problems` is empty. */
export interface PromotionPreviewDto {
  employee: PromotionPersonDto;
  effectiveFrom: string;
  /** The earliest month a promotion can start from now. */
  earliestMonth: string;
  from: PromotionPositionDto;
  /** What it becomes: a field the request leaves alone shows its current value. */
  to: PromotionPositionDto;
  team: PromotionTeamRowDto[];
  ctc: { previousAnnualPaise: number | null; newAnnualPaise: number; lines: CtcLineDto[] } | null;
  warnings: string[];
  problems: PromotionProblemDto[];
  canSchedule: boolean;
}

/** Something HR should look at: a person not placed, or a step that did not go as planned. Derived from the current state, so it clears by itself once fixed. */
export interface PromotionAttentionDto {
  kind: 'NOT_IN_PLAN' | 'STILL_WITH_PROMOTED' | 'NOTE';
  message: string;
  person: PromotionPersonDto | null;
}

/** `POST /identity/promotions/apply-due`: what the run did. */
export interface ApplyDuePromotionsResultDto {
  applied: number;
  failed: number;
}

/** One promotion, as kept: `GET .../promotions` and `GET /identity/promotions`, newest first. */
export interface PromotionDto {
  id: string;
  userId: string;
  employee: PromotionPersonDto | null;
  /** Why a scheduled one could not be applied yet, or what an applied one left undone. */
  note: string | null;
  attention: PromotionAttentionDto[];
  effectiveFrom: string;
  status: PromotionStatus;
  from: PromotionPositionDto;
  to: PromotionPositionDto;
  ctcAnnualPaise: number | null;
  team: PromotionTeamRowDto[];
  reason: string | null;
  createdBy: string;
  createdAt: string;
  appliedAt: string | null;
  cancelledAt: string | null;
}

/** `PUT` / `DELETE /identity/users/:id/photo` and `/identity/employee-drafts/:id/photo`. */
export interface PhotoDto {
  photoUrl: string | null;
}

/** One person in `GET /identity/users/:id/reporting`. `depth` is 1 for a direct report. */
export interface ReportingMemberDto {
  id: string;
  employeeCode: string;
  name: string;
  designationId: string | null;
  managerId: string | null;
  status: string;
  photoUrl?: string | null;
  depth?: number;
}

/** `GET /identity/users/:id/reporting`: managers above (nearest first) and everyone below at any depth. */
export interface ReportingLineDto {
  upline: ReportingMemberDto[];
  downline: Array<ReportingMemberDto & { depth: number }>;
}

/** One person in `GET /identity/org/children`: a level of the organisation tree. */
export interface OrgNodeDto extends ReportingMemberDto {
  hqId: string | null;
  /** How many people report directly to them. */
  directCount: number;
}

/** `POST /identity/users/manager-changes`: move several employees under one manager. */
export interface ReassignManagerDto {
  userIds: string[];
  managerId: string;
}

export interface ReassignManagerResultDto {
  moved: Array<{ userId: string; name: string; fromManagerId: string | null }>;
  /** Already under that manager. */
  unchanged: Array<{ userId: string; name: string }>;
}

/** One person the move was refused for, in the `400`'s `data.problems`. */
export interface ReassignProblemDto {
  userId: string;
  name: string;
  message: string;
}

// ── Deactivating an employee (2026-10-22) ──

type DeactivationPerson = { id: string; name: string; employeeCode: string };

/** `GET /identity/users/:id/deactivation?lastWorkingDay=` (Admin): what deactivating would do. */
export interface DeactivationImpactDto {
  user: DeactivationPerson & { role: string; status: string; lastWorkingDay: string | null };
  /** Today in business time: the latest (and default) last working day. */
  today: string;
  /** People who report to them directly: they need a new manager first. */
  directReports: DeactivationPerson[];
  /** Their own manager: the suggested new manager for the team. */
  suggestedManager: DeactivationPerson | null;
  work: {
    routes: number;
    coverage: number;
    doctors: number;
    distributors: number;
    /** Their plans and leave requests after the last working day still waiting for a decision: closed. */
    plansAfter: number;
    leavesAfter: number;
    /** Their targets running past the leaving month: cut at that month. */
    targetsAfter: number;
    /** Requests from their team waiting on them: they follow the team to the new manager. */
    waitingOnThem: number;
  };
}

/** `POST /identity/users/:id/deactivate` (Admin). */
export interface DeactivateUserDto {
  /** `YYYY-MM-DD`, today or earlier, not before joining. */
  lastWorkingDay: string;
  /** Required when they manage anyone: who the team reports to now. */
  newManagerId?: string | null;
  /** Who takes over their doctors (those on routes this person has); the rest are left unassigned. */
  doctorHandoverTo?: string | null;
}

export interface DeactivationResultDto {
  /** The account was already inactive: only the hand-over ran again. */
  alreadyInactive: boolean;
  teamMoved: number;
  steps: Array<{ step: 'TERRITORY' | 'DOCTORS' | 'DISTRIBUTORS' | 'PLANS' | 'LEAVE' | 'TARGETS'; ok: boolean; detail: string }>;
}

/** `POST /identity/users/:id/reactivate` (Admin): a rehire, usable again from `rejoinedOn` (after the last working day, today or earlier). */
export interface ReactivateUserDto {
  rejoinedOn: string;
}

