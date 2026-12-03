import { BulkAssignDoctorsUseCase } from './bulkAssign.usecase.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors/AppError.js';
import { DoctorViews } from '../doctorViews.js';
import { DoctorVisibility } from '../doctorVisibility.js';
import { AssignDoctorUseCase } from './assignDoctor.usecase.js';
import { CreateDoctorUseCase } from './createDoctor.usecase.js';
import { FakeAssignments, FakeConfig, FakeDoctors, FakeTerritory, FakeTransactions, FakeUsers, FakeSpecialties, retirementKit } from './fmdTestKit.js';
import { GetDoctorUseCase } from './getDoctor.usecase.js';
import { ListAssignedDoctorsUseCase } from './listAssignedDoctors.usecase.js';
import { ListDoctorAssignmentsUseCase } from './listDoctorAssignments.usecase.js';
import { ListDoctorsUseCase } from './listDoctors.usecase.js';
import { UnassignDoctorUseCase } from './unassignDoctor.usecase.js';
import { UpdateDoctorUseCase } from './updateDoctor.usecase.js';
import { SpecialtyCatalog } from '../specialtyCatalog.js';

async function expectStatus(promise: Promise<unknown>, statusCode: number) {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).statusCode).toBe(statusCode);
}

const page = { page: 1, pageSize: 20 };
const admin = { id: 'admin', role: 'ADMIN' as const };
const field = (id: string) => ({ id, role: 'FIELD' as const });
const doctorInput = {
  routeId: 'route-1',
  name: 'Dr Rao',
  address: '5 Clinic Rd',
  email: null,
  specialty: 'Cardiology',
  qualification: 'MD',
  location: { latitude: 26.7, longitude: 88.4 },
};

describe('Doctors', () => {
  let assignments: FakeAssignments;
  let doctors: FakeDoctors;
  let territory: FakeTerritory;
  let users: FakeUsers;
  let config: FakeConfig;
  let views: DoctorViews;
  let visibility: DoctorVisibility;

  const create = (over: Partial<typeof doctorInput> = {}) => new CreateDoctorUseCase(doctors, territory, views, new SpecialtyCatalog(new FakeSpecialties(['ENT', 'Cardiology']))).execute({ ...doctorInput, ...over }, 'admin');
  const assign = (doctorId: string, userId: string) => new AssignDoctorUseCase(doctors, assignments, users, territory, new FakeTransactions(), retirementKit(doctors, assignments, users).retirement).execute(doctorId, userId, 'admin');
  const get = (actor: { id: string; role: 'ADMIN' | 'FIELD' }, id: string) => new GetDoctorUseCase(doctors, visibility, views).execute(actor, id);
  const listed = { run: () => new ListAssignedDoctorsUseCase(doctors, visibility, users, views) };

  beforeEach(() => {
    assignments = new FakeAssignments();
    doctors = new FakeDoctors(assignments);
    territory = new FakeTerritory();
    users = new FakeUsers();
    config = new FakeConfig();
    views = new DoctorViews(assignments, users);
    visibility = new DoctorVisibility(assignments, territory, users, config);
    territory.userRoutes.set('mr1', ['route-1']);
    territory.userRoutes.set('mr2', ['route-2']);
  });

  describe('Admin master data', () => {
    it('creates an active Doctor with an approval date, on an active route only', async () => {
      const d = await create();
      expect(d).toMatchObject({ status: 'active', addedBy: 'admin', assignedTo: null });
      expect(d.approvedAt).toBeInstanceOf(Date);
      await expectStatus(create({ routeId: 'route-x' }), 404);
      await expectStatus(create({ routeId: 'route-off' }), 409);
    });

    it('edits, corrects the location, and moves only to an active route', async () => {
      const d = await create();
      const update = new UpdateDoctorUseCase(doctors, assignments, territory, views, new SpecialtyCatalog(new FakeSpecialties(['ENT', 'Cardiology'])), new FakeTransactions(), retirementKit(doctors, assignments, users).retirement);
      expect((await update.execute(d.id, { location: { latitude: 1, longitude: 2 } })).location).toEqual({ latitude: 1, longitude: 2 });
      expect((await update.execute(d.id, { location: null })).location).toBeNull();
      expect((await update.execute(d.id, { routeId: 'route-2' })).routeId).toBe('route-2');
      await expectStatus(update.execute(d.id, { routeId: 'route-off' }), 409);
      await expectStatus(update.execute('nope', { name: 'x' }), 404);
    });

    it('lists with the assigned MR attached, filtered by route and name', async () => {
      const a = await create();
      await create({ routeId: 'route-2', name: 'Dr Sen' });
      await assign(a.id, 'mr1');
      const list = new ListDoctorsUseCase(doctors, views, users, assignments);
      const all = await list.execute(page);
      expect(all.items.find((d) => d.id === a.id)?.assignedTo).toEqual({ userId: 'mr1', name: 'Asha MR', employeeCode: 'E1' });
      expect((await list.execute({ ...page, routeId: 'route-2' })).items.map((d) => d.name)).toEqual(['Dr Sen']);
      expect((await list.execute({ ...page, search: 'rao' })).total).toBe(1);
    });

    it('filters by the employee assigned, or by nobody assigned (2026-11-02)', async () => {
      const a = await create({ name: 'Dr Rao' });
      const b = await create({ name: 'Dr Sen', routeId: 'route-2' });
      const c = await create({ name: 'Dr Das' });
      await assign(a.id, 'mr1');
      await assign(b.id, 'mr2');
      const list = new ListDoctorsUseCase(doctors, views, users, assignments);
      expect((await list.execute({ ...page, assignedUserId: 'mr1' })).items.map((d) => d.name)).toEqual(['Dr Rao']);
      expect((await list.execute({ ...page, assignedUserId: 'mr2' })).items.map((d) => d.name)).toEqual(['Dr Sen']);
      expect(await list.execute({ ...page, assignedUserId: 'asm', directOnly: true })).toMatchObject({ items: [], total: 0 }); // held by nobody personally
      expect((await list.execute({ ...page, assignedUserId: 'asm' })).items.map((d) => d.name).sort()).toEqual(['Dr Rao', 'Dr Sen']); // a manager holds what the team holds (2026-11-19)
      expect(await list.execute({ ...page, assignedUserId: 'stranger' })).toMatchObject({ items: [], total: 0 }); // someone with no team and nothing
      expect((await list.execute({ ...page, unassigned: true })).items.map((d) => d.id)).toEqual([c.id]);
      // It combines with the other filters.
      expect((await list.execute({ ...page, assignedUserId: 'mr1', search: 'sen' })).total).toBe(0);
      expect((await list.execute({ ...page, assignedUserId: 'mr1', routeId: 'route-1' })).total).toBe(1);
      await new UnassignDoctorUseCase(assignments, retirementKit(doctors, assignments, users).retirement).execute(a.id, 'mr1', 'admin');
      expect((await list.execute({ ...page, unassigned: true })).items.map((d) => d.name).sort()).toEqual(['Dr Das', 'Dr Rao']); // once unassigned, it shows here
      await expectStatus(list.execute({ ...page, assignedUserId: 'mr1', unassigned: true }), 400);
    });

    it('searching a manager finds what their team holds, and a manager row says who holds it (2026-11-19)', async () => {
      const a = await create({ name: 'Dr Rao' });
      await assign(a.id, 'mr1');
      const list = new ListDoctorsUseCase(doctors, views, users, assignments);
      const found = await list.execute({ ...page, search: 'Chitra' });
      expect(found.items.map((d) => d.name)).toEqual(['Dr Rao']);
      expect(found.items[0]?.assignedTo).toMatchObject({ userId: 'mr1', name: 'Asha MR' });
      expect((await list.execute({ ...page, search: 'Chitra', directOnly: true })).total).toBe(0);
    });

    it('the assign picker and bulk assign (2026-11-19)', async () => {
      const a = await create({ name: 'Dr Rao' }); // route-1
      const b = await create({ name: 'Dr Sen', routeId: 'route-2' });
      const c = await create({ name: 'Dr Das' }); // route-1, held by mr1 already
      await assign(c.id, 'mr1');
      territory.userRoutes.set('asm2', ['route-1']);
      users.rows.push({ id: 'asm2', name: 'Dev MR', employeeCode: 'E9', role: 'FIELD', status: 'active' });
      const list = new ListDoctorsUseCase(doctors, views, users, assignments, territory);
      // Only doctors on routes asm2 holds.
      expect((await list.execute({ ...page, eligibleFor: 'asm2' })).items.map((d) => d.name).sort()).toEqual(['Dr Das', 'Dr Rao']);
      expect((await list.execute({ ...page, eligibleFor: 'asm2', search: 'rao' })).items.map((d) => d.name)).toEqual(['Dr Rao']);
      expect((await list.execute({ ...page, eligibleFor: 'nobody-with-routes' })).total).toBe(0);
      // Bulk assign: free -> ASSIGNED, held by another -> MOVED with who, other route -> SKIPPED, again -> ALREADY.
      const assignUse = new AssignDoctorUseCase(doctors, assignments, users, territory, new FakeTransactions(), retirementKit(doctors, assignments, users).retirement);
      const unassignUse = new UnassignDoctorUseCase(assignments, retirementKit(doctors, assignments, users).retirement);
      const bulk = new BulkAssignDoctorsUseCase(doctors, assignments, users, assignUse, unassignUse);
      const first = await bulk.execute('asm2', [a.id, b.id, c.id, 'nope'], 'admin');
      expect(first.map((r) => [r.name, r.outcome])).toEqual([['Dr Rao', 'ASSIGNED'], ['Dr Sen', 'SKIPPED'], ['Dr Das', 'MOVED'], ['Unknown doctor', 'SKIPPED']]);
      expect(first[1]?.reason).toContain('HQ');
      expect(first[2]?.from).toBe('Asha MR');
      expect((await bulk.execute('asm2', [a.id], 'admin'))[0]?.outcome).toBe('ALREADY');
      // What asm2 holds stays in the picker, with its holder, so it can be unticked.
      const now = await list.execute({ ...page, eligibleFor: 'asm2' });
      expect(now.items.map((d) => [d.name, d.assignedTo?.userId]).sort()).toEqual([['Dr Das', 'asm2'], ['Dr Rao', 'asm2']]);
      // Unticking takes it off asm2 only; a doctor not held by asm2 is skipped.
      const out = await bulk.execute('asm2', [], 'admin', [a.id, b.id]);
      expect(out.map((r) => [r.name, r.outcome])).toEqual([['Dr Rao', 'REMOVED'], ['Dr Sen', 'SKIPPED']]);
      expect((await list.execute({ ...page, unassigned: true })).items.map((d) => d.name)).toContain('Dr Rao');
    });

    it('the search box also finds a Doctor by the name or code of the MR it is assigned to (2026-11-02)', async () => {
      const a = await create({ name: 'Dr Rao' });
      const b = await create({ name: 'Dr Sen', routeId: 'route-2' });
      await assign(a.id, 'mr1');
      await assign(b.id, 'mr2');
      const list = new ListDoctorsUseCase(doctors, views, users, assignments);
      expect((await list.execute({ ...page, search: 'asha' })).items.map((d) => d.name)).toEqual(['Dr Rao']); // mr1 is "Asha MR"
      expect((await list.execute({ ...page, search: 'e2' })).items.map((d) => d.name)).toEqual(['Dr Sen']); // by employee code
      expect((await list.execute({ ...page, search: 'sen' })).items.map((d) => d.name)).toEqual(['Dr Sen']); // still by the doctor's own name
      expect((await list.execute({ ...page, search: 'nobody' })).total).toBe(0);
    });
  });

  describe('Assignments', () => {
    it('assigns an active FIELD employee who has the Doctor’s route', async () => {
      const d = await create();
      expect(await assign(d.id, 'mr1')).toMatchObject({ doctorId: d.id, userId: 'mr1', status: 'active' });
    });

    it('refuses an MR without the route, a non-FIELD or inactive or unknown user, and an inactive Doctor', async () => {
      const d = await create();
      await expectStatus(assign(d.id, 'mr2'), 409); // has route-2 only
      await expectStatus(assign(d.id, 'admin'), 400);
      await expectStatus(assign(d.id, 'nobody'), 400);
      territory.userRoutes.set('gone', ['route-1']);
      await expectStatus(assign(d.id, 'gone'), 409);
      await new UpdateDoctorUseCase(doctors, assignments, territory, views, new SpecialtyCatalog(new FakeSpecialties(['ENT', 'Cardiology'])), new FakeTransactions(), retirementKit(doctors, assignments, users).retirement).execute(d.id, { status: 'inactive' }, 'admin');
      await expectStatus(assign(d.id, 'mr1'), 409);
      await expectStatus(assign('nope', 'mr1'), 404);
    });

    it('replaces the current MR and keeps history; assigning the same MR again changes nothing', async () => {
      const d = await create();
      territory.userRoutes.set('mr2', ['route-1', 'route-2']);
      const first = await assign(d.id, 'mr1');
      expect((await assign(d.id, 'mr1')).id).toBe(first.id);
      await assign(d.id, 'mr2');
      const history = await new ListDoctorAssignmentsUseCase(doctors, assignments).execute(d.id);
      expect(history.map((a) => [a.userId, a.status])).toEqual([
        ['mr2', 'active'],
        ['mr1', 'inactive'],
      ]);
      expect(assignments.rows.filter((a) => a.doctorId === d.id && a.status === 'active')).toHaveLength(1);
    });

    it('removes an assignment only for the MR who holds it', async () => {
      const d = await create();
      await assign(d.id, 'mr1');
      const unassign = new UnassignDoctorUseCase(assignments, retirementKit(doctors, assignments, users).retirement);
      await expectStatus(unassign.execute(d.id, 'mr2', 'admin'), 404);
      await unassign.execute(d.id, 'mr1', 'admin');
      expect(await assignments.findActiveForDoctor(d.id)).toBeNull();
    });
  });

  describe('Who sees a Doctor', () => {
    it('an MR sees their assigned Doctors; a manager sees the downline’s; a stranger sees none', async () => {
      const d = await create();
      const other = await create({ routeId: 'route-2', name: 'Dr Sen' });
      await assign(d.id, 'mr1');
      await assign(other.id, 'mr2');
      const list = listed.run();
      expect((await list.mine(field('mr1'), page)).items.map((x) => x.name)).toEqual(['Dr Rao']);
      expect((await list.team(field('asm'), page)).items.map((x) => x.name)).toEqual(['Dr Rao', 'Dr Sen']);
      expect((await list.team(field('asm'), { ...page, userId: 'mr2' })).items.map((x) => x.name)).toEqual(['Dr Sen']);
      // A manager's search finds a team member's doctors by that member's name (2026-11-02).
      expect((await list.team(field('asm'), { ...page, search: 'ben' })).items.map((x) => x.name)).toEqual(['Dr Sen']); // mr2 is "Ben MR"
      expect((await list.team(field('asm'), { ...page, search: 'chitra' })).total).toBe(0); // the manager is not an assignee
      expect((await list.mine(field('stranger'), page)).total).toBe(0);
      expect((await list.team(field('stranger'), page)).total).toBe(0);
      await expectStatus(list.team(field('stranger'), { ...page, userId: 'mr1' }), 403);
    });

    it('detail: Admin, the MR and their manager see it; anyone else gets a 404', async () => {
      const d = await create();
      await assign(d.id, 'mr1');
      for (const actor of [admin, field('mr1'), field('asm')]) expect((await get(actor, d.id)).id).toBe(d.id);
      await expectStatus(get(field('mr2'), d.id), 404);
      await expectStatus(get(field('stranger'), d.id), 404);
      await expectStatus(get(field('mr1'), 'nope'), 404);
    });

    it('losing the route hides the Doctor from its MR (switch on) but not from the manager, who sees it flagged; a returned route brings it back for the MR', async () => {
      const d = await create();
      await assign(d.id, 'mr1');
      territory.userRoutes.set('mr1', ['route-2']); // route-1 taken away
      const list = listed.run();
      expect((await list.mine(field('mr1'), page)).total).toBe(0);
      const team = await list.team(field('asm'), page);
      expect(team.items.map((x) => [x.id, x.routeNotHeld])).toEqual([[d.id, true]]); // never vanishes for the manager
      await expectStatus(get(field('mr1'), d.id), 404);
      expect((await get(field('asm'), d.id)).id).toBe(d.id);
      expect((await get(admin, d.id)).assignedTo?.userId).toBe('mr1');
      expect(await visibility.isVisibleToAssignee('mr1', (await doctors.findById(d.id))!)).toBe(false);
      expect(assignments.rows[0]!.status).toBe('active'); // hidden when read, never rewritten
      territory.userRoutes.set('mr1', ['route-1']);
      expect((await list.mine(field('mr1'), page)).total).toBe(1);
      expect((await list.team(field('asm'), page)).items[0]!.routeNotHeld).toBe(false);
      expect(await visibility.isVisibleToAssignee('mr1', (await doctors.findById(d.id))!)).toBe(true);
    });

    it("a team page reads all its MRs' places in one batched lookup and flags the same Doctors as one lookup per MR (2026-12-01)", async () => {
      const lost = await create();
      await assign(lost.id, 'mr1');
      const kept = await create();
      territory.userRoutes.set('mr2', ['route-1']);
      await assign(kept.id, 'mr2');
      territory.userRoutes.set('mr1', ['route-2']); // mr1 lost route-1; mr2 still has it
      const flags = async () => new Map((await listed.run().team(field('asm'), page)).items.map((x) => [x.id, x.routeNotHeld]));
      const oneByOne = await flags();
      const batches: string[][] = [];
      const batched = Object.assign(territory, {
        listPlacesByUser: async (userIds: string[]) => {
          batches.push(userIds);
          return Promise.all(userIds.map(async (userId) => ({ userId, places: await territory.listPlacesForUser(userId) })));
        },
      });
      try {
        expect(await flags()).toEqual(oneByOne);
        expect(oneByOne).toEqual(new Map([[lost.id, true], [kept.id, false]]));
        expect(batches.some((b) => [...b].sort().join() === 'mr1,mr2')).toBe(true);
      } finally {
        delete (batched as { listPlacesByUser?: unknown }).listPlacesByUser;
      }
    });

    it('with the switch off, an MR keeps their Doctors after losing the route', async () => {
      config.values.set('DOCTOR_VISIBILITY_FOLLOWS_ROUTE', 'false');
      const d = await create();
      await assign(d.id, 'mr1');
      territory.userRoutes.set('mr1', []);
      expect((await listed.run().mine(field('mr1'), page)).total).toBe(1);
      expect((await get(field('mr1'), d.id)).id).toBe(d.id);
      expect(await visibility.isVisibleToAssignee('mr1', (await doctors.findById(d.id))!)).toBe(true);
    });

    it('a malformed switch value is a fault naming the key, never silently a default', async () => {
      config.values.set('DOCTOR_VISIBILITY_FOLLOWS_ROUTE', 'maybe');
      await expectStatus(listed.run().mine(field('mr1'), page), 500);
    });

    it('an inactive Doctor is not visible to its MR or manager, only to Admin', async () => {
      const d = await create();
      await assign(d.id, 'mr1');
      await doctors.update(d.id, { status: 'inactive' }); // e.g. deactivated straight in the data
      expect((await listed.run().mine(field('mr1'), page)).total).toBe(0);
      await expectStatus(get(field('mr1'), d.id), 404);
      expect((await get(admin, d.id)).status).toBe('inactive');
    });
  });

  describe('Taking a doctor out of service', () => {
    const kit = () => retirementKit(doctors, assignments, users);
    const updater = (r: ReturnType<typeof kit>) =>
      new UpdateDoctorUseCase(doctors, assignments, territory, views, new SpecialtyCatalog(new FakeSpecialties(['ENT', 'Cardiology'])), new FakeTransactions(), r.retirement);

    it('deactivates an assigned doctor in one step: the assignment ends and every editable plan loses it', async () => {
      const r = kit();
      const d = await create();
      await assign(d.id, 'mr1');
      expect((await updater(r).execute(d.id, { status: 'inactive' }, 'admin')).status).toBe('inactive');
      expect(await assignments.findActiveForDoctor(d.id)).toBeNull();
      expect(assignments.rows.find((a) => a.doctorId === d.id)).toMatchObject({ status: 'inactive', unassignedBy: 'admin' });
      expect(r.references.released).toEqual([{ doctorId: d.id, userId: null }]);
      // Editing an inactive doctor is allowed, and touches no plan.
      expect((await updater(r).execute(d.id, { name: 'Dr Rao (retired)' }, 'admin')).name).toBe('Dr Rao (retired)');
      expect(r.references.released).toHaveLength(1);
    });

    it('takes the doctor off the plans of an MR who loses it: unassigned, or replaced', async () => {
      const r = kit();
      const d = await create();
      territory.userRoutes.set('mr2', ['route-1']);
      const assignWith = (userId: string) => new AssignDoctorUseCase(doctors, assignments, users, territory, new FakeTransactions(), r.retirement).execute(d.id, userId, 'admin');
      await assignWith('mr1');
      expect(r.references.released).toEqual([]);
      await assignWith('mr2');
      expect(r.references.released).toEqual([{ doctorId: d.id, userId: 'mr1' }]);
      await new UnassignDoctorUseCase(assignments, r.retirement).execute(d.id, 'mr2', 'admin');
      expect(r.references.released).toEqual([{ doctorId: d.id, userId: 'mr1' }, { doctorId: d.id, userId: 'mr2' }]);
    });

    it('shows the impact: who has it, plans, history, open gifts and services, samples left, visuals', async () => {
      const r = kit();
      const d = await create();
      await assign(d.id, 'mr1');
      r.allocations.rows.push(
        { id: 'a1', doctorId: d.id, productId: 'p1', quantityAllocated: 10, quantityRemaining: 4 } as never,
        { id: 'a2', doctorId: d.id, productId: 'p2', quantityAllocated: 5, quantityRemaining: 5 } as never,
      );
      r.references.counts = { plannedDays: { editable: 3, locked: 1 }, calls: 12, openGifts: 1, openServices: 2, visuals: 4 };
      expect(await r.retirement.impact(d.id)).toEqual({
        id: d.id,
        name: d.name,
        status: 'active',
        assignedTo: { userId: 'mr1', name: 'Asha MR', employeeCode: 'E1' },
        plannedDays: { editable: 3, locked: 1 },
        calls: 12,
        openGifts: 1,
        openServices: 2,
        sampleAllocations: 2,
        samplesRemaining: 9,
        visuals: 4,
      });
      await expectStatus(r.retirement.impact('nope'), 404);
    });

    it('deletes for good: archived with its last MR, assignments gone, every editable plan cleaned; history still finds it as inactive', async () => {
      const r = kit();
      const d = await create();
      await assign(d.id, 'mr1');
      expect(await r.retirement.delete(d.id, 'admin')).toEqual({ id: d.id, plansUpdated: 1 });
      expect(await doctors.findById(d.id)).toBeNull();
      expect(assignments.rows.filter((a) => a.doctorId === d.id)).toEqual([]);
      expect(r.archive.rows.get(d.id)).toMatchObject({ lastAssignedUserId: 'mr1', deletedBy: 'admin' });
      expect(r.references.released).toEqual([{ doctorId: d.id, userId: null }]);
      expect(await r.retirement.findIncludingDeleted(d.id)).toMatchObject({ id: d.id, name: d.name, status: 'inactive' });
      // Gone for the screens: a second delete and Admin's own read are 404.
      await expectStatus(r.retirement.delete(d.id, 'admin'), 404);
      await expectStatus(get({ id: 'admin', role: 'ADMIN' }, d.id), 404);
    });

    it('leaves a doctor waiting for approval to the approval: no impact, no delete', async () => {
      const r = kit();
      const d = await create();
      doctors.rows.find((x) => x.id === d.id)!.status = 'pending';
      await expectStatus(r.retirement.impact(d.id), 409);
      await expectStatus(r.retirement.delete(d.id, 'admin'), 409);
    });

    it('a failed plan clean-up doesn’t undo the deactivation', async () => {
      const r = kit();
      r.references.release = async () => {
        throw new Error('planning down');
      };
      const d = await create();
      expect((await updater(r).execute(d.id, { status: 'inactive' }, 'admin')).status).toBe('inactive');
    });
  });
});
