import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { isTripDay, workingTypeLabel, workPlaceOf, type PlanDay } from '@/lib/planning';
import { OFF_COLORS, typeColors } from '@/lib/plan-style';
import type { Colleague } from '@/offline/colleagues';
import { prettyDay, weekdayName } from '@/offline/day';

import { ThemedText } from './themed-text';
import { dayWhere, placeName } from '@/lib/places';
import { useCachedSource } from '@/offline/cache';
import type { TerritorySnapshot } from '@/types/sync';

const LOCK: SymbolViewProps['name'] = { ios: 'lock.fill', android: 'lock', web: 'lock' } as SymbolViewProps['name'];
const PENCIL: SymbolViewProps['name'] = { ios: 'pencil', android: 'edit', web: 'edit' } as SymbolViewProps['name'];

type Props = {
  date: string;
  entry: PlanDay | undefined;
  off: boolean;
  /** What a locked day is called ("Weekly off", "Holiday · Durga Puja"); defaults to "Weekly off". */
  offLabel?: string;
  /** The plan can be edited, so a working day can be tapped. */
  editable: boolean;
  /** Already worked, or its Daily Plan has gone to approval: shown as such and can't be changed. */
  locked?: boolean;
  /** Can be tapped although the plan can't be edited (to ask for leave on it, or to say why a leave day is locked). */
  pressable?: boolean;
  names: { routes: Map<string, string>; colleagues: Map<string, Colleague> };
  onPress: () => void;
};

/** One day of the month: a coloured date block, the type, where, and who with. */
export function PlanDayCard({ date, entry, off, offLabel, editable, locked, pressable, names, onPress }: Props) {
  const theme = useTheme();
  const colors = off ? OFF_COLORS : entry ? typeColors(entry.workingType) : null;

  const territory = useCachedSource<TerritorySnapshot>('territory');
  // A day planned From → To (2026-11-26) is titled by where it goes; an older one by its routes.
  // The return flag has its own chip below, so the place line leaves it out.
  const where = entry ? dayWhere({ ...entry, returnDay: null }, territory.data) : null;
  // A travelling day marks the end worked at (2026-12-07).
  const travels = Boolean(where && entry?.fromPlaceId !== entry?.toPlaceId && !off);
  const workPlaceId = travels && entry ? workPlaceOf(entry) : null;
  const ends = workPlaceId && entry ? [entry.fromPlaceId!, entry.toPlaceId!].map((id) => ({ id, name: placeName(id, territory.data) ?? 'Start' })) : null;
  const workName = ends?.find((e) => e.id === workPlaceId)?.name;
  const returnDay = entry && !off ? entry.returnDay : null;
  const routes = entry ? (where ? [where] : entry.routeIds.map((id) => names.routes.get(id) ?? 'Route')) : [];
  const people = entry ? entry.workWith.map((id) => names.colleagues.get(id)?.name ?? 'Colleague') : [];
  const title = off
    ? (offLabel ?? 'Weekly off')
    : entry
      ? routes.length > 0
        ? routes.join(', ')
        : (entry.remarks ?? workingTypeLabel(entry.workingType))
      : editable
        ? 'Tap to plan'
        : 'Not planned';
  const subtitle = off
    ? 'No activity planned'
    : entry
      ? [locked ? 'Locked: already worked or sent' : null, people.length > 0 ? `With ${people.join(', ')}` : null, routes.length > 0 ? entry.remarks : null].filter(Boolean).join(' · ')
      : locked
        ? 'Locked'
        : null;

  // A locked day stays pressable so a tap can say why it can't change.
  const tappable = ((editable || locked) && !off) || Boolean(pressable);
  return (
    <Pressable
      disabled={!tappable}
      accessibilityRole="button"
      accessibilityLabel={`${date}, ${title}${workName ? `, working at ${workName}` : ''}${returnDay ? ', return day' : ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.background, borderColor: theme.border },
        off && styles.off,
        pressed && styles.pressed,
        locked && !off && styles.lockedCard,
      ]}>
      <View style={[styles.date, { backgroundColor: colors ? colors.bg : theme.backgroundElement }]}>
        <ThemedText type="smallBold" style={[styles.dayNum, { color: colors ? colors.solid : theme.textSecondary }]}>
          {Number(date.slice(8))}
        </ThemedText>
        <ThemedText type="small" style={[styles.dayName, { color: colors ? colors.solid : theme.textSecondary }]}>
          {weekdayName(date).toUpperCase()}
        </ThemedText>
      </View>
      <View style={styles.text}>
        <View style={styles.badges}>
        {entry && !off && colors ? (
          <View style={[styles.badge, { backgroundColor: colors.bg }]}>
            <View style={[styles.badgeDot, { backgroundColor: colors.solid }]} />
            <ThemedText type="small" style={[styles.badgeText, { color: colors.solid }]}>
              {workingTypeLabel(entry.workingType)}
            </ThemedText>
          </View>
        ) : null}
        {returnDay != null ? (
          <View style={[styles.badge, { backgroundColor: returnDay ? theme.primary : theme.backgroundElement }]}>
            <ThemedText type="small" style={[styles.badgeText, { color: returnDay ? theme.background : theme.textSecondary }]}>
              {returnDay ? 'Return day' : 'Not a return'}
            </ThemedText>
          </View>
        ) : null}
        </View>
        {entry && !off && (isTripDay(entry.dayKind) || entry.returnDate) ? (
          <ThemedText type="small" themeColor="primary" numberOfLines={1}>
            {/* What the day earns once its report is approved (monthlyplan.md rule 17); the amounts come with the report. */}
            {entry.dayKind === 'STAY'
              ? 'Trip · stay day · out-station DA, no TA'
              : entry.dayKind === 'TRANSIT'
                ? 'Trip · return day · TA + ex-station DA'
                : `Trip · returns ${prettyDay(entry.returnDate!)} · TA + out-station DA`}
          </ThemedText>
        ) : null}
        <ThemedText type="smallBold" themeColor={entry ? 'text' : 'textSecondary'} numberOfLines={2}>
          {ends
            ? ends.map((e, i) => (
                <ThemedText key={e.id} type="small">
                  {i > 0 ? ' → ' : ''}
                  <ThemedText type={e.id === workPlaceId ? 'smallBold' : 'small'} themeColor={e.id === workPlaceId ? 'primary' : 'text'}>
                    {e.name}
                  </ThemedText>
                </ThemedText>
              ))
            : title}
        </ThemedText>
        {workName ? (
          <ThemedText type="small" themeColor="primary" numberOfLines={1} style={styles.subtitle}>
            {`Working at ${workName}`}
          </ThemedText>
        ) : null}
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={2} style={styles.subtitle}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {tappable ? (
        <View style={[styles.edit, { borderColor: theme.border }]}>
          <SymbolView name={locked ? LOCK : PENCIL} size={14} tintColor={theme.textSecondary} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: Spacing.two,
  },
  off: { opacity: 0.6 },
  pressed: { opacity: 0.75 },
  lockedCard: { opacity: 0.8 },
  date: { width: 38, height: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dayNum: { fontSize: 15, lineHeight: 18 },
  dayName: { fontSize: 9, lineHeight: 11, fontWeight: 600 },
  text: { flex: 1, gap: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, borderRadius: 999, paddingVertical: 1, paddingHorizontal: 6 },
  badgeDot: { width: 5, height: 5, borderRadius: 3 },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: 600 },
  subtitle: { fontSize: 12, lineHeight: 15 },
  edit: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
