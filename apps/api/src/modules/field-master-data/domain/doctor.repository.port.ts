import type { PaginatedResult } from '@/shared/http/pagination.js';
import type { TransactionContext } from '@/shared/db/transaction.port.js';
import type { Doctor, DoctorStatus } from './doctor.entity.js';
import type { PageQuery } from './masterStatus.js';

export interface DoctorFilter extends PageQuery {
  search?: string | undefined;
  /** With `search`: also Doctors with these ids, which are the ones assigned to an employee whose name matched (2026-11-02). */
  alsoDoctorIds?: string[] | undefined;
  /** Only these Doctors (the ones assigned to the employee being filtered on). An empty list matches nothing. */
  onlyDoctorIds?: string[] | undefined;
  /** Only Doctors with no MR assigned now. */
  unassigned?: boolean | undefined;
  /** With `search`, for an assigned-Doctors read: also every Doctor assigned to these employees. */
  alsoUserIds?: string[] | undefined;
  routeId?: string | undefined;
  /** Only Doctors on any of these Routes; an empty list matches nothing. */
  routeIds?: string[] | undefined;
  placeId?: string | undefined;
  /** Only Doctors on any of these places (the places of an employee's HQ, or of an HQ / Zone filter); an empty list matches nothing. */
  placeIds?: string[] | undefined;
  /** Not these Doctors (the ones an employee already holds, for the assign picker). */
  excludeDoctorIds?: string[] | undefined;
  status?: DoctorStatus | undefined;
}

/**
 * Whose Doctors to read. `placeIds` is the places of the HQ that user is based in when visibility follows it
 * (`DOCTOR_VISIBILITY_FOLLOWS_ROUTE`, decision-log 2026-11-26); `null` means every assigned Doctor counts.
 */
export interface AssignedScope {
  userId: string;
  placeIds: string[] | null;
}

export type AssignedDoctor = Doctor & { assignedUserId: string };

export interface DoctorRepositoryPort {
  list(filter: DoctorFilter): Promise<PaginatedResult<Doctor>>;
  /** `ctx`: read inside the caller's transaction, so a record it wrote there is seen (an approval follow-up run at submit). */
  findById(id: string, ctx?: TransactionContext): Promise<Doctor | null>;
  /** Several at once; an id that is not there is left out. */
  findByIds(ids: string[]): Promise<Doctor[]>;
  create(input: Omit<Doctor, 'id'>): Promise<Doctor>;
  /** An MR-added Doctor. Throws `DuplicateRecordError` if this MR already created one with the same `clientRequestId`. */
  createProposed(input: Omit<Doctor, 'id'>, ctx: TransactionContext): Promise<Doctor>;
  findByClientRequest(addedBy: string, clientRequestId: string): Promise<Doctor | null>;
  /** A pending or active Doctor with this phone number (any spelling of it), leaving out `excludeId`; `null` when the number is free. */
  findByPhone(phone: string, excludeId?: string): Promise<Doctor | null>;
  /** Deletes a doctor that was never approved (not `active`), in the caller's transaction. False if there was none to delete. */
  deleteProposed(id: string, ctx: TransactionContext): Promise<boolean>;
  update(id: string, change: Partial<Omit<Doctor, 'id'>>, ctx?: TransactionContext): Promise<Doctor | null>;
  /** Renames a speciality on every Doctor that carries it (the name compared ignoring case); returns how many. */
  renameSpecialty(from: string, to: string): Promise<number>;
  /** The Doctors this user added that are still waiting for approval. */
  listPendingAdded(addedBy: string): Promise<Doctor[]>;
  /** Doctors this user added, in any status, newest first. */
  listAdded(addedBy: string, page: PageQuery): Promise<PaginatedResult<Doctor>>;
  /**
   * The active Doctors with an active assignment to one of these users (and, per scope, on a Route
   * that user has). `page: null` returns them all.
   */
  listAssigned(
    scopes: AssignedScope[],
    filter: Omit<DoctorFilter, 'status' | keyof PageQuery>,
    page: PageQuery | null,
  ): Promise<{ items: AssignedDoctor[]; total: number }>;
}

export type { TransactionContext };
