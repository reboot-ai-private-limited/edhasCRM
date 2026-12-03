import { describe, expect, it } from 'vitest';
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
