import { describe, expect, it, vi } from 'vitest';
import { makePlanningSource } from './syncSnapshot.js';

describe('the planning snapshot', () => {
  const build = () =>
    makePlanningSource({
      deadlines: { today: async () => '2026-11-18' },
      daily: { execute: async () => [] },
      monthly: { execute: async () => [] },
      offDays: { list: async () => [], leaves: async () => [] },
      users: { namePeople: async () => [] },
    } as never);

  it('carries today and the plans only — nothing is owed from earlier days', async () => {
    const snap = (await build().snapshot('u1')) as unknown as Record<string, unknown>;
    expect(snap).toMatchObject({ today: '2026-11-18', dailyPlans: [] });
    expect(snap).not.toHaveProperty('owedDoctors');
  });
});

describe("the planning snapshot: a manager's planned doctors (2026-12-01)", () => {
  const plan = (planDate: string, doctorIds: string[]) => ({
    id: `p-${planDate}`, planDate, workingType: 'FIELD_WORK', dayKind: 'NORMAL', workWith: [], routeIds: [], doctors: doctorIds.map((doctorId) => ({ doctorId })),
    remarks: null, revision: 1, status: 'APPROVED', approval: null, submitDeadline: new Date('2026-11-18T00:00:00Z'),
  });
  const build = (planDoctors?: ReturnType<typeof vi.fn>) =>
    makePlanningSource({
      deadlines: { today: async () => '2026-11-18' },
      daily: { execute: async () => [plan('2026-11-17', ['old']), plan('2026-11-18', ['d1', 'd2']), plan('2026-11-19', ['next'])] },
      monthly: { execute: async () => [] },
      offDays: { list: async () => [], leaves: async () => [] },
      users: { namePeople: async () => [] },
      ...(planDoctors ? { planDoctors } : {}),
    } as never);
  const card = { id: 'd1', name: 'Dr One' };

  it("asks for today's plan doctors only, once, and carries what comes back", async () => {
    const planDoctors = vi.fn(async () => [card]);
    const snap = await build(planDoctors).snapshot('zsm');
    expect(planDoctors).toHaveBeenCalledWith('zsm', ['d1', 'd2']);
    expect((snap as { planDoctors?: unknown }).planDoctors).toEqual([card]);
  });

  it('leaves the field out for an MR (null) and with no lookup wired, so their pull is unchanged', async () => {
    expect('planDoctors' in ((await build(vi.fn(async () => null)).snapshot('mr')) as object)).toBe(false);
    expect('planDoctors' in ((await build().snapshot('mr')) as object)).toBe(false);
  });
});
