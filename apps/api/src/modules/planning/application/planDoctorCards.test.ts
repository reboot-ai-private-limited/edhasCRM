import { describe, expect, it, vi } from 'vitest';
import { makePlanDoctorCards } from './planDoctorCards.js';

const doctor = (id: string, holder: string | null) => ({
  id, routeId: 'r1', placeId: 'pl1', name: `Dr ${id}`, address: 'Siliguri', clinicName: null, phone: null, photoUrl: null, specialty: 'GP', visitFrequency: 2,
  location: { latitude: 26.7, longitude: 88.4 }, assignedTo: holder ? { userId: holder, name: holder.toUpperCase(), employeeCode: `C-${holder}` } : null,
});

describe("a manager's planned doctors for the phone (2026-12-01)", () => {
  const make = (opts: { manager?: boolean; withLookup?: boolean } = {}) => {
    const getDoctorCards = vi.fn(async (ids: string[]) => [doctor('d1', 'mr1'), doctor('d2', 'mr2'), doctor('d3', 'outsider'), doctor('d4', null)].filter((d) => ids.includes(d.id)));
    const directory = { listAssignedDoctors: async () => [], getDoctorNames: async () => [], ...(opts.withLookup === false ? {} : { getDoctorCards }) };
    const cards = makePlanDoctorCards({ directory: () => directory, isManager: async () => opts.manager ?? true, below: async () => ['mr1', 'mr2', 'asm'] });
    return { cards, getDoctorCards };
  };

  it("keeps only the doctors held by someone below the manager, with who holds each", async () => {
    const { cards } = make();
    const out = await cards('zsm', ['d1', 'd2', 'd3', 'd4', 'gone']);
    expect(out!.map((d) => [d.id, d.assignedTo.name])).toEqual([['d1', 'MR1'], ['d2', 'MR2']]);
    expect(out![0]).toEqual(doctor('d1', 'mr1'));
  });

  it('is null for an MR and without the lookup, and an empty list for a manager with nobody planned', async () => {
    const mr = make({ manager: false });
    expect(await mr.cards('mr1', ['d1'])).toBeNull();
    expect(mr.getDoctorCards).not.toHaveBeenCalled();
    expect(await make({ withLookup: false }).cards('zsm', ['d1'])).toBeNull();
    const empty = make();
    expect(await empty.cards('zsm', [])).toEqual([]);
    expect(empty.getDoctorCards).not.toHaveBeenCalled();
  });
});
