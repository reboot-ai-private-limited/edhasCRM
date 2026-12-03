import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { OFF_COLORS } from '@/lib/plan-style';
import { addDays, addMonths, datesInMonth, monthOf, prettyDay, prettyMonth, weekdayOf } from '@/offline/day';

import { Notice } from './notice';
import { ThemedText } from './themed-text';

type Props = {
  /** First and last day chosen (`YYYY-MM-DD`); the same day for a one-day range. */
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  /** Earliest and latest day that can be picked. With both in one month there are no month arrows. */
  min?: string | undefined;
  max?: string | undefined;
  /** The first day is already chosen (a day was tapped to get here), so the next tap picks the last day. */
  startPicked?: boolean;
  /** Days that already have a leave: greyed, and a range can't run over one. */
  taken?: ReadonlySet<string>;
  /** A weekly off or holiday: marked, allowed inside a range, not counted. */
  isOff?: (date: string) => boolean;
  /** Days of this leave type still left; a longer range is warned about (the server decides). */
  available?: number | undefined;
  disabled?: boolean;
};

const HEADS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** A month grid where one tap picks the first day and the next the last; any further tap starts again. No library. */
export function RangeCalendar({ start, end, onChange, min, max, startPicked, taken, isOff, available, disabled }: Props) {
  const theme = useTheme();
  const [shown, setShown] = useState(monthOf(start));
  const [wantsEnd, setWantsEnd] = useState(Boolean(startPicked));

  const days = datesInMonth(shown);
  const lead = days.length > 0 ? (weekdayOf(days[0]!) + 6) % 7 : 0;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const prevOk = min === undefined || addMonths(shown, -1) >= monthOf(min);
  const nextOk = max === undefined || addMonths(shown, 1) <= monthOf(max);

  const between: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) between.push(d);
  const count = between.filter((d) => !isOff?.(d)).length;
  const jumpsLeave = (from: string, to: string) => [...(taken ?? [])].some((d) => d >= from && d <= to);

  const tap = (d: string) => {
    if (wantsEnd && d >= start && !jumpsLeave(start, d)) {
      onChange(start, d);
      setWantsEnd(false);
    } else {
      onChange(d, d);
      setWantsEnd(true);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.panel, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={styles.monthRow}>
          {prevOk || nextOk ? (
            <Pressable accessibilityLabel="Earlier month" disabled={disabled || !prevOk} onPress={() => setShown(addMonths(shown, -1))} style={[styles.step, !prevOk && styles.dim]}>
              <ThemedText type="subtitle">‹</ThemedText>
            </Pressable>
          ) : null}
          <ThemedText type="smallBold" style={styles.title}>{prettyMonth(shown)}</ThemedText>
          {prevOk || nextOk ? (
            <Pressable accessibilityLabel="Later month" disabled={disabled || !nextOk} onPress={() => setShown(addMonths(shown, 1))} style={[styles.step, !nextOk && styles.dim]}>
              <ThemedText type="subtitle">›</ThemedText>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.week}>
          {HEADS.map((h, i) => (
            <View key={i} style={styles.cellBox}>
              <ThemedText type="small" themeColor="textSecondary">{h}</ThemedText>
            </View>
          ))}
        </View>
        {weeks.map((week, w) => (
          <View key={w} style={styles.week}>
            {week.map((d, i) => {
              if (!d) return <View key={i} style={styles.cellBox} />;
              const blocked = (min !== undefined && d < min) || (max !== undefined && d > max) || Boolean(taken?.has(d));
              const inRange = d >= start && d <= end;
              const edge = d === start || d === end;
              const off = Boolean(isOff?.(d));
              return (
                <View key={i} style={[styles.cellBox, inRange && start !== end && { backgroundColor: theme.backgroundElement }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${prettyDay(d)}${taken?.has(d) ? ', already on leave' : off ? ', day off' : ''}`}
                    accessibilityState={{ selected: inRange, disabled: disabled || blocked }}
                    disabled={disabled || blocked}
                    onPress={() => tap(d)}
                    style={[styles.cell, off && { backgroundColor: OFF_COLORS.bg }, edge && { backgroundColor: theme.primary }, blocked && styles.dim]}>
                    <ThemedText type={inRange ? 'smallBold' : 'small'} themeColor={edge ? 'onPrimary' : off ? 'textSecondary' : 'text'}>
                      {Number(d.slice(8))}
                    </ThemedText>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ))}
      </View>
      <ThemedText type="smallBold">
        {`${start === end ? prettyDay(start) : `${prettyDay(start)} – ${prettyDay(end)}`} · ${count} day${count === 1 ? '' : 's'} of leave`}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {wantsEnd ? 'Tap the last day, or send for this one day.' : 'Tap a day to choose again.'} Weekly offs and holidays aren’t counted.
      </ThemedText>
      {available !== undefined && count > available ? <Notice tone="warning">{`Only ${available} day${available === 1 ? '' : 's'} left of this leave type.`}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.one },
  panel: { borderWidth: 1, borderRadius: Spacing.three, padding: Spacing.two, gap: 2 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  title: { flex: 1, textAlign: 'center' },
  step: { width: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  cellBox: { flex: 1, alignItems: 'center', paddingVertical: 2 },
  cell: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.3 },
});
