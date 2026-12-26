import { describe, expect, it } from 'vitest';
import { placeLine } from './placeLine.js';

const place = (over: Record<string, unknown>) => ({ id: 'p', hqId: 'h', name: 'BARASAT', type: 'EX_STATION' as const, isHqTown: false, status: 'active' as const, ...over });
const territory = (p: ReturnType<typeof place> | null, hqName = 'KOLKATA') => ({
  getPlace: async () => p,
  getHq: async () => ({ id: 'h', zoneId: 'z', name: hqName, status: 'active' as const }),
});

describe('the place line of a new doctor or chemist', () => {
  it('names the HQ and the town, with the type when the town is not the HQ’s own', async () => {
    expect(await placeLine(territory(place({})), 'p')).toBe('KOLKATA · BARASAT (Ex-station)');
    expect(await placeLine(territory(place({ type: 'OUT_STATION' })), 'p')).toBe('KOLKATA · BARASAT (Out-station)');
  });
  it('an HQ town is just the HQ; an unknown place is null (never a route)', async () => {
    expect(await placeLine(territory(place({ name: 'KOLKATA', type: 'HQ', isHqTown: true })), 'p')).toBe('KOLKATA');
    expect(await placeLine(territory(null), 'p')).toBeNull();
  });
});
