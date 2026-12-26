'use client';

import { FormField } from '@/components/ui/FormField';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { usePlanDestinations, usePlanPlaces } from '../hooks/usePreviews';

const TYPE = { HQ: 'HQ', EX_STATION: 'Ex', OUT_STATION: 'Out' } as const;

/**
 * A Tour Plan day's place and travel (decisions 2026-12-04 and 12-07): **Working at** one place, then **From** and **To**, one of which is
 * always that place (both the same = no travel). An Out-station route also says **Return day**, switchable only while Admin allows it.
 */
export function FromToFields({
  ownerId,
  fromPlaceId,
  toPlaceId,
  workAt,
  returnDay,
  onChange,
}: {
  ownerId: string;
  fromPlaceId: string | null | undefined;
  toPlaceId: string | null | undefined;
  workAt?: 'FROM' | 'TO' | null | undefined;
  returnDay?: boolean | null | undefined;
  onChange: (next: { fromPlaceId: string | null; toPlaceId: string | null; workAt: 'FROM' | 'TO' | null; returnDay: boolean | null; routeIds: string[] }) => void;
}) {
  // The place worked at: To, or From on a day that ends back home.
  const workPlaceId = fromPlaceId && toPlaceId ? (workAt === 'FROM' && fromPlaceId !== toPlaceId ? fromPlaceId : toPlaceId) : null;
  const places = usePlanPlaces(ownerId);
  const destinations = usePlanDestinations(ownerId, workPlaceId);
  const placeOptions = (places.data ?? []).map((p) => ({
    value: p.id,
    label: `${p.name}${p.isHqTown ? ' (HQ town)' : ''} — ${p.hqName ?? ''} · ${TYPE[p.type]}`,
  }));
  const endOptions = (destinations.data ?? []).map((d) => ({
    value: d.place.id,
    label: d.stay ? `${d.place.name} — where they work` : `${d.place.name} — ${d.distanceKm ?? '?'} km · ${TYPE[d.routeType ?? d.place.type]}`,
  }));
  const otherPlaceId = fromPlaceId && toPlaceId && fromPlaceId !== toPlaceId ? (fromPlaceId === workPlaceId ? toPlaceId : fromPlaceId) : null;
  const chosen = otherPlaceId ? destinations.data?.find((d) => !d.stay && d.place.id === otherPlaceId) : undefined;
  const noRoute = Boolean(workPlaceId) && !destinations.isLoading && endOptions.length <= 1;

  /** `end` is the field picked in; the other end becomes the place worked at. */
  const pick = (end: 'FROM' | 'TO', id: string) => {
    if (!workPlaceId || !id) return;
    if (id === workPlaceId) return onChange({ fromPlaceId: workPlaceId, toPlaceId: workPlaceId, workAt: null, returnDay: null, routeIds: [] });
    const d = destinations.data?.find((x) => x.place.id === id);
    const out = d?.routeType === 'OUT_STATION';
    const ends = end === 'FROM' ? { fromPlaceId: id, toPlaceId: workPlaceId, workAt: 'TO' as const } : { fromPlaceId: workPlaceId, toPlaceId: id, workAt: 'FROM' as const };
    const back = end === 'FROM' ? Boolean(d?.fromHome && !d.home) : Boolean(d?.home && !d.fromHome);
    onChange({ ...ends, returnDay: out ? back : null, routeIds: d?.routeId ? [d.routeId] : [] });
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Working at" htmlFor="plan-work-at">
        <SearchableSelect
          id="plan-work-at"
          value={workPlaceId ?? ''}
          // A new place starts as a day with no travel; Travel changes that.
          onValueChange={(id) => onChange({ fromPlaceId: id || null, toPlaceId: id || null, workAt: null, returnDay: null, routeIds: [] })}
          options={placeOptions}
          placeholder={places.isLoading ? 'Loading places…' : 'Where they work that day'}
          searchPlaceholder="Search places"
        />
      </FormField>
      {(['FROM', 'TO'] as const).map((end) => (
        <FormField
          key={end}
          label={end === 'FROM' ? 'From' : 'To'}
          htmlFor={`plan-${end.toLowerCase()}`}
          {...(end === 'TO' && noRoute ? { hint: 'No route from here yet. Ask Admin to add one under Territory → Routes.' } : {})}
        >
          <SearchableSelect
            id={`plan-${end.toLowerCase()}`}
            value={(end === 'FROM' ? fromPlaceId : toPlaceId) ?? ''}
            disabled={!workPlaceId}
            onValueChange={(id) => pick(end, id)}
            options={endOptions}
            placeholder={!workPlaceId ? 'Choose where they work first' : destinations.isLoading ? 'Loading…' : 'Choose'}
            searchPlaceholder="Search places"
          />
        </FormField>
      ))}
      {chosen?.routeType === 'OUT_STATION' ? (
        chosen.canChangeReturnDay ? (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={Boolean(returnDay)}
              onChange={(e) => onChange({ fromPlaceId: fromPlaceId ?? null, toPlaceId: toPlaceId ?? null, workAt: workAt ?? null, returnDay: e.target.checked, routeIds: chosen.routeId ? [chosen.routeId] : [] })}
            />
            Return day
          </label>
        ) : (
          <p className="text-sm text-text-muted sm:col-span-2">Return day: {returnDay ? 'Yes' : 'No'}</p>
        )
      ) : null}
    </div>
  );
}
