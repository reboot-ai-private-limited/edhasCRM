/** Planning's narrow view of Field Master Data; `fieldMasterData.contract` satisfies it structurally. */
export interface DoctorDirectoryPort {
  /** The active Doctors an MR can currently see and call — what a Daily Plan may list. */
  listAssignedDoctors(userId: string): Promise<Array<{ id: string; routeId: string; placeId?: string | undefined; name?: string }>>;
  /** Names for a batch of Doctors in one query (a reviewer reads who a plan names); an id that is not there is left out. */
  getDoctorNames(doctorIds: string[]): Promise<Array<{ id: string; name: string }>>;
  /**
   * Active Doctors by id with who holds them (2026-12-01), for a manager's planned doctors on the phone; unknown, pending and inactive ids
   * are left out. Optional so test fakes need not add it: without it the pull sends no `planDoctors`.
   */
  getDoctorCards?(doctorIds: string[]): Promise<
    Array<{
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
      location: { latitude: number; longitude: number } | null;
      assignedTo: { userId: string; name: string; employeeCode: string } | null;
    }>
  >;
}
