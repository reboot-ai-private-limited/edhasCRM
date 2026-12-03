import type { TransactionRunnerPort } from '@/shared/db/transaction.port.js';
import { AppError } from '@/shared/errors/AppError.js';
import { DuplicateRecordError } from '../../domain/duplicateRecord.error.js';
import type { DoctorRepositoryPort } from '../../domain/doctor.repository.port.js';
import type { DoctorAssignment } from '../../domain/doctorAssignment.entity.js';
import type { DoctorAssignmentRepositoryPort } from '../../domain/doctorAssignment.repository.port.js';
import type { TerritoryPort } from '../../domain/territory.port.js';
import type { UserDirectoryPort } from '../../domain/userDirectory.port.js';
import type { DoctorRetirement } from '../doctorRetirement.js';
import type { OutletHolders, OutletLimits } from '../outletHolders.js';

/**
 * Admin makes an MR responsible for a Doctor, replacing whoever was. The MR must be an active FIELD
 * employee who has the Doctor's Route (sign-off C3) — visibility follows the Route, so an
 * assignment without it would be invisible. Assigning the current MR again is a no-op. The MR replaced loses the doctor from
 * their editable plans.
 */
export class AssignDoctorUseCase {
  constructor(
    private readonly doctors: DoctorRepositoryPort,
    private readonly assignments: DoctorAssignmentRepositoryPort,
    private readonly users: UserDirectoryPort,
    private readonly territory: TerritoryPort,
    private readonly transactions: TransactionRunnerPort,
    private readonly retirement: DoctorRetirement,
    /** Leave out only where managers may hold doctors anyway (tests of other rules). */
    private readonly holders?: OutletHolders,
    /** The per-employee doctor limit (2026-11-29); left out in tests of other rules. */
    private readonly limits?: OutletLimits,
  ) {}

  async execute(doctorId: string, userId: string, adminId: string): Promise<DoctorAssignment> {
    const doctor = await this.doctors.findById(doctorId);
    if (!doctor) throw AppError.notFound('No such doctor.');
    if (doctor.status !== 'active') throw AppError.conflict('This doctor is not active.');

    const user = await this.users.findUserSummary(userId);
    if (!user) throw AppError.badRequest('No such employee.', { field: 'userId' });
    if (user.role !== 'FIELD') throw AppError.badRequest('Only field employees can be assigned doctors.', { field: 'userId' });
    if (user.status === 'inactive') throw AppError.conflict('That employee is inactive.', { field: 'userId' });
    const managerProblem = await this.holders?.managerProblem(userId, 'doctors');
    if (managerProblem) throw AppError.conflict(managerProblem, { field: 'userId' });

    // A doctor goes to someone based in the HQ of its place (decision-log 2026-11-26).
    if (!(await this.territory.listPlacesForUser(userId)).some((p) => p.id === doctor.placeId)) {
      throw AppError.conflict('That employee is not based in the HQ of this doctor’s place.', { field: 'userId' });
    }

    const current = await this.assignments.findActiveForDoctor(doctorId);
    if (current?.userId === userId) return current;
    const overLimit = await this.limits?.problem(userId, 'doctors', { name: user.name });
    if (overLimit) throw AppError.conflict(overLimit, { field: 'userId', reason: 'DOCTOR_LIMIT' });

    try {
      const assignment = await this.transactions.run(async (ctx) => {
        await this.assignments.endActive(doctorId, adminId, ctx);
        return this.assignments.create({ doctorId, userId, assignedBy: adminId }, ctx);
      });
      if (current) await this.retirement.release(doctorId, current.userId);
      return assignment;
    } catch (err) {
      if (err instanceof DuplicateRecordError) {
        throw AppError.conflict('This doctor’s assignment was changed at the same time. Reload and try again.');
      }
      throw err;
    }
  }
}
