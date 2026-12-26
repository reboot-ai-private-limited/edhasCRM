import { describe, expect, it } from 'vitest';
import { PlanPlaces } from './planPlaces.js';
import type { PlanDay } from '../domain/plan.js';

const places = { home: { id: 'home', hqId: 'h', type: 'HQ' as const }, out: { id: 'out', hqId: 'h', type: 'OUT_STATION' as const } };
const routes = (routeType: 'OUT_STATION' | 'EX_STATION') => ({
  findRouteBetween: async () => ({ id: 'r', name: 'r', routeType, status: 'active' as const }),
  getRoute: async () => null,
  getPlace: async (id: string) => places[id as keyof typeof places],
  getUserHq: async () => ({ hqId: 'h' }),
  getHqTown: async () => ({ id: 'home' }),
});
const setting = (value: string) => ({ get: async () => value });
const day = (fromPlaceId: string, toPlaceId: string, returnDay: boolean | null): PlanDay => ({ workingType: 'FIELD_WORK', dayKind: 'NORMAL', workWith: [], routeIds: [], fromPlaceId, toPlaceId, returnDay, remarks: null });
const saved = async (d: PlanDay, canChange: string, type: 'OUT_STATION' | 'EX_STATION' = 'OUT_STATION') => (await new PlanPlaces(routes(type), setting(canChange)).normalize(d, 'u')).returnDay;

describe('Return day on save (2026-12-07)', () => {
  it('is worked out from From and To while the setting is off, whatever was sent', async () => {
    expect(await saved(day('out', 'home', false), 'false')).toBe(true);
    expect(await saved(day('home', 'out', true), 'false')).toBe(false);
  });
  it('keeps the switch while the setting is on, and fills it when nothing was sent', async () => {
    expect(await saved(day('out', 'home', false), 'true')).toBe(false);
    expect(await saved(day('out', 'home', null), 'true')).toBe(true);
  });
  it('is none on a route that is not Out-station', async () => {
    expect(await saved(day('out', 'home', true), 'true', 'EX_STATION')).toBeNull();
  });
});
