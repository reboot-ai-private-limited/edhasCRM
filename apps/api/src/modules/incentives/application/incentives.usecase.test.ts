import { describe, expect, it } from 'vitest';
import { reachedSlab, type ApproveIncentiveInput } from '@edhas/contracts';
import { withIncentives } from '@/modules/payroll/application/usecases/payroll.usecase.js';
import type { Incentive, IncentiveRepositoryPort, IncentiveSources, SlabRepositoryPort, SlabSet } from '../domain/incentive.js';
import { IncentivesUseCase } from './incentives.usecase.js';

const SLABS = [{ fromPercent: 100, ratePercent: 1 }, { fromPercent: 120, ratePercent: 2 }];

function world(options: { achieved?: number; waiting?: string[]; current?: string; slabs?: SlabSet[] } = {}) {
  const rows: Incentive[] = [];
  const sets: SlabSet[] = options.slabs ?? [{ scope: 'GRADE', refId: 'g1', slabs: SLABS, off: false }];
  const state = { achieved: options.achieved ?? 110_000, finalized: false, paidOn: null as string | null, synced: [] as string[], told: [] as string[] };
  const records: IncentiveRepositoryPort = {
    list: async (f) => rows.filter((r) => r.status !== 'CANCELLED' && (!f.userId || r.userId === f.userId) && (!f.salaryMonth || r.salaryMonth === f.salaryMonth) && (!f.fromMonth || r.toMonth >= f.fromMonth) && (!f.toMonth || r.toMonth <= f.toMonth)),
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    create: async (input) => {
      const clash = rows.some((r) => r.userId === input.userId && (r.status === 'APPROVED' || r.status === 'PAID') && input.status !== 'REJECTED' && r.months.some((m) => input.months.includes(m)));
      if (clash) return null;
      const row = { ...input, id: `i${rows.length + 1}` };
      rows.push(row);
      return row;
    },
    update: async (id, from, patch) => {
      const row = rows.find((r) => r.id === id && r.status === from);
      if (row) Object.assign(row, patch);
      return Boolean(row);
    },
    remove: async (id) => void rows.splice(rows.findIndex((r) => r.id === id), 1),
  };
  const slabs: SlabRepositoryPort = { list: async () => sets, save: async (s) => void sets.push(s), remove: async () => undefined };
  const sources: IncentiveSources = {
    people: async () => [
      { userId: 'mr', name: 'Asha', gradeId: 'g1', gradeName: 'G1', isManager: false, downline: [] },
      { userId: 'boss', name: 'Bina', gradeId: 'g1', gradeName: 'G1', isManager: true, downline: ['mr'] },
    ],
    grades: async () => [{ id: 'g1', name: 'G1' }],
    nameOf: async (id) => id,
    // A month target and the quarter that contains it.
    targets: async () => [{ userId: 'mr', fromMonth: '2026-04', toMonth: '2026-04' }, { userId: 'mr', fromMonth: '2026-04', toMonth: '2026-06' }],
    achievement: async () => ({ targetPaise: 100_000, achievedPaise: state.achieved, waitingMonths: options.waiting ?? [] }),
    currentMonth: async () => options.current ?? '2026-08',
    today: async () => '2026-08-10',
    salary: {
      state: async () => ({ finalized: state.finalized, paidOn: state.paidOn }),
      sync: async (userId, month) => void state.synced.push(`${userId}:${month}`),
    },
    announce: (event, i) => void state.told.push(`${event}:${i.userId}`),
  };
  return { rows, state, sets, uc: new IncentivesUseCase(records, slabs, sources) };
}

const april = { userId: 'mr', fromMonth: '2026-04', toMonth: '2026-04' };
const input = (over: Partial<ApproveIncentiveInput> = {}): ApproveIncentiveInput => ({ ...april, payVia: 'SEPARATE', salaryMonth: null, tdsPaise: 0, pfPaise: 0, otherCutPaise: 0, otherCutNote: null, employerPfPaise: 0, ...over });
const year = { fromMonth: '2026-04', toMonth: '2027-03' };

describe('incentive slabs', () => {
  it.each([[99, null], [100, 1], [119, 1], [120, 2], [300, 2]])('at %i%% pays rate %s', (percent, rate) => {
    expect(reachedSlab(SLABS, 100_000, percent * 1000)?.ratePercent ?? null).toBe(rate);
  });

  it("uses the employee's own slabs over the grade's, and none when switched off", async () => {
    const grade: SlabSet = { scope: 'GRADE', refId: 'g1', slabs: SLABS, off: false };
    const w = world({ slabs: [grade, { scope: 'EMPLOYEE', refId: 'mr', slabs: [{ fromPercent: 100, ratePercent: 5 }], off: false }, { scope: 'EMPLOYEE', refId: 'boss', slabs: [], off: true }] });
    const due = await w.uc.eligible(year);
    expect(due.map((r) => [r.userId, r.ratePercent, r.amountPaise])).toEqual([['mr', 5, 5500], ['mr', 5, 5500]]);
  });
});

describe('approving', () => {
  it('lists the employee and their manager, only once the period is over and its sales approved', async () => {
    expect((await world().uc.eligible(year)).map((r) => `${r.userId}:${r.toMonth}:${r.state}`)).toEqual(['mr:2026-04:READY', 'mr:2026-06:READY', 'boss:2026-04:READY', 'boss:2026-06:READY']);
    expect((await world({ current: '2026-05' }).uc.eligible(year))[1]!.state).toBe('IN_PROGRESS');
    const waiting = world({ waiting: ['2026-04'] });
    expect((await waiting.uc.eligible(year))[0]!.state).toBe('WAITING_SALES');
    await expect(waiting.uc.approve({ id: 'a' }, input())).rejects.toThrow(/approved first/);
  });

  it('never pays a month twice, and freezes the figures', async () => {
    const w = world();
    await w.uc.approve({ id: 'a' }, input());
    await expect(w.uc.approve({ id: 'a' }, input())).rejects.toThrow();
    await expect(w.uc.approve({ id: 'a' }, input({ toMonth: '2026-06' }))).rejects.toThrow();
    w.state.achieved = 200_000;
    const [row] = await w.uc.list(year);
    expect(row).toMatchObject({ achievedPaise: 110_000, amountPaise: 1100, ratePercent: 1, achievedNowPaise: 200_000 });
  });

  it('takes the typed cuts off the net, counts the employer share as cost, and shows people only their own', async () => {
    const w = world();
    await w.uc.approve({ id: 'a' }, input({ tdsPaise: 100, pfPaise: 50, employerPfPaise: 40 }));
    expect((await w.uc.mine('mr'))[0]!.netPaise).toBe(950);
    expect(await w.uc.mine('boss')).toEqual([]);
    expect(await w.uc.costs(year)).toEqual([{ userId: 'mr', month: '2026-04', amountPaise: 1140 }]);
    await expect(w.uc.setCuts('i1', input({ tdsPaise: 2000 }))).rejects.toThrow(/more than/);
    await w.uc.pay({ id: 'a' }, 'i1', { paidOn: '2026-08-01', payMode: 'Bank', reference: null });
    await expect(w.uc.cancel('i1')).rejects.toThrow(/paid/);
    expect(w.state.told).toEqual(['approved:mr', 'paid:mr']);
  });

  it('on salary: refused for a finalized month, put on the run, paid when the run is', async () => {
    const w = world();
    w.state.finalized = true;
    await expect(w.uc.approve({ id: 'a' }, input({ payVia: 'SALARY', salaryMonth: '2026-07' }))).rejects.toThrow(/finalized/);
    w.state.finalized = false;
    await w.uc.approve({ id: 'a' }, input({ payVia: 'SALARY', salaryMonth: '2026-07', tdsPaise: 100 }));
    expect(w.state.synced).toEqual(['mr:2026-07']);
    const lines = await w.uc.salaryLinesFor('mr', '2026-07');
    expect(lines.map((l) => l.amountPaise)).toEqual([1100, -100]);
    // Regenerating the run does not add them again.
    const once = withIncentives([], lines, { id: 'a', role: 'ADMIN' }, new Date());
    expect(withIncentives(once, lines, { id: 'a', role: 'ADMIN' }, new Date())).toHaveLength(2);
    await expect(w.uc.pay({ id: 'a' }, 'i1', { paidOn: '2026-08-01', payMode: 'Bank', reference: null })).rejects.toThrow(/salary/);
    w.state.paidOn = '2026-08-07';
    expect((await w.uc.mine('mr'))[0]).toMatchObject({ status: 'PAID', paidOn: '2026-08-07' });
  });

  it('a cancelled approval is due again; a rejection is not', async () => {
    const w = world();
    await w.uc.approve({ id: 'a' }, input());
    await w.uc.cancel('i1');
    expect((await w.uc.eligible(year)).some((r) => r.userId === 'mr' && r.toMonth === '2026-04')).toBe(true);
    await w.uc.reject({ id: 'a' }, { ...april, reason: 'Returns pending' });
    expect((await w.uc.eligible(year)).some((r) => r.userId === 'mr' && r.toMonth === '2026-04')).toBe(false);
  });
});
