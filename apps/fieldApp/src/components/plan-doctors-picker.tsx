import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { usePlaces } from '@/hooks/use-places';
import { Spacing } from '@/constants/theme';
import { useCallDoctors } from '@/hooks/use-call-doctors';
import { useTheme } from '@/hooks/use-theme';
import { refreshNow } from '@/offline';
import { useCachedSource } from '@/offline/cache';
import type { FieldMasterDataSnapshot } from '@/types/sync';

import { DoctorAvatar } from './doctor-avatar';
import { OutletPicker, type OutletOption } from './outlet-picker';
import { TextField } from './text-field';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';
import { CollapsibleSection, Pill, sym } from './ui-cards';

/** The MR's tick list gets a search box from this many doctors (2026-12-08). */
const SEARCH_FROM = 6;

type Props = {
  /** The plan's routes: only the MR's doctors on these can be picked. A manager's picks are limited to them too when `limitToRoutes` is set (2026-11-17). */
  routeIds: string[];
  /** The day's To place (2026-11-26): when set, the doctors offered are the ones at it, not on `routeIds`. */
  toPlaceId?: string | null | undefined;
  /** A manager's plan is route first: offer only doctors on `routeIds`, and, when the server's list is known, only those on it. */
  limitToRoutes?: boolean;
  onlyIds?: Set<string> | undefined;
  /** Doctors the MR chose. */
  picked: string[];
  onChange: (doctorIds: string[]) => void;
  disabled?: boolean;
  /** Only list who is on the plan (the plan is submitted or approved). */
  readOnly?: boolean;
  /**
   * Why a doctor can't be visited on the plan's day (the days between visits, dcr.md rule 11), or `null`. Such a doctor is
   * greyed out and can't be ticked; one already ticked can still be unticked.
   */
  tooSoon?: (doctorId: string) => { short: string } | null;
  /** Doctors already called on the plan's day (2026-11-28): left off the list, named in one line under it. The plan itself keeps them. */
  calledIds?: Set<string>;
};

/**
 * The doctors to call on a Field Work day. Doctors come from the cached Field Master Data (the MR's own, assigned to them),
 * so the list works offline; saving it needs a connection like the rest of the plan.
 *
 * A manager picks their own doctors or anyone's in their downline, but (2026-11-17, dailyplan.md §1b) only those on the day's chosen routes.
 * That list can be long, so it opens as a search (by doctor or MR), and what is picked shows below as rows that can be unticked.
 */
export function PlanDoctorsPicker({ routeIds, toPlaceId, limitToRoutes, onlyIds, picked, onChange, disabled, readOnly, tooSoon, calledIds }: Props) {
  const theme = useTheme();
  const master = useCachedSource<FieldMasterDataSnapshot>('fieldMasterData');
  const { isManager, doctors: callDoctors, byId: callDoctorById } = useCallDoctors();
  const { whereOf } = usePlaces();
  const [search, setSearch] = useState('');
  // A doctor or chemist approved a moment ago must be pickable now, not at the next 15-minute pull. Offline keeps the saved list.
  useEffect(() => {
    void refreshNow();
  }, []);

  const { pickRows, options } = useMemo(() => {
    // Where the day works decides its doctors: its working place (To, or From on a day that ends back home), or for an older day its routes.
    const onDay = (d: { routeId: string; placeId?: string | undefined }) => (toPlaceId ? d.placeId === toPlaceId : routeIds.includes(d.routeId));
    const doctors = master.data?.doctors ?? [];
    const row = (id: string) => {
      const d = callDoctorById.get(id);
      return {
        id,
        // The team list may not have reached the phone yet, so for a manager a missing doctor isn't "no longer yours".
        name: d?.name ?? (isManager ? 'Team member’s doctor' : 'Doctor (no longer yours)'),
        photoUrl: d?.photoUrl ?? null,
        sub: d ? [d.mrLabel, d.specialty, whereOf(d)].filter(Boolean).join(' · ') : '',
      };
    };
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    if (isManager) {
      const onDayRoute = (d: { routeId: string; placeId?: string | undefined }) => (onDay(d) ? 0 : 1);
      const options: OutletOption[] = callDoctors
        .filter((d) => (!limitToRoutes || (onDay(d) && (!onlyIds || onlyIds.has(d.id)))))
        .sort((a, b) => onDayRoute(a) - onDayRoute(b) || byName(a, b))
        .map((d) => {
          const soon = tooSoon?.(d.id) ?? null;
          return {
            id: d.id,
            name: d.name,
            photoUrl: d.photoUrl ?? null,
            disabled: soon !== null,
            subtitle: [soon?.short, d.mrLabel ?? 'Your doctor', d.specialty].filter(Boolean).join(' · '),
          };
        });
      return { options, pickRows: picked.map(row).sort(byName) };
    }
    // A locked plan lists the doctors on it, whoever and wherever they are: the filter below is for choosing, not for showing.
    if (readOnly) return { options: [], pickRows: picked.map(row).sort(byName) };
    const onRoutes = doctors
      .filter((d) => onDay(d))
      .map((d) => row(d.id))
      .sort(byName);
    const known = new Set(doctors.map((d) => d.id));
    const others = picked
      .filter((id) => !known.has(id))
      .map((id) => ({ id, name: 'Team member’s doctor', photoUrl: null, sub: 'From the people you work with' }));
    return { options: [], pickRows: [...onRoutes, ...others] };
  }, [master.data, routeIds, toPlaceId, limitToRoutes, onlyIds, picked, readOnly, isManager, callDoctors, callDoctorById, tooSoon, whereOf]);

  if (readOnly && pickRows.length === 0) return null;

  // Called already: off the list. The ticked ones are named below, so they don't seem lost.
  const called = (id: string) => calledIds?.has(id) ?? false;
  const uncalled = pickRows.filter((r) => !called(r.id));
  // Searching only hides rows: what is ticked stays ticked. A manager searches inside "Add doctors" instead.
  const searchable = !isManager && !readOnly && uncalled.length >= SEARCH_FROM;
  const needle = searchable ? search.trim().toLowerCase() : '';
  const shownPicks = needle ? uncalled.filter((r) => `${r.name} ${r.sub}`.toLowerCase().includes(needle)) : uncalled;
  const calledRows = pickRows.filter((r) => picked.includes(r.id)).filter((r) => called(r.id));

  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);

  // A day that is sent or approved: what is still to call, and what is already called today (from this phone's own call records), each folding away.
  if (readOnly) {
    const plainRow = (r: { id: string; name: string; photoUrl: string | null; sub: string }, done?: boolean) => (
      <ThemedView key={r.id} type="backgroundElement" style={styles.row}>
        <DoctorAvatar name={r.name} photoUrl={r.photoUrl} size={36} />
        <ThemedView type="backgroundElement" style={styles.text}>
          <ThemedText type="smallBold">{r.name}</ThemedText>
          {r.sub ? <ThemedText type="small" themeColor="textSecondary">{r.sub}</ThemedText> : null}
        </ThemedView>
        {done ? <Pill text="Called" accent="green" /> : null}
      </ThemedView>
    );
    return (
      <View style={styles.list}>
        <CollapsibleSection icon={sym('stethoscope', 'medical_services')} accent="blue" title="To call" count={uncalled.length} defaultOpen>
          {uncalled.map((r) => plainRow(r))}
          {uncalled.length === 0 ? <ThemedText type="small" themeColor="textSecondary">{calledRows.length > 0 ? 'Every doctor on the plan is called.' : 'No doctor is on the plan.'}</ThemedText> : null}
        </CollapsibleSection>
        {calledRows.length > 0 ? (
          <CollapsibleSection icon={sym('checkmark.circle', 'check_circle')} accent="green" title="Called today" count={calledRows.length} summary={calledRows.map((r) => r.name).join(', ')}>
            {calledRows.map((r) => plainRow(r, true))}
          </CollapsibleSection>
        ) : null}
      </View>
    );
  }

  // Its own column with a gap: inside a wrapper (such as a form field) the rows would otherwise sit flush against each other.
  return (
    <View style={styles.list}>
      <ThemedText type="smallBold">Doctors to call</ThemedText>

      {isManager && !readOnly ? (
        <OutletPicker
          label="Add doctors"
          multiple
          searchable
          avatars
          options={options}
          values={picked}
          onChangeValues={onChange}
          disabled={disabled}
          searchPlaceholder="Search doctor or MR"
          emptyText="No doctors yet. Connect to the internet so your team’s doctors can load."
        />
      ) : null}

      {!isManager && routeIds.length === 0 && !toPlaceId && !readOnly ? (
        <ThemedText type="small" themeColor="textSecondary">Pick a route to choose its doctors.</ThemedText>
      ) : null}
      {!isManager && (routeIds.length > 0 || toPlaceId) && pickRows.length === 0 && !readOnly ? (
        <ThemedText type="small" themeColor="textSecondary">
          {master.loaded ? (toPlaceId ? 'No doctors are assigned to you at the place this day works at.' : 'No doctors are assigned to you on these routes.') : 'Loading your doctors…'}
        </ThemedText>
      ) : null}

      {searchable ? (
        <>
          <TextField label="Search a doctor" value={search} onChangeText={setSearch} placeholder="Name, specialty or area" autoCapitalize="none" autoCorrect={false} />
          <ThemedText type="small" themeColor="textSecondary">
            {`${uncalled.filter((r) => picked.includes(r.id)).length} picked${needle && shownPicks.length === 0 ? ' · No doctor matches' : ''}`}
          </ThemedText>
        </>
      ) : null}

      {shownPicks.map((r) => {
        const selected = picked.includes(r.id);
        const soon = tooSoon?.(r.id) ?? null;
        // Too soon after a visit: can't be ticked, but a tick already there can be taken off.
        const locked = disabled || (soon !== null && !selected);
        const sub = [soon?.short, r.sub].filter(Boolean).join(' · ');
        if (readOnly) {
          return (
            <ThemedView key={r.id} type="backgroundElement" style={styles.row}>
              <DoctorAvatar name={r.name} photoUrl={r.photoUrl} size={36} />
              <ThemedView type="backgroundElement" style={styles.text}>
                <ThemedText type="smallBold">{r.name}</ThemedText>
                {r.sub ? <ThemedText type="small" themeColor="textSecondary">{r.sub}</ThemedText> : null}
              </ThemedView>
            </ThemedView>
          );
        }
        return (
          <Pressable
            key={r.id}
            disabled={locked}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected, disabled: locked }}
            onPress={() => toggle(r.id)}>
            <ThemedView
              type="backgroundElement"
              style={[styles.row, selected && { borderColor: soon ? theme.danger : theme.primary }, (locked || soon) && styles.disabled]}>
              <ThemedView type={selected ? 'primary' : 'backgroundSelected'} style={styles.box}>
                <ThemedText type="small" themeColor="onPrimary">{selected ? '✓' : ''}</ThemedText>
              </ThemedView>
              <DoctorAvatar name={r.name} photoUrl={r.photoUrl} size={36} />
              <ThemedView type="backgroundElement" style={styles.text}>
                <ThemedText type="smallBold">{r.name}</ThemedText>
                {sub ? <ThemedText type="small" themeColor="textSecondary">{sub}</ThemedText> : null}
              </ThemedView>
            </ThemedView>
          </Pressable>
        );
      })}
      {calledRows.length > 0 ? (
        <CollapsibleSection icon={sym('checkmark.circle', 'check_circle')} accent="green" title="Called today" count={calledRows.length} summary={calledRows.map((r) => r.name).join(', ')}>
          {calledRows.map((r) => (
            <ThemedView key={r.id} type="backgroundElement" style={styles.row}>
              <DoctorAvatar name={r.name} photoUrl={r.photoUrl} size={36} />
              <ThemedView type="backgroundElement" style={styles.text}>
                <ThemedText type="smallBold">{r.name}</ThemedText>
                {r.sub ? <ThemedText type="small" themeColor="textSecondary">{r.sub}</ThemedText> : null}
              </ThemedView>
              <Pill text="Called" accent="green" />
            </ThemedView>
          ))}
        </CollapsibleSection>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  disabled: { opacity: 0.6 },
  box: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
});
