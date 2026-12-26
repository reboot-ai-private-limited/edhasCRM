import { describe, expect, it } from 'vitest';
import { sameDay, workPlaceOf, type PlanDay } from './plan.js';

const day = (over: Partial<PlanDay>): PlanDay => ({ workingType: 'FIELD_WORK', dayKind: 'NORMAL', workWith: [], routeIds: [], remarks: null, ...over });

describe('the place a day works at (2026-12-04)', () => {
  it('is the To place on a normal day, and on an older day that says nothing', () => {
    expect(workPlaceOf(day({ fromPlaceId: 'slg', toPlaceId: 'gtk' }))).toBe('gtk');
    expect(workPlaceOf(day({ fromPlaceId: 'slg', toPlaceId: 'gtk', workAt: 'TO' }))).toBe('gtk');
    expect(workPlaceOf(day({ toPlaceId: 'gtk' }))).toBe('gtk');
    expect(workPlaceOf(day({}))).toBeNull();
  });
  it('is the From place on a day that ends back home (Gangtok → Siliguri, working at Gangtok)', () => {
    expect(workPlaceOf(day({ fromPlaceId: 'gtk', toPlaceId: 'slg', workAt: 'FROM' }))).toBe('gtk');
  });
  it('is the one place on a day at one place, whatever workAt says', () => {
    expect(workPlaceOf(day({ fromPlaceId: 'gtk', toPlaceId: 'gtk', workAt: 'FROM' }))).toBe('gtk');
  });
  it('is part of what makes a day "changed from the monthly plan"', () => {
    const monthly = day({ fromPlaceId: 'gtk', toPlaceId: 'slg', workAt: 'FROM' });
    expect(sameDay(monthly, { ...monthly })).toBe(true);
    expect(sameDay(monthly, { ...monthly, workAt: 'TO' })).toBe(false);
    expect(sameDay(day({ fromPlaceId: 'slg', toPlaceId: 'gtk' }), day({ fromPlaceId: 'slg', toPlaceId: 'gtk', workAt: 'TO' }))).toBe(true);
  });
});
