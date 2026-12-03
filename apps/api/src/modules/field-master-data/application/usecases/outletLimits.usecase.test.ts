import { beforeEach, describe, expect, it } from 'vitest';
import { makeChemistApprovalHandler, NEW_CHEMIST_KIND } from '../chemistApproval.js';
import { DoctorViews } from '../doctorViews.js';
import { OutletHolders, OutletLimits } from '../outletHolders.js';
import { SpecialtyCatalog } from '../specialtyCatalog.js';
import { AddedChemists } from './addedChemists.js';
import { AssignDoctorUseCase } from './assignDoctor.usecase.js';
import { BulkAssignDoctorsUseCase } from './bulkAssign.usecase.js';
import { AssignChemistUseCase } from './chemistAssignments.usecase.js';
import { CreateDoctorUseCase } from './createDoctor.usecase.js';
import {
  FakeApprovals,
  FakeAssignments,
  FakeChemistAssignments,
  FakeChemists,
  FakeConfig,
  FakeDoctors,
  FakeSpecialties,
  FakeTerritory,
  FakeTransactions,
  FakeUsers,
  retirementKit,
} from './fmdTestKit.js';
import { UnassignDoctorUseCase } from './unassignDoctor.usecase.js';

const doctorInput = { routeId: 'route-1', name: 'Dr Rao', address: '5 Clinic Rd', email: null, specialty: 'Cardiology', qualification: 'MD', location: { latitude: 26.7, longitude: 88.4 } };
const gps = { latitude: 26.71, longitude: 88.41 };

describe('the most doctors and chemists one employee may hold (2026-11-29)', () => {
  let assignments: FakeAssignments;
  let doctors: FakeDoctors;
  let chemists: FakeChemists;
  let chemistAssignments: FakeChemistAssignments;
  let territory: FakeTerritory;
  let users: FakeUsers;
  let config: FakeConfig;
  let limits: OutletLimits;
  let assignDoctor: AssignDoctorUseCase;

  const createDoctor = (name: string) =>
    new CreateDoctorUseCase(doctors, territory, new DoctorViews(assignments, users), new SpecialtyCatalog(new FakeSpecialties(['Cardiology']))).execute({ ...doctorInput, name }, 'admin');

  beforeEach(() => {
    assignments = new FakeAssignments();
    doctors = new FakeDoctors(assignments);
    chemists = new FakeChemists();
    chemistAssignments = new FakeChemistAssignments();
    territory = new FakeTerritory();
    users = new FakeUsers();
    config = new FakeConfig();
    territory.userRoutes.set('mr1', ['route-1']);
    territory.userRoutes.set('mr2', ['route-1']);
    config.values.set('MAX_DOCTORS_PER_EMPLOYEE', '2');
    config.values.set('MAX_CHEMISTS_PER_EMPLOYEE', '1');
    limits = new OutletLimits(config, {
      heldDoctors: async (u) => (await assignments.listActiveForUser(u)).map((a) => a.doctorId),
      pendingDoctors: async (u) => (await doctors.listPendingAdded(u)).map((d) => d.id),
      heldChemists: async (u) => (await chemistAssignments.listActiveForUsers([u])).map((a) => a.chemistId),
      pendingChemists: async (u) => (await chemists.listPendingAdded(u)).map((c) => c.id),
    });
    assignDoctor = new AssignDoctorUseCase(doctors, assignments, users, territory, new FakeTransactions(), retirementKit(doctors, assignments, users).retirement, new OutletHolders(users, config), limits);
  });

  it('Admin cannot give a doctor beyond the limit; re-giving one they hold is fine; 0 means no limit', async () => {
    const [a, b, c] = [await createDoctor('A'), await createDoctor('B'), await createDoctor('C')];
    await assignDoctor.execute(a.id, 'mr1', 'admin');
    await assignDoctor.execute(b.id, 'mr1', 'admin');
    await expect(assignDoctor.execute(b.id, 'mr1', 'admin')).resolves.toMatchObject({ doctorId: b.id });
    await expect(assignDoctor.execute(c.id, 'mr1', 'admin')).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('Asha MR already has 2 doctors; the most one employee may hold is 2') });
    config.values.set('MAX_DOCTORS_PER_EMPLOYEE', '0');
    await expect(assignDoctor.execute(c.id, 'mr1', 'admin')).resolves.toMatchObject({ userId: 'mr1' });
  });

  it('someone already over the limit keeps every doctor but gets no more; moving one away makes room', async () => {
    const ds = [await createDoctor('A'), await createDoctor('B'), await createDoctor('C'), await createDoctor('D')];
    config.values.set('MAX_DOCTORS_PER_EMPLOYEE', '0');
    for (const d of ds.slice(0, 3)) await assignDoctor.execute(d.id, 'mr1', 'admin');
    config.values.set('MAX_DOCTORS_PER_EMPLOYEE', '2');
    expect(await limits.usage('mr1', 'doctors')).toEqual({ count: 3, limit: 2 });
    await expect(assignDoctor.execute(ds[3]!.id, 'mr1', 'admin')).rejects.toMatchObject({ statusCode: 409 });
    await assignDoctor.execute(ds[0]!.id, 'mr2', 'admin');
    await assignDoctor.execute(ds[1]!.id, 'mr2', 'admin');
    await expect(assignDoctor.execute(ds[3]!.id, 'mr1', 'admin')).resolves.toMatchObject({ userId: 'mr1' });
  });

  it('bulk assign takes the unticked ones off first, then fills up to the limit and says why the rest were skipped', async () => {
    const ds = [await createDoctor('A'), await createDoctor('B'), await createDoctor('C'), await createDoctor('D')];
    await assignDoctor.execute(ds[0]!.id, 'mr1', 'admin');
    await assignDoctor.execute(ds[1]!.id, 'mr1', 'admin');
    const bulk = new BulkAssignDoctorsUseCase(doctors, assignments, users, assignDoctor, new UnassignDoctorUseCase(assignments, retirementKit(doctors, assignments, users).retirement));
    const results = await bulk.execute('mr1', [ds[2]!.id, ds[3]!.id], 'admin', [ds[0]!.id]);
    expect(results.map((r) => [r.name, r.outcome])).toEqual([['A', 'REMOVED'], ['C', 'ASSIGNED'], ['D', 'SKIPPED']]);
    expect(results[2]?.reason).toContain('already has 2 doctors');
  });

  it('their own adds waiting for approval count; the phone gets the limit message; approval at the limit leaves it for Admin', async () => {
    const approvals = new FakeApprovals();
    const added = new AddedChemists(chemists, territory, approvals, new FakeTransactions(), users, config, limits);
    approvals.registerKind({
      kind: NEW_CHEMIST_KIND,
      finalApproverRoles: ['ADMIN'],
      onStatusChange: makeChemistApprovalHandler(chemists, chemistAssignments, { users, config, holders: new OutletHolders(users, config), limits }),
    });
    const input = { routeId: 'route-1', name: 'Sai Pharmacy', address: '4 Market Rd', location: gps };
    const { chemist } = await added.add('mr1', { ...input, clientRequestId: 'client-req-0001' });
    // One waiting = at the limit of 1: a second add is refused with words for the MR.
    await expect(added.add('mr1', { ...input, name: 'Two', clientRequestId: 'client-req-0002' })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('You already have 1 chemists, the most allowed is 1'),
      publicDetails: { field: 'limit', reason: 'CHEMIST_LIMIT' },
    });
    // Approving the one waiting does not count it twice: it goes to them.
    await approvals.decide(NEW_CHEMIST_KIND, chemist.id, 'APPROVED');
    expect(await chemistAssignments.isAssigned('mr1', chemist.id)).toBe(true);

    // Now at the limit with one held: Admin can't give another, and an approved add made earlier is left unassigned.
    const assignChemist = new AssignChemistUseCase(chemists, chemistAssignments, users, new OutletHolders(users, config), limits);
    const other = await chemists.create({ name: 'Other', address: 'x', location: gps, phone: null, placeId: 'p-route-1', routeId: 'route-1', capturedLocation: null, status: 'active', addedBy: null, clientRequestId: null, approvedAt: null });
    await expect(assignChemist.execute(other.id, 'mr1', 'admin')).rejects.toMatchObject({ statusCode: 409 });
    await expect(assignChemist.execute(chemist.id, 'mr1', 'admin')).resolves.toBeTruthy();
  });
});
