import type { RoleName } from '@edhas/contracts';

export interface DirectoryUser {
  id: string;
  name: string;
  employeeCode: string;
  role: RoleName;
  status: 'active' | 'pending' | 'inactive';
  /** From the employee profile; absent for non-field users. */
  designationId?: string | null;
}

/** Field Activity's narrow view of Identity; `identity.contract` satisfies it structurally. */
export interface UserDirectoryPort {
  findUserSummary(userId: string): Promise<DirectoryUser | null>;
  /** Batched; unknown ids are skipped. */
  getUserSummaries(userIds: string[]): Promise<DirectoryUser[]>;
  /** Nearest Higher Manager first, then everyone above; `[]` at the top. */
  getManagerChain(userId: string): Promise<DirectoryUser[]>;
  /** Everyone below this manager, at any depth. */
  getDownline(managerId: string): Promise<DirectoryUser[]>;
  /** Designation levels (1 = MR; higher = a manager). Unknown ids are skipped. */
  getDesignationLevels(userIds: string[]): Promise<Array<{ userId: string; level: number }>>;
  /** Whether a compliance block (HLD 10) stops this user submitting anything new. */
  isBlocked(userId: string): Promise<boolean>;
  /** Every active FIELD employee's id — who the missed-DCR job checks. */
  listActiveFieldUserIds(): Promise<string[]>;
  /** When an Admin last cleared a compliance block on this user; `null` if never. */
  getLastBlockClearedAt(userId: string): Promise<Date | null>;
  /** Blocks an active field employee; `false` if they were already blocked (idempotent). */
  blockUser(userId: string, reason: string): Promise<boolean>;
  /** The joining date (`null` if unknown) — days before it are nobody's to report. */
  getEmploymentDetails(userId: string): Promise<{ dateOfJoining: Date | null } | null>;
  /** The user's Pay Band rates, whole paise — TA per km and DA per Route type. */
  getPayBandRates(userId: string): Promise<{ taPerKmRatePaise: number; hqDaPaise: number; exStationDaPaise: number; outStationDaPaise: number }>;
}
