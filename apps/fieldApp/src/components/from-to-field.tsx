import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { routeTypeLabel } from '@/lib/planning';
import { destinationsOffline, listDestinations, listPlanPlaces, rememberPlaces, type Destination } from '@/lib/places';
import { useOnline } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import type { ConfigSnapshot, PlaceRow, TerritorySnapshot } from '@/types/sync';

import { OutletPicker } from './outlet-picker';
import { ThemedText } from './themed-text';

type Props = {
  fromPlaceId: string | null | undefined;
  toPlaceId: string | null | undefined;
  /** Which end the person works at (2026-12-04): `FROM` on a day that ends back home; null or absent: the To place. */
  workAt?: 'FROM' | 'TO' | null | undefined;
  /** The "Return day" switch, on an Out-station route only (2026-12-07). */
  returnDay?: boolean | null | undefined;
  /** The route the day goes along (none when there is no travel); the server checks it again on save. */
  onChange: (next: { fromPlaceId: string | null; toPlaceId: string | null; workAt: 'FROM' | 'TO' | null; returnDay: boolean | null; routeIds: string[] }) => void;
  disabled?: boolean;
  /**
   * Where the lists come from. `own`: an MR's own plan, offline, from the cached places of their HQ. `server`: a manager's own plan (their
   * team's HQs too) or someone else's being edited (`userId`), looked up online.
   */
  source: { kind: 'own' } | { kind: 'server'; userId?: string };
  error?: string | undefined;
};

/**
 * A Tour Plan day's place and travel (decisions 2026-12-04 and 12-07): **Working at** one place, then **From** and **To**, one of which is
 * always that place (choosing another place in one sets the other to it; both the same = no travel). An Out-station route also says
 * **Return day**: Yes when it runs from away back home, switchable only while Admin allows it. Saved as From → To plus which end is worked
 * at, so doctors, chemists and colleagues follow the place worked at.
 */
export function FromToField({ fromPlaceId, toPlaceId, workAt, returnDay, onChange, disabled, source, error }: Props) {
  // The place worked at: To, or From on a day that ends back home. A new day has none until it is chosen.
  const workPlaceId = fromPlaceId && toPlaceId ? (workAt === 'FROM' && fromPlaceId !== toPlaceId ? fromPlaceId : toPlaceId) : null;
  const territory = useCachedSource<TerritorySnapshot>('territory');
  const config = useCachedSource<ConfigSnapshot>('config');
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
  // The other end of the day, when it travels.
  const otherPlaceId = fromPlaceId && toPlaceId && fromPlaceId !== toPlaceId ? (fromPlaceId === workPlaceId ? toPlaceId : fromPlaceId) : null;
  const chosen = otherPlaceId ? destinations.find((d) => !d.stay && d.place.id === otherPlaceId) : undefined;
  const canChange = serverUser === null ? config.data?.settings.RETURN_DAY_CAN_BE_CHANGED === 'true' : Boolean(chosen?.canChangeReturnDay);

  /** `end` is the field the person picked in; the other end becomes the place worked at. */
  const pick = (end: 'FROM' | 'TO', id: string) => {
    if (!workPlaceId) return;
    if (id === workPlaceId) return onChange({ fromPlaceId: workPlaceId, toPlaceId: workPlaceId, workAt: null, returnDay: null, routeIds: [] });
    const d = destinations.find((x) => x.place.id === id);
    const out = d?.routeType === 'OUT_STATION';
    const ends = end === 'FROM' ? { fromPlaceId: id, toPlaceId: workPlaceId, workAt: 'TO' as const } : { fromPlaceId: workPlaceId, toPlaceId: id, workAt: 'FROM' as const };
    // A return by default is a route from away that ends at home.
    const back = end === 'FROM' ? Boolean(d?.fromHome && !d.home) : Boolean(d?.home && !d.fromHome);
    onChange({ ...ends, returnDay: out ? back : null, routeIds: d?.routeId ? [d.routeId] : [] });
  };
  const ends = destinations.map((d) => ({ id: d.place.id, name: d.place.name, subtitle: d.stay ? 'Where you work' : (routeTypeLabel(d.routeType ?? d.place.type) ?? '') }));
  const loading = serverUser === null ? !territory.loaded : serverPlaces === null;
  const noRouteYet = Boolean(workPlaceId) && destinations.length <= 1 && (serverUser === null || serverDest !== null);

  return (
    <View style={styles.box}>
      <OutletPicker
        label="Working at"
        searchable
        value={workPlaceId}
        // A new place starts as a day with no travel; Travel below changes that.
        onChange={(id) => onChange({ fromPlaceId: id, toPlaceId: id, workAt: null, returnDay: null, routeIds: [] })}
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
      {(['FROM', 'TO'] as const).map((end) => (
        <OutletPicker
          key={end}
          label={end === 'FROM' ? 'From' : 'To'}
          value={(end === 'FROM' ? fromPlaceId : toPlaceId) ?? null}
          onChange={(id) => pick(end, id)}
          options={ends}
          disabled={disabled || !workPlaceId}
          emptyText={workPlaceId ? 'Loading…' : 'Choose where you work first.'}
        />
      ))}
      {chosen?.routeType === 'OUT_STATION' ? (
        <View style={styles.switchRow}>
          <ThemedText>{canChange ? 'Return day' : `Return day: ${returnDay ? 'Yes' : 'No'}`}</ThemedText>
          {canChange ? (
            <Switch
              accessibilityLabel="Return day"
              value={Boolean(returnDay)}
              disabled={disabled}
              onValueChange={(on) => onChange({ fromPlaceId: fromPlaceId ?? null, toPlaceId: toPlaceId ?? null, workAt: workAt ?? null, returnDay: on, routeIds: chosen.routeId ? [chosen.routeId] : [] })}
            />
          ) : null}
        </View>
      ) : null}
      {noRouteYet ? (
        <ThemedText type="small" themeColor="textSecondary">
          No route from here yet. Ask Admin to add one under Territory → Routes, or keep From and To the same.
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

const styles = StyleSheet.create({ box: { gap: Spacing.two }, switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } });
