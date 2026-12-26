import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { dayWhere, placeName } from '@/lib/places';
import { useCachedSource } from '@/offline/cache';
import type { TerritorySnapshot } from '@/types/sync';

import { ThemedText } from './themed-text';

export type PlacedDay = Parameters<typeof dayWhere>[0];

/** The "Return day" chip of an Out-station day; nothing on other days. */
export function ReturnChip({ returnDay }: { returnDay: boolean | null | undefined }) {
  const theme = useTheme();
  if (returnDay == null) return null;
  return (
    <View style={[styles.chip, { backgroundColor: returnDay ? theme.primary : theme.backgroundElement }]}>
      <ThemedText type="small" style={[styles.chipText, { color: returnDay ? theme.background : theme.textSecondary }]}>
        {returnDay ? 'Return day' : 'Not a return'}
      </ThemedText>
    </View>
  );
}

/**
 * Where a day goes (2026-12-07): "A → B" with the place worked at marked and named under it, or the one place. Renders nothing for a day
 * without places, so the caller shows its routes instead (`dayWhere` is null for the same days).
 */
export function PlanPlace({ day, chip = true }: { day: PlacedDay; chip?: boolean }) {
  const territory = useCachedSource<TerritorySnapshot>('territory');
  const where = dayWhere(day, territory.data);
  if (!where) return null;
  if (day.fromPlaceId === day.toPlaceId) return <ThemedText type="smallBold">{where}</ThemedText>;
  const from = placeName(day.fromPlaceId, territory.data) ?? 'Start';
  const to = placeName(day.toPlaceId, territory.data) ?? '';
  const atFrom = day.workAt === 'FROM';
  const end = (name: string, worked: boolean) => (
    <ThemedText type={worked ? 'smallBold' : 'small'} themeColor={worked ? 'primary' : 'text'}>
      {name}
    </ThemedText>
  );
  return (
    <View>
      <ThemedText type="small">
        {end(from, atFrom)}
        {' → '}
        {end(to, !atFrom)}
      </ThemedText>
      <ThemedText type="small" themeColor="primary">{`Working at ${atFrom ? from : to}`}</ThemedText>
      {chip ? <ReturnChip returnDay={day.returnDay} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 1, paddingHorizontal: 6 },
  chipText: { fontSize: 10, lineHeight: 14, fontWeight: 600 },
});
