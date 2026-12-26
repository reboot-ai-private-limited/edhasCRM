import { beforeEach, describe, expect, it } from 'vitest';
import { GateRefusal } from '../../domain/gateRefusal.js';
import { LogRefusal } from '../../domain/logRefusal.js';
import { faKit, Tx } from './faTestKit.js';

const DAY = '2026-10-05';
const AT = new Date('2026-10-05T04:00:00Z'); // 09:30 IST
const REC = { userId: 'mr1', clientId: 'client-1', recordedAt: AT };
const CLINIC = { latitude: 26.7271, longitude: 88.3953 };
const metersNorth = (m: number) => ({ latitude: CLINIC.latitude + m / 111_195, longitude: CLINIC.longitude });

async function refusal(p: Promise<unknown>): Promise<GateRefusal | LogRefusal> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err instanceof GateRefusal || err instanceof LogRefusal).toBe(true);
  return err as GateRefusal | LogRefusal;
}

describe('logging the day’s calls and follow-ups', () => {
  let kit: ReturnType<typeof faKit>;
  let tx: Tx;
  const gps = { capturedLocation: CLINIC as { latitude: number; longitude: number } | null, accuracyMeters: 10 as number | null };
  const call = (over: Record<string, unknown> = {}) => ({ reportDate: DAY, doctorId: 'd1', workWith: [] as string[], remarks: null, ...gps, samples: [] as Array<{ productId: string; quantity: number }>, ...over });
  const chemistCall = (over: Record<string, unknown> = {}) => ({ reportDate: DAY, chemistId: 'c1', remarks: null, ...gps, ...over });
  const followup = (subject: 'DOCTOR' | 'CHEMIST', subjectId: string, over: Record<string, unknown> = {}) => ({ reportDate: DAY, subject, subjectId, remarks: 'call again Friday', ...gps, ...over });
  const log = (over: Record<string, unknown> = {}, rec = REC) => kit.logDoctorCall.execute(rec, call(over), tx);
  const plan = (over: { workingType?: 'FIELD_WORK' | 'DOCTOR_CAMPAIGN' | 'MEETING' | 'CONFERENCE' | 'STRIKE'; routeIds?: string[]; doctorIds?: string[] }) =>
    kit.planning.days.set(`mr1:${DAY}`, { workingType: over.workingType ?? 'FIELD_WORK', routeIds: over.routeIds ?? ['route-1'], ...(over.doctorIds && { doctorIds: over.doctorIds }) });

  beforeEach(() => {
    kit = faKit();
    kit.planning.approve('mr1', DAY);
    tx = new Tx();
  });

  describe('work type and route type are stamped by the server', () => {
    it('every record carries the day’s plan type and the Route’s type (HQ / Ex-station / Out-station)', async () => {
      await log();
      await kit.logChemistCall.execute({ ...REC, clientId: 'c2' }, chemistCall(), tx);
      await kit.logFollowup.execute({ ...REC, clientId: 'c3' }, followup('DOCTOR', 'd1'), tx);
      await kit.logFollowup.execute({ ...REC, clientId: 'c4' }, followup('CHEMIST', 'c1'), tx);
      for (const row of [...kit.doctorCalls.rows, ...kit.chemistCalls.rows, ...kit.followups.rows]) expect(row).toMatchObject({ workingType: 'FIELD_WORK', routeId: 'route-1', routeType: 'EX_STATION' });
    });

    it('a day at the employee’s own HQ town reads HQ, even when the doctor sits on an Ex-station route (2026-12-10)', async () => {
      kit.territory.places.set('home', { id: 'home', hqId: 'hq1', type: 'HQ', isHqTown: true });
      kit.territory.userHq.set('mr1', 'hq1');
      kit.planning.days.set(`mr1:${DAY}`, { workingType: 'FIELD_WORK', routeIds: ['route-1'], fromPlaceId: 'home', toPlaceId: 'home' });
      await log();
      expect(kit.doctorCalls.rows[0]).toMatchObject({ routeId: 'route-1', routeType: 'HQ' });
    });

    it.each([['EX_STATION'], ['OUT_STATION']] as const)('a day at a %s place of the own HQ reads that type', async (type) => {
      kit.territory.places.set('p', { id: 'p', hqId: 'hq1', type, isHqTown: false });
      kit.territory.userHq.set('mr1', 'hq1');
      kit.planning.days.set(`mr1:${DAY}`, { workingType: 'FIELD_WORK', routeIds: ['route-1'], fromPlaceId: 'p', toPlaceId: 'p' });
      await log();
      expect(kit.doctorCalls.rows[0]!.routeType).toBe(type);
    });

    it('a doctor campaign day is stamped as such', async () => {
      plan({ workingType: 'DOCTOR_CAMPAIGN' });
      await log();
      expect(kit.doctorCalls.rows[0]!.workingType).toBe('DOCTOR_CAMPAIGN');
    });

    it('the phone’s work type is ignored', async () => {
      await kit.logDoctorCall.execute(REC, { ...call(), workingType: 'STRIKE' } as never, tx);
      expect(kit.doctorCalls.rows[0]!.workingType).toBe('FIELD_WORK');
    });
  });

  describe('meeting, conference and strike days have no calls', () => {
    it.each(['MEETING', 'CONFERENCE', 'STRIKE'] as const)('%s: calls and follow-ups are refused, nothing stored', async (workingType) => {
      plan({ workingType, routeIds: [] });
      expect((await refusal(log())).code).toBe('CALL_NOT_ALLOWED_FOR_WORK_TYPE');
      expect((await refusal(kit.logChemistCall.execute(REC, chemistCall(), tx))).code).toBe('CALL_NOT_ALLOWED_FOR_WORK_TYPE');
      expect((await refusal(kit.logFollowup.execute(REC, followup('DOCTOR', 'd1'), tx))).code).toBe('CALL_NOT_ALLOWED_FOR_WORK_TYPE');
      expect(kit.doctorCalls.rows).toHaveLength(0);
      expect(kit.chemistCalls.rows).toHaveLength(0);
      expect(kit.followups.rows).toHaveLength(0);
    });
  });

  describe('no "not in plan" flags (2026-11-17), and it still never refuses', () => {
    it('a Doctor off the day’s list, on a Route the plan doesn’t list, is saved with no flag', async () => {
      plan({ routeIds: ['route-2'], doctorIds: ['d9'] });
      await log();
      expect(kit.doctorCalls.rows[0]).toMatchObject({ notInPlan: false, routeNotInPlan: false });
    });

    it('a Chemist call, a Doctor follow-up and a Chemist follow-up carry no flag either', async () => {
      plan({ routeIds: ['route-2'], doctorIds: ['d9'] });
      await kit.logChemistCall.execute(REC, chemistCall(), tx);
      await kit.logFollowup.execute({ ...REC, clientId: 'c2' }, followup('DOCTOR', 'd1'), tx);
      await kit.logFollowup.execute({ ...REC, clientId: 'c3' }, followup('CHEMIST', 'c1'), tx);
      expect(kit.chemistCalls.rows[0]!.routeNotInPlan).toBe(false);
      expect(kit.followups.rows.map((f) => f.notInPlan)).toEqual([false, false]);
    });
  });

  describe('a Doctor Call', () => {
    it('is stored on the day’s DCR, created by the first record, and answers with the server’s geofence result', async () => {
      const { serverId, data } = await log();
      expect(kit.dcrs.rows).toHaveLength(1);
      expect(kit.doctorCalls.rows[0]).toMatchObject({ id: serverId, dcrId: kit.dcrs.rows[0]!.id, userId: 'mr1', doctorId: 'd1', reportDate: DAY, clientId: 'client-1', workingType: 'FIELD_WORK' });
      expect(data).toEqual({ geofence: { status: 'PASS', distanceMeters: 0, reason: null } });
      await kit.logDoctorCall.execute({ ...REC, clientId: 'client-2' }, call(), tx);
      expect(kit.dcrs.rows).toHaveLength(1); // the second call joins the same DCR
      expect(kit.doctorCalls.rows).toHaveLength(2);
    });

    describe('the location rule: only where the Doctor is', () => {
      it('inside the radius is stored; outside is refused with NOT_AT_LOCATION and nothing is stored', async () => {
        expect((await log({ capturedLocation: metersNorth(90) })).data.geofence).toMatchObject({ status: 'PASS', distanceMeters: 90 });
        const err = await refusal(kit.logDoctorCall.execute({ ...REC, clientId: 'c2' }, call({ capturedLocation: metersNorth(400) }), tx));
        expect(err.code).toBe('NOT_AT_LOCATION');
        expect(err.message).toContain('400 m');
        expect(err.message).toContain('100 m');
        expect(kit.doctorCalls.rows).toHaveLength(1);
      });

      it('follows the radius in Config, so Admin can change it without a release', async () => {
        kit.config.values.GEO_FENCE_RADIUS_METERS = '50';
        expect((await refusal(log({ capturedLocation: metersNorth(90) }))).code).toBe('NOT_AT_LOCATION');
        kit.config.values.GEO_FENCE_RADIUS_METERS = '150';
        expect((await kit.logDoctorCall.execute({ ...REC, clientId: 'c2' }, call({ capturedLocation: metersNorth(90) }), tx)).data.geofence.status).toBe('PASS');
      });

      it('no registered location, no GPS reading and a weak reading are all refused too', async () => {
        kit.fmd.doctorLocation['d1'] = null;
        expect((await refusal(log())).message).toContain('no registered location');
        kit.fmd.doctorLocation['d1'] = CLINIC;
        expect((await refusal(kit.logDoctorCall.execute({ ...REC, clientId: 'c2' }, call({ capturedLocation: null, accuracyMeters: null }), tx))).message).toContain('GPS');
        expect((await refusal(kit.logDoctorCall.execute({ ...REC, clientId: 'c3' }, call({ accuracyMeters: 300 }), tx))).message).toContain('too weak');
        expect(kit.doctorCalls.rows).toHaveLength(0);
      });

      it('a geofence result sent by the phone is never taken', async () => {
        const err = await refusal(kit.logDoctorCall.execute(REC, { ...call({ capturedLocation: metersNorth(900) }), geofenceStatus: 'PASS' } as never, tx));
        expect(err.code).toBe('NOT_AT_LOCATION');
      });
    });

    describe('the gate', () => {
      it('a blocked MR, an unapproved Plan, another day, a future day and a locked DCR are all refused before anything is written', async () => {
        kit.users.users.get('mr1')!.blocked = true;
        expect((await refusal(log())).code).toBe('USER_BLOCKED');
        kit.users.users.get('mr1')!.blocked = false;
        kit.planning.approved.clear();
        expect((await refusal(log())).code).toBe('DAILY_PLAN_NOT_APPROVED');
        kit.planning.approve('mr1', DAY);
        expect((await refusal(log({ reportDate: '2026-10-04' }))).code).toBe('DATE_MISMATCH');
        expect((await refusal(log({ reportDate: '2026-10-09' }))).code).toBe('DATE_IN_FUTURE');
        const dcr = await kit.dcrs.getOrCreate('mr1', DAY);
        await kit.approvals.submit({ kind: 'DCR', recordId: dcr.id, submitterId: 'mr1' });
        expect((await refusal(log())).code).toBe('DCR_LOCKED');
        expect(kit.doctorCalls.rows).toHaveLength(0);
      });
    });

    describe('the Doctor, as it is now (master-data drift)', () => {
      it('one who no longer exists or is inactive → DOCTOR_NOT_FOUND', async () => {
        expect((await refusal(log({ doctorId: 'nobody' }))).code).toBe('DOCTOR_NOT_FOUND');
        kit.fmd.doctors.get('d1')!.status = 'inactive';
        expect((await refusal(log())).code).toBe('DOCTOR_NOT_FOUND');
      });

      it('one Admin reassigned to another MR while the phone was offline → DOCTOR_NOT_ASSIGNED, nothing stored', async () => {
        kit.fmd.assigned.delete('mr1:d1');
        const r = await refusal(log());
        expect(r.code).toBe('DOCTOR_NOT_ASSIGNED');
        expect(r.message).toContain('no longer assigned');
        expect(kit.doctorCalls.rows).toHaveLength(0);
      });
    });

    describe('a manager logging a call on a team doctor', () => {
      it('a manager at any level above the assigned MR passes; a manager of another team, or the MR’s peer, is refused', async () => {
        kit.users.add('rsm', { managerId: 'zsm' });
        kit.users.add('zsm');
        kit.users.users.get('asm')!.managerId = 'rsm';
        expect((await kit.checks.doctor('asm', 'd1')).id).toBe('d1'); // direct manager
        expect((await kit.checks.doctor('rsm', 'd1')).id).toBe('d1'); // two levels up
        expect((await kit.checks.doctor('zsm', 'd1')).id).toBe('d1'); // three levels up
        for (const outsider of ['mr2', 'stranger']) expect((await refusal(kit.checks.doctor(outsider, 'd1'))).code).toBe('DOCTOR_NOT_ASSIGNED');
      });

      it('a doctor nobody holds is refused even for a manager', async () => {
        kit.fmd.assignedTo.delete('d1');
        expect((await refusal(kit.checks.doctor('asm', 'd1'))).code).toBe('DOCTOR_NOT_ASSIGNED');
      });
    });

    describe('work-with colleagues', () => {
      it('active colleagues, each once, never themselves', async () => {
        expect((await log({ workWith: ['mr2', 'asm'] })).serverId).toBeDefined();
        for (const bad of [['mr1'], ['mr2', 'mr2'], ['nobody']]) expect((await refusal(log({ workWith: bad }))).code).toBe('INVALID_WORK_WITH');
        kit.users.users.get('mr2')!.status = 'inactive';
        expect((await refusal(log({ workWith: ['mr2'] }))).code).toBe('INVALID_WORK_WITH');
      });
    });

    describe('samples and LBL given (the employee’s own credit: nothing is checked against a balance)', () => {
      it('are kept on the call exactly as given, with no allocation drawn', async () => {
        await log({ samples: [{ productId: 'p1', quantity: 40 }, { productId: 'p2', quantity: 1 }], lbl: [{ productId: 'p1' }] });
        expect(kit.doctorCalls.rows[0]!.samples).toEqual([
          { allocationId: null, productId: 'p1', quantity: 40 },
          { allocationId: null, productId: 'p2', quantity: 1 },
        ]);
        expect(kit.doctorCalls.rows[0]!.lbl).toEqual([{ productId: 'p1' }]);
        // the old per-doctor allocation is left alone
        expect(kit.fmd.allocations.get('d1:p1')!.quantityRemaining).toBe(10);
      });

      it('a quantity above any allocation is fine, and a call with neither is fine', async () => {
        expect((await log({ samples: [{ productId: 'p2', quantity: 500 }] })).serverId).toBeDefined();
        expect((await kit.logDoctorCall.execute({ ...REC, clientId: 'none' }, call(), new Tx())).serverId).toBeDefined();
      });

      it('a product that does not exist or is inactive → PRODUCT_NOT_FOUND, for samples and for LBL', async () => {
        expect((await refusal(log({ samples: [{ productId: 'p9', quantity: 1 }] }))).code).toBe('PRODUCT_NOT_FOUND');
        expect((await refusal(log({ lbl: [{ productId: 'p3' }] }))).code).toBe('PRODUCT_NOT_FOUND');
        expect(kit.doctorCalls.rows).toHaveLength(0);
      });
    });
  });

  describe('a Chemist Call', () => {
    it('is stored, checked against the Chemist’s stored location like a Doctor’s', async () => {
      const { data, serverId } = await kit.logChemistCall.execute(REC, chemistCall(), tx);
      expect(data.geofence).toMatchObject({ status: 'PASS' });
      expect(kit.chemistCalls.rows[0]).toMatchObject({ id: serverId, chemistId: 'c1', userId: 'mr1' });
      expect((await refusal(kit.logChemistCall.execute({ ...REC, clientId: 'c2' }, chemistCall({ capturedLocation: metersNorth(250) }), tx))).code).toBe('NOT_AT_LOCATION');
      expect((await refusal(kit.logChemistCall.execute({ ...REC, clientId: 'c3' }, chemistCall({ capturedLocation: null, accuracyMeters: null }), tx))).code).toBe('NOT_AT_LOCATION');
      expect(kit.chemistCalls.rows).toHaveLength(1);
    });

    it('a Chemist that no longer exists → CHEMIST_NOT_FOUND; one the MR is no longer assigned to → CHEMIST_ROUTE_NOT_ASSIGNED (code kept for phones in the field)', async () => {
      expect((await refusal(kit.logChemistCall.execute(REC, chemistCall({ chemistId: 'nobody' }), tx))).code).toBe('CHEMIST_NOT_FOUND');
      kit.fmd.chemists.get('c1')!.status = 'inactive';
      expect((await refusal(kit.logChemistCall.execute(REC, chemistCall(), tx))).code).toBe('CHEMIST_NOT_FOUND');
      kit.fmd.chemists.get('c1')!.status = 'active';
      kit.fmd.chemistHolders.delete('mr1:c1');
      expect((await refusal(kit.logChemistCall.execute(REC, chemistCall(), tx))).code).toBe('CHEMIST_ROUTE_NOT_ASSIGNED');
      expect(kit.chemistCalls.rows).toHaveLength(0);
    });

    it('a manager above the MR who holds the Chemist may call on it; one outside the team may not (2026-11-23)', async () => {
      kit.users.add('asm2');
      for (const u of ['asm', 'stranger', 'asm2']) kit.planning.approve(u, DAY);
      expect((await kit.logChemistCall.execute({ ...REC, userId: 'asm' }, chemistCall(), tx)) as unknown).toBeDefined();
      expect((await refusal(kit.logChemistCall.execute({ ...REC, clientId: 'c9', userId: 'stranger' }, chemistCall(), tx))).code).toBe('CHEMIST_ROUTE_NOT_ASSIGNED');
      expect((await refusal(kit.logChemistCall.execute({ ...REC, clientId: 'c8', userId: 'asm2' }, chemistCall(), tx))).code).toBe('CHEMIST_ROUTE_NOT_ASSIGNED');
    });

    it('goes through the same gate', async () => {
      kit.planning.approved.clear();
      expect((await refusal(kit.logChemistCall.execute(REC, chemistCall(), tx))).code).toBe('DAILY_PLAN_NOT_APPROVED');
    });
  });

  describe('follow-ups', () => {
    it('a Doctor follow-up and a Chemist follow-up are attached to the day’s DCR, with where the MR was', async () => {
      const d = await kit.logFollowup.execute(REC, followup('DOCTOR', 'd1'), tx);
      const c = await kit.logFollowup.execute({ ...REC, clientId: 'client-2' }, followup('CHEMIST', 'c1', { remarks: 'restock' }), tx);
      expect(kit.followups.rows.map((f) => [f.id, f.subject, f.remarks])).toEqual([[d.serverId, 'DOCTOR', 'call again Friday'], [c.serverId, 'CHEMIST', 'restock']]);
      expect(kit.followups.rows[0]).toMatchObject({ capturedLocation: CLINIC, geofence: { status: 'PASS' } });
      expect(kit.dcrs.rows).toHaveLength(1);
    });

    it('is refused away from the Doctor or Chemist, like a call, and nothing is stored', async () => {
      expect((await refusal(kit.logFollowup.execute(REC, followup('DOCTOR', 'd1', { capturedLocation: metersNorth(500) }), tx))).code).toBe('NOT_AT_LOCATION');
      expect((await refusal(kit.logFollowup.execute(REC, followup('CHEMIST', 'c1', { capturedLocation: null, accuracyMeters: null }), tx))).code).toBe('NOT_AT_LOCATION');
      expect(kit.followups.rows).toHaveLength(0);
    });

    it('is refused by the gate and by the same checks on who it is about', async () => {
      kit.fmd.assigned.delete('mr1:d1');
      expect((await refusal(kit.logFollowup.execute(REC, followup('DOCTOR', 'd1'), tx))).code).toBe('DOCTOR_NOT_ASSIGNED');
      kit.fmd.chemistHolders.delete('mr1:c1');
      expect((await refusal(kit.logFollowup.execute(REC, followup('CHEMIST', 'c1'), tx))).code).toBe('CHEMIST_ROUTE_NOT_ASSIGNED');
      kit.users.users.get('mr1')!.blocked = true;
      expect((await refusal(kit.logFollowup.execute(REC, followup('DOCTOR', 'd1'), tx))).code).toBe('USER_BLOCKED');
    });
  });

  describe('days between visits to the same doctor', () => {
    beforeEach(() => {
      kit.config.values['DOCTOR_VISIT_GAP_DAYS'] = '8';
    });

    it('a second call on the same doctor the same day is refused and not stored; a follow-up and a chemist are not held back', async () => {
      await log();
      expect((await refusal(log({}, { ...REC, clientId: 'client-2' }))).code).toBe('DOCTOR_VISIT_TOO_SOON');
      expect(kit.doctorCalls.rows).toHaveLength(1);
      await kit.logFollowup.execute({ ...REC, clientId: 'client-3' }, followup('DOCTOR', 'd1'), tx);
      expect(kit.followups.rows).toHaveLength(1);
      await kit.logChemistCall.execute({ ...REC, clientId: 'client-4' }, chemistCall(), tx);
      await kit.logFollowup.execute({ ...REC, clientId: 'client-5' }, followup('CHEMIST', 'c1'), tx);
      expect(kit.chemistCalls.rows).toHaveLength(1);
    });
  });
});

