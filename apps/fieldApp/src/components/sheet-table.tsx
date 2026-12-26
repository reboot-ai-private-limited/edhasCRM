import { memo, use, useEffect, useRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ScrollAreaContext } from '@/hooks/use-form-errors';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

export type SheetColumn = { id: string; label: string; sub?: string };
/** `tone` colours the text: `danger` (below zero), `warning` (adjusted by a manager), `muted` (nothing there). */
export type SheetCell = { text: string; tone?: 'danger' | 'warning' | 'muted'; bold?: boolean };
export type SheetRow = { id: string; title: string; subtitle?: string; cells: SheetCell[]; alert?: boolean };
export type SheetPick = { rowId: string; column: number };

const COL = 80;
const ROW = 56;
const BAR = 46;
const HEAD_EVERY = 12;

const sameCells = (a: SheetCell[], b: SheetCell[]) => a.length === b.length && a.every((c, i) => c.text === b[i]!.text && c.tone === b[i]!.tone && c.bold === b[i]!.bold);

const Heads = memo(function Heads({ columns }: { columns: SheetColumn[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: theme.backgroundSelected, borderBottomColor: theme.border, width: columns.length * COL }]}>
      {columns.map((c) => (
        <View key={c.id} style={styles.head}>
          <Text numberOfLines={1} style={[styles.headText, { color: theme.text }]}>{c.label}</Text>
          {c.sub ? <Text numberOfLines={1} style={[styles.subText, { color: theme.textSecondary }]}>{c.sub}</Text> : null}
        </View>
      ))}
    </View>
  );
});

const Title = memo(function Title({ title, subtitle, alert, bold }: { title: string; subtitle?: string | undefined; alert?: boolean | undefined; bold?: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.name, { borderBottomColor: theme.border }, bold && { backgroundColor: theme.backgroundSelected }]}>
      <ThemedText type="smallBold" numberOfLines={2} style={alert ? { color: theme.danger } : undefined}>{title}</ThemedText>
      {subtitle ? <Text numberOfLines={1} style={[styles.subText, { color: theme.textSecondary }]}>{subtitle}</Text> : null}
    </View>
  );
});

/**
 * One row's figures. The cells are plain text and the row is the only touchable: where it was touched says which column. That keeps a
 * long table light; typing happens in one shared box (`SheetEditor`).
 */
const Cells = memo(
  function Cells({ rowId, cells, picked, total, onPick }: { rowId: string; cells: SheetCell[]; picked: number; total?: boolean; onPick: (rowId: string, column: number) => void }) {
    const theme = useTheme();
    return (
      <Pressable disabled={total} accessibilityLabel="Figures" onPress={(e) => onPick(rowId, Math.floor(e.nativeEvent.locationX / COL))} style={[styles.cells, { width: cells.length * COL, borderBottomColor: theme.border }, total && { backgroundColor: theme.backgroundSelected }]}>
        <View pointerEvents="none" style={styles.cellsInner}>
          {cells.map((c, i) => (
            <View key={i} style={[styles.cell, { borderRightColor: theme.border }, i === picked && { backgroundColor: theme.primary + '33', borderColor: theme.primary, borderWidth: 2 }]}>
              <Text numberOfLines={1} style={[styles.value, { color: c.tone === 'danger' ? theme.danger : c.tone === 'warning' ? theme.warning : c.tone === 'muted' ? theme.textSecondary : theme.text, fontWeight: c.bold ? '700' : '400' }]}>{c.text}</Text>
            </View>
          ))}
        </View>
      </Pressable>
    );
  },
  (a, b) => a.rowId === b.rowId && a.picked === b.picked && a.total === b.total && a.onPick === b.onPick && sameCells(a.cells, b.cells),
);

type Props = {
  columns: SheetColumn[];
  rows: SheetRow[];
  /** A closing line under the rows. */
  total?: { title: string; cells: SheetCell[] };
  selected: SheetPick | null;
  onPick: (rowId: string, column: number) => void;
};

/**
 * A table that grows with the page: the first column is separate from the figure columns, so it never moves, and only the figures scroll
 * sideways. The column headings repeat every few rows. A picked cell is scrolled into view, above the keyboard.
 */
export function SheetTable({ columns, rows, total, selected, onPick }: Props) {
  const theme = useTheme();
  const area = use(ScrollAreaContext);
  const { width, height } = useWindowDimensions();
  const nameWidth = Math.min(150, Math.round(width * 0.36));
  const sideways = useRef<ScrollView>(null);
  const x = useRef({ offset: 0, width: 0 });
  const top = useRef(0);
  const keyboard = useRef(0);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => (keyboard.current = e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => (keyboard.current = 0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const pickedRow = selected?.rowId;
  const pickedColumn = selected?.column ?? -1;
  useEffect(() => {
    if (!pickedRow || pickedColumn < 0) return;
    const left = pickedColumn * COL;
    if (left < x.current.offset || left + COL > x.current.offset + x.current.width) sideways.current?.scrollTo({ x: Math.max(0, left - COL), animated: true });
    // Once the keyboard is up, keep the row in the part of the screen it leaves free.
    const timer = setTimeout(() => {
      const index = rows.findIndex((r) => r.id === pickedRow);
      const scroll = area?.ref.current;
      if (index < 0 || !scroll || !area) return;
      const y = top.current + BAR + index * ROW + Math.floor(index / HEAD_EVERY) * BAR;
      const offset = area.offset.current ?? 0;
      if (y < offset + 10 || y + ROW > offset + (height - keyboard.current - 330)) scroll.scrollTo({ y: Math.max(0, y - 90), animated: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [pickedRow, pickedColumn, rows, area, height]);

  // The headings open the table and come back every few rows; both columns are laid out from the same list so the rows line up.
  const lines: ({ head: true; key: string } | { head: false; row: SheetRow })[] = [{ head: true, key: 'head:0' }];
  rows.forEach((row, i) => {
    if (i > 0 && i % HEAD_EVERY === 0) lines.push({ head: true, key: `head:${i}` });
    lines.push({ head: false, row });
  });
  return (
    <View onLayout={(e) => (top.current = e.nativeEvent.layout.y)} style={[styles.table, { borderColor: theme.border }]}>
      <View style={{ width: nameWidth }}>
        {lines.map((l) =>
          l.head ? (
            <View key={l.key} style={[styles.bar, styles.name, { backgroundColor: theme.backgroundSelected, borderBottomColor: theme.border }]} />
          ) : (
            <Title key={l.row.id} title={l.row.title} subtitle={l.row.subtitle} alert={l.row.alert} />
          ),
        )}
        {total ? <Title title={total.title} bold /> : null}
      </View>
      <ScrollView
        ref={sideways}
        horizontal
        nestedScrollEnabled
        bounces={false}
        overScrollMode="never"
        scrollEventThrottle={32}
        onScroll={(e) => (x.current.offset = e.nativeEvent.contentOffset.x)}
        onLayout={(e) => (x.current.width = e.nativeEvent.layout.width)}
        style={styles.flex}>
        <View style={{ width: columns.length * COL }}>
          {lines.map((l) =>
            l.head ? <Heads key={l.key} columns={columns} /> : <Cells key={l.row.id} rowId={l.row.id} cells={l.row.cells} picked={l.row.id === pickedRow ? pickedColumn : -1} onPick={onPick} />,
          )}
          {total ? <Cells rowId="total" cells={total.cells} picked={-1} total onPick={onPick} /> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  table: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: Spacing.two, overflow: 'hidden' },
  bar: { flexDirection: 'row', height: BAR, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  head: { width: COL, alignItems: 'center', paddingHorizontal: 2 },
  headText: { fontSize: 12, lineHeight: 15, fontWeight: '700', textAlign: 'center' },
  subText: { fontSize: 11, lineHeight: 14, textAlign: 'center' },
  name: { height: ROW, justifyContent: 'center', paddingHorizontal: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  cells: { height: ROW, borderBottomWidth: StyleSheet.hairlineWidth },
  cellsInner: { flexDirection: 'row', flex: 1 },
  cell: { width: COL, alignItems: 'center', justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth },
  value: { fontSize: 15 },
});
