import type { PlanDoctorCard } from '@edhas/contracts';
import type { DoctorDirectoryPort } from '../domain/doctorDirectory.port.js';

/**
 * A manager's planned doctors with what Dr Call shows and checks (2026-12-01), for the phone's pull: only those held by someone below the
 * manager now, so a doctor moved off the team drops out. Their own doctors are already in Field Master Data, and an MR's are all their own,
 * so an MR gets `null` (the pull leaves the field out), as does a directory without the lookup (test fakes, older wiring).
 */
export function makePlanDoctorCards(deps: {
  directory: () => DoctorDirectoryPort;
  isManager: (userId: string) => Promise<boolean>;
  /** Everyone below this manager, at any depth. */
  below: (userId: string) => Promise<string[]>;
}): (userId: string, doctorIds: string[]) => Promise<PlanDoctorCard[] | null> {
  return async (userId, doctorIds) => {
    const directory = deps.directory();
    if (!directory.getDoctorCards || !(await deps.isManager(userId))) return null;
    if (doctorIds.length === 0) return [];
    const [below, cards] = await Promise.all([deps.below(userId).then((ids) => new Set(ids)), directory.getDoctorCards(doctorIds)]);
    return cards.flatMap((d) =>
      d.assignedTo && below.has(d.assignedTo.userId)
        ? [
            {
              id: d.id,
              routeId: d.routeId,
              placeId: d.placeId,
              name: d.name,
              address: d.address,
              clinicName: d.clinicName,
              phone: d.phone,
              photoUrl: d.photoUrl,
              specialty: d.specialty,
              visitFrequency: d.visitFrequency,
              location: d.location,
              assignedTo: { userId: d.assignedTo.userId, name: d.assignedTo.name, employeeCode: d.assignedTo.employeeCode },
            },
          ]
        : [],
    );
  };
}
