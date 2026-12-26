import { describe, expect, it } from 'vitest';
import { calculatePlaceTaDa, type DayPlace } from './taDaCalculator.js';

const home: DayPlace = { id: 'home', hqId: 'h', type: 'HQ' };
const out: DayPlace = { id: 'out', hqId: 'h', type: 'OUT_STATION' };
const route = { id: 'r', routeType: 'OUT_STATION' as const, distanceKm: '10', distanceStatus: 'CALCULATED', taPerKmRateOverridePaise: null };
const rates = { taPerKmRatePaise: 100, hqDaPaise: 1, exStationDaPaise: 2, outStationDaPaise: 3 };
const pay = (from: DayPlace, to: DayPlace, returnDay?: boolean | null) =>
  calculatePlaceTaDa({ workingType: 'FIELD_WORK', from, to, ownHqId: 'h', route, rates, maxKm: 100, returnDay }).map((r) => r.amountPaise);

describe('the Return day switch', () => {
  it('leaves pay as before when not set', () => {
    expect(pay(out, home)).toEqual([1000, 2]);
    expect(pay(home, out, null)).toEqual([1000, 3]);
  });
  it('on pays Ex-station DA, whichever way the route runs', () => {
    expect(pay(out, home, true)).toEqual([1000, 2]);
    expect(pay(home, out, true)).toEqual([1000, 2]);
  });
  it('off turns a return into a going day', () => {
    expect(pay(out, home, false)).toEqual([1000, 3]);
    expect(pay(home, out, false)).toEqual([1000, 3]);
  });
});
