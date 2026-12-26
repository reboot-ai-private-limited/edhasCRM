import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { routeTypeLabel } from '@/lib/planning';
import { destinationsOffline, listDestinations, listPlanPlaces, rememberPlaces, type Destination } from '@/lib/places';
import { useOnline } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import type { PlaceRow, TerritorySnapshot } from '@/types/sync';

import { OutletPicker } from './outlet-picker';
import { ThemedText } from './themed-text';

type Props = {
  fromPlaceId: string | null | undefined;
  toPlaceId: string | null | undefined;
  /** Which end the person works at (2026-12-04): `FROM` on a day that ends back home; null or absent: the To place. */
  workAt?: 'FROM' | 'TO' | null | undefined;
  /** The route the day goes along (none when there is no travel); the server checks it again on save. */
  onChange: (next: { fromPlaceId: string | null; toPlaceId: string | null; workAt: 'FROM' | 'TO' | null; routeIds: string[] }) => void;
  disabled?: boolean;
  /**
   * Where the lists come from. `own`: an MR's own plan, offline, from the cached places of their HQ. `server`: a manager's own plan (their
   * team's HQs too) or someone else's being edited (`userId`), looked up online.
   */
  source: { kind: 'own' } | { kind: 'server'; userId?: string };
  error?: string | undefined;
};

/** The Travel choices are `stay`, `from:<place>` (came from it) and `to:<place>` (going to it). */
const travelValue = (from: string | null | undefined, to: string | null | undefined, workAt: Props['workAt']): string | null => {
  if (!from || !to) return null;
  if (from === to) return 'stay';
  return workAt === 'FROM' ? `to:${to}` : `from:${from}`;
};

/**
 * A Tour Plan day's place and travel (decision 2026-12-04): **Working at** one place, then **Travel** — no travel, came from a place, or going
 * to one, among the places a route Admin typed reaches from where you work. The day is still saved as From → To (with the route between them)
 * plus which end is worked at, so pay and older apps read it as before; doctors, chemists and colleagues follow the place worked at.
 */
export function FromToField({ fromPlaceId, toPlaceId, workAt, onChange, disabled, source, error }: Props) {
  // The place worked at: To, or From on a day that ends back home. A new day has none until it is chosen.
  const workPlaceId = fromPlaceId && toPlaceId ? (workAt === 'FROM' && fromPlaceId !== toPlaceId ? fromPlaceId : toPlaceId) : null;
  const territory = useCachedSource<TerritorySnapshot>('territory');
  const online = useOnline();
  const serverUser = source.kind === 'server' ? (source.userId ?? '') : null;
  const [serverPlaces, setServerPlaces] = useState<PlaceRow[] | null>(null);
  // Keyed by the From it was loaded for, so a new From shows nothing until its own list arrives.
  const [loadedDest, setLoadedDest] = useState<{ from: string; list: Destination[] } | null>(null);
  const serverDest = loadedDest && loadedDest.from === workPlaceId ? loadedDest.list : null;
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (serverUser === null || !online) return;
    let alive = true;
    listPlanPlaces(serverUser || undefined)
      .then((p) => {
        if (!alive) return;
        rememberPlaces(p);
        setServerPlaces(p);
      })
      .catch(() => alive && setProblem('Couldn’t load the places. Try again when online.'));
    return () => {
      alive = false;
    };
  }, [serverUser, online]);

  useEffect(() => {
    if (serverUser === null || !workPlaceId || !online) return;
    let alive = true;
    listDestinations(workPlaceId, serverUser || undefined)
      .then((d) => {
        if (!alive) return;
        rememberPlaces(d.map((x) => x.place));
        setLoadedDest({ from: workPlaceId, list: d });
      })
      .catch(() => alive && setLoadedDest({ from: workPlaceId, list: [] }));
    return () => {
      alive = false;
    };
  }, [serverUser, workPlaceId, online]);

  const places = serverUser === null ? (territory.data?.places ?? []) : (serverPlaces ?? []);
  const destinations = serverUser === null ? (workPlaceId ? destinationsOffline(territory.data, workPlaceId) : []) : (serverDest ?? []);
  const loading = serverUser === null ? !territory.loaded : serverPlaces === null;
  const noRouteYet = Boolean(workPlaceId) && destinations.length <= 1 && (serverUser === null || serverDest !== null);

  return (
    <View style={styles.box}>
      <OutletPicker
        label="Working at"
        searchable
        value={workPlaceId}
        // A new place starts as a day with no travel; Travel below changes that.
        onChange={(id) => onChange({ fromPlaceId: id, toPlaceId: id, workAt: null, routeIds: [] })}
        options={places.map((p) => ({
          id: p.id,
          name: p.isHqTown ? `${p.name} (HQ town)` : p.name,
          subtitle: [p.hqName, routeTypeLabel(p.type)].filter(Boolean).join(' · '),
        }))}
        disabled={disabled}
        emptyText={
          loading
            ? 'Loading the places…'
            : serverUser === null
              ? 'Your HQ has no places yet. Ask Admin, or pull to sync.'
              : online
                ? 'No places found.'
                : 'Go online to see the places.'
        }
      />
      <OutletPicker
        label="Travel"
        value={travelValue(fromPlaceId, toPlaceId, workAt)}
        onChange={(id) => {
          if (!workPlaceId) return;
          if (id === 'stay') return onChange({ fromPlaceId: workPlaceId, toPlaceId: workPlaceId, workAt: null, routeIds: [] });
          const other = id.slice(id.indexOf(':') + 1);
          const routeId = destinations.find((x) => x.place.id === other)?.routeId;
          const routeIds = routeId ? [routeId] : [];
          // Came from `other`: the day ends where you work. Going to `other`: it starts where you work and you work there.
          if (id.startsWith('from:')) onChange({ fromPlaceId: other, toPlaceId: workPlaceId, workAt: 'TO', routeIds });
          else onChange({ fromPlaceId: workPlaceId, toPlaceId: other, workAt: 'FROM', routeIds });
        }}
        options={[
          ...destinations.filter((d) => d.stay).map((d) => ({ id: 'stay', name: 'No travel', subtitle: d.place.name })),
          ...destinations
            .filter((d) => !d.stay)
            .flatMap((d) => [
              { id: `from:${d.place.id}`, name: `Came from ${d.place.name}`, subtitle: routeTypeLabel(d.place.type) ?? '' },
              { id: `to:${d.place.id}`, name: `Going to ${d.place.name}`, subtitle: routeTypeLabel(d.place.type) ?? '' },
            ]),
        ]}
        disabled={disabled || !workPlaceId}
        emptyText={workPlaceId ? 'Loading…' : 'Choose where you work first.'}
      />
      {noRouteYet ? (
        <ThemedText type="small" themeColor="textSecondary">
          No route from here yet. Ask Admin to add one under Territory → Routes, or choose No travel.
        </ThemedText>
      ) : null}
      {error || problem ? (
        <ThemedText type="small" themeColor="danger">
          {error ?? problem}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ box: { gap: Spacing.two } });
