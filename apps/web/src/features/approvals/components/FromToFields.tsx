'use client';

import { FormField } from '@/components/ui/FormField';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { usePlanDestinations, usePlanPlaces } from '../hooks/usePreviews';

const TYPE = { HQ: 'HQ', EX_STATION: 'Ex', OUT_STATION: 'Out' } as const;

/** The Travel choices are `stay`, `from:<place>` (came from it) and `to:<place>` (going to it). */
const travelValue = (from: string | null | undefined, to: string | null | undefined, workAt: 'FROM' | 'TO' | null | undefined): string => {
  if (!from || !to) return '';
  if (from === to) return 'stay';
  return workAt === 'FROM' ? `to:${to}` : `from:${from}`;
};

/**
 * A Tour Plan day's place and travel (decision 2026-12-04): **Working at** one place, then **Travel** — no travel, came from a place, or
 * going to one, among the places a typed route reaches from where they work. Saved as From → To plus which end is worked at (`workAt`), so
 * pay reads it as before; doctors, chemists and colleagues follow the place worked at.
 */
export function FromToFields({
  ownerId,
  fromPlaceId,
  toPlaceId,
  workAt,
  onChange,
}: {
  ownerId: string;
  fromPlaceId: string | null | undefined;
  toPlaceId: string | null | undefined;
  workAt?: 'FROM' | 'TO' | null | undefined;
  onChange: (next: { fromPlaceId: string | null; toPlaceId: string | null; workAt: 'FROM' | 'TO' | null; routeIds: string[] }) => void;
}) {
  // The place worked at: To, or From on a day that ends back home.
  const workPlaceId = fromPlaceId && toPlaceId ? (workAt === 'FROM' && fromPlaceId !== toPlaceId ? fromPlaceId : toPlaceId) : null;
  const places = usePlanPlaces(ownerId);
  const destinations = usePlanDestinations(ownerId, workPlaceId);
  const placeOptions = (places.data ?? []).map((p) => ({
    value: p.id,
    label: `${p.name}${p.isHqTown ? ' (HQ town)' : ''} — ${p.hqName ?? ''} · ${TYPE[p.type]}`,
  }));
  const travelOptions = [
    ...(destinations.data ?? []).filter((d) => d.stay).map((d) => ({ value: 'stay', label: `No travel — ${d.place.name}` })),
    ...(destinations.data ?? [])
      .filter((d) => !d.stay)
      .flatMap((d) => [
        { value: `from:${d.place.id}`, label: `Came from ${d.place.name} — ${d.distanceKm ?? '?'} km · ${TYPE[d.place.type]}` },
        { value: `to:${d.place.id}`, label: `Going to ${d.place.name} — ${d.distanceKm ?? '?'} km · ${TYPE[d.place.type]}` },
      ]),
  ];
  const noRoute = Boolean(workPlaceId) && !destinations.isLoading && travelOptions.length <= 1;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Working at" htmlFor="plan-work-at">
        <SearchableSelect
          id="plan-work-at"
          value={workPlaceId ?? ''}
          // A new place starts as a day with no travel; Travel changes that.
          onValueChange={(id) => onChange({ fromPlaceId: id || null, toPlaceId: id || null, workAt: null, routeIds: [] })}
          options={placeOptions}
          placeholder={places.isLoading ? 'Loading places…' : 'Where they work that day'}
          searchPlaceholder="Search places"
        />
      </FormField>
      <FormField
        label="Travel"
        htmlFor="plan-travel"
        {...(noRoute ? { hint: 'No route from here yet. Ask Admin to add one under Territory → Routes, or choose No travel.' } : {})}
      >
        <SearchableSelect
          id="plan-travel"
          value={travelValue(fromPlaceId, toPlaceId, workAt)}
          disabled={!workPlaceId}
          onValueChange={(id) => {
            if (!workPlaceId || !id) return;
            if (id === 'stay') return onChange({ fromPlaceId: workPlaceId, toPlaceId: workPlaceId, workAt: null, routeIds: [] });
            const other = id.slice(id.indexOf(':') + 1);
            const routeId = destinations.data?.find((x) => x.place.id === other)?.routeId;
            const routeIds = routeId ? [routeId] : [];
            // Came from `other`: the day ends where they work. Going to `other`: it starts where they work, and they work there.
            if (id.startsWith('from:')) onChange({ fromPlaceId: other, toPlaceId: workPlaceId, workAt: 'TO', routeIds });
            else onChange({ fromPlaceId: workPlaceId, toPlaceId: other, workAt: 'FROM', routeIds });
          }}
          options={travelOptions}
          placeholder={!workPlaceId ? 'Choose where they work first' : destinations.isLoading ? 'Loading…' : 'No travel, came from, or going to'}
          searchPlaceholder="Search places"
        />
      </FormField>
    </div>
  );
}
