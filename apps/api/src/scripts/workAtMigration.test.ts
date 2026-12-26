import { describe, expect, it } from 'vitest';
import type { DayPlace } from '@/modules/field-activity/application/taDaCalculator.js';
import { planDailyWorkAt, planMonthlyWorkAt, returnDayFor, unsetOf, workAtFor, type WorkAtOwner } from './workAtMigration.js';

// Siliguri is the owner's HQ town; Naxalbari an Ex-station place of it; Gangtok an Out-station place; Kolkata a town of another HQ.
const places: Record<string, DayPlace> = {
  slg: { id: 'slg', hqId: 'hq1', type: 'HQ' },
  nax: { id: 'nax', hqId: 'hq1', type: 'EX_STATION' },
  gtk: { id: 'gtk', hqId: 'hq1', type: 'OUT_STATION' },
  kol: { id: 'kol', hqId: 'hq2', type: 'HQ' },
  kal: { id: 'kal', hqId: 'hq2', type: 'EX_STATION' },
};
const owner = (near: Record<string, 'EX_STATION' | 'OUT_STATION'> = {}): WorkAtOwner => ({
  ownHqId: 'hq1',
  place: (id) => places[id],
  routeFromHomeTown: (id) => (near[id] ? { routeType: near[id]!, status: 'active' } : null),
});
const day = (fromPlaceId: string | null, toPlaceId: string | null, workAt?: string) => ({ fromPlaceId, toPlaceId, workAt });

describe('which end a saved day works at (2026-12-04)', () => {
  it('a return — From away, To not — works at From', () => {
    expect(workAtFor(day('gtk', 'slg'), owner())).toBe('FROM');
    expect(workAtFor(day('kol', 'slg'), owner())).toBe('FROM');
  });
  it('going out, moving on, and a day between home places work at To', () => {
    expect(workAtFor(day('slg', 'gtk'), owner())).toBe('TO');
    expect(workAtFor(day('gtk', 'kol'), owner())).toBe('TO');
    expect(workAtFor(day('slg', 'nax'), owner())).toBe('TO');
    expect(workAtFor(day('nax', 'slg'), owner())).toBe('TO');
  });
  it('a near town of another HQ (Ex-station route from the home town) is not away, so coming back from it is not a return', () => {
    expect(workAtFor(day('kal', 'slg'), owner({ kal: 'EX_STATION' }))).toBe('TO');
    expect(workAtFor(day('kal', 'slg'), owner({ kal: 'OUT_STATION' }))).toBe('FROM');
  });
  it('leaves alone a day that already has a choice, one place, no places, or a place it cannot find', () => {
    expect(workAtFor(day('gtk', 'slg', 'TO'), owner())).toBeNull();
    expect(workAtFor(day('gtk', 'gtk'), owner())).toBeNull();
    expect(workAtFor(day(null, null), owner())).toBeNull();
    expect(workAtFor(day('gtk', 'ghost'), owner())).toBeNull();
  });
});

describe('what each document gets', () => {
  it('a Monthly Plan sets its days and its approved snapshot, by position, and skips days that are fine', () => {
    const doc = {
      _id: 'm1',
      planMonth: '2026-12',
      entries: [day('slg', 'gtk'), day('gtk', 'slg'), day('slg', 'slg'), day('nax', 'slg', 'TO')],
      approvedEntries: [day('gtk', 'slg')],
    };
    const change = planMonthlyWorkAt(doc, owner());
    expect(change).toEqual({ collection: 'monthlyplans', id: 'm1', label: '2026-12', set: { 'entries.0.workAt': 'TO', 'entries.1.workAt': 'FROM', 'approvedEntries.0.workAt': 'FROM' } });
    expect(unsetOf(change!)).toEqual({ 'entries.0.workAt': '', 'entries.1.workAt': '', 'approvedEntries.0.workAt': '' });
  });
  it('a Daily Plan sets its own day and the monthly version it was changed from', () => {
    const doc = { _id: 'd1', planDate: '2026-12-05', ...day('gtk', 'slg'), plannedFrom: day('slg', 'gtk') };
    expect(planDailyWorkAt(doc, owner())).toEqual({ collection: 'dailyplans', id: 'd1', label: '2026-12-05', set: { workAt: 'FROM', 'plannedFrom.workAt': 'TO' } });
  });
  it('is idempotent: a document that already has every choice has no change', () => {
    expect(planMonthlyWorkAt({ _id: 'm', planMonth: '2026-12', entries: [day('gtk', 'slg', 'FROM')] }, owner())).toBeNull();
    expect(planDailyWorkAt({ _id: 'd', planDate: '2026-12-05', ...day('gtk', 'slg', 'FROM'), plannedFrom: null }, owner())).toBeNull();
  });
});

describe('the Return day a saved day gets (2026-12-07)', () => {
  const withRoutes: WorkAtOwner = { ...owner(), isOutStationRoute: (id) => id === 'out' };
  const on = (from: string, to: string, route: string) => ({ ...day(from, to, 'TO'), routeIds: [route] });

  it('is what pay already reads, on an Out-station route only', () => {
    expect(returnDayFor(on('gtk', 'slg', 'out'), withRoutes)).toBe(true);
    expect(returnDayFor(on('slg', 'gtk', 'out'), withRoutes)).toBe(false);
    expect(returnDayFor(on('nax', 'slg', 'ex'), withRoutes)).toBeNull();
  });
  it('keeps a choice already saved', () => {
    expect(returnDayFor({ ...on('gtk', 'slg', 'out'), returnDay: false }, withRoutes)).toBeNull();
  });
});
