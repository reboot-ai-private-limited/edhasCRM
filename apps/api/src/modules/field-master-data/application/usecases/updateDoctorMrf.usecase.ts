import { AppError } from '@/shared/errors/AppError.js';
import type { DoctorRepositoryPort } from '../../domain/doctor.repository.port.js';
import type { Actor } from '../actor.js';
import type { DoctorVisibility } from '../doctorVisibility.js';

/**
 * The MR holding a doctor (or Admin) keeps its MRF in lakhs (2026-12-08). Information only, so it needs no approval and stays editable
 * whatever the state of any month. A doctor the caller does not hold is a 404.
 */
export class UpdateDoctorMrfUseCase {
  constructor(
    private readonly doctors: DoctorRepositoryPort,
    private readonly visibility: DoctorVisibility,
  ) {}

  async execute(actor: Actor, id: string, mrfLakhs: number | null): Promise<{ id: string; mrfLakhs: number | null }> {
    const doctor = await this.doctors.findById(id);
    if (!doctor || (actor.role !== 'ADMIN' && !(await this.visibility.isVisibleToAssignee(actor.id, doctor)))) throw AppError.notFound('No such doctor.');
    if (!(await this.doctors.update(id, { mrfLakhs }))) throw AppError.notFound('No such doctor.');
    return { id, mrfLakhs };
  }
}
