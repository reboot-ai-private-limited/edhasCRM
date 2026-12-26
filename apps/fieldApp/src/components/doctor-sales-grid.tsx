import { memo, use, useEffect, useRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { ScrollAreaContext } from '@/hooks/use-form-errors';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees } from '@/lib/money';

import { ThemedText } from './themed-text';

export type GridProduct = { id: string; name: string; packSize: string | null; ptsPaise: number | null };
export type GridDoctor = { id: string; name: string; area: string; mrfLakhs: number | null; mine: boolean };
export type GridItem = { kind: 'area'; id: string; area: string } | { kind: 'doctor'; doctor: GridDoctor };
export type GridCell = { doctorId: string; productId: string };

const CELL = 60;
const ROW = 62;
const BAR = 46;
const heightOf = (item: GridItem) => (item.kind === 'area' ? BAR : ROW);

/** The product headings: the table's top and again under every area, so they are never far from the figures. */
const Heads = memo(function Heads({ products }: { products: GridProduct[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.bar, { backgroundColor: theme.backgroundSelected, borderBottomColor: theme.border, width: products.length * CELL }]}>
      {products.map((p) => (
        <View key={p.id} style={styles.head}>
          <Text numberOfLines={2} style={[styles.headText, { color: theme.text }]}>{p.name}</Text>
          <Text numberOfLines={1} style={[styles.packText, { color: p.ptsPaise === null ? theme.warning : theme.textSecondary }]}>{p.ptsPaise === null ? 'no PTS' : (p.packSize ?? '')}</Text>
        </View>
      ))}
    </View>
  );
});

const NameCell = memo(function NameCell({ doctor, amountPaise, onDoctor, onMrf }: { doctor: GridDoctor; amountPaise: number; onDoctor: (id: string) => void; onMrf: (id: string) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.name, { borderBottomColor: theme.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`About ${doctor.name}`} onPress={() => onDoctor(doctor.id)}>
        <ThemedText type="smallBold" numberOfLines={1}>{doctor.name}</ThemedText>
        <ThemedText type="smallBold" themeColor="primary" numberOfLines={1}>{formatRupees(amountPaise)}</ThemedText>
      </Pressable>
      {doctor.mine ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`MRF of ${doctor.name}`} hitSlop={6} onPress={() => onMrf(doctor.id)}>
          <Text numberOfLines={1} style={[styles.packText, { color: theme.textSecondary }]}>{`MRF ${doctor.mrfLakhs === null ? '—' : `${doctor.mrfLakhs} L`} ✎`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

/**
 * One doctor's figures. The cells are plain text and the row is the only touchable: where it was touched says which product. That keeps
 * a long table light; typing happens in one shared box (see `DoctorSalesEditor`).
 */
const Cells = memo(function Cells({ doctorId, products, units, corrected, picked, onPick }: { doctorId: string; products: GridProduct[]; units: Record<string, string> | undefined; corrected: string; picked: number; onPick: (doctorId: string, index: number) => void }) {
  const theme = useTheme();
  const changed = corrected ? corrected.split(',') : [];
  return (
    <Pressable accessibilityLabel="Units" onPress={(e) => onPick(doctorId, Math.floor(e.nativeEvent.locationX / CELL))} style={[styles.cells, { width: products.length * CELL, borderBottomColor: theme.border }]}>
      <View pointerEvents="none" style={styles.cellsInner}>
        {products.map((p, i) => {
          const value = units?.[p.id] ?? '';
          return (
            <View key={p.id} style={[styles.cell, { borderRightColor: theme.border }, i === picked && { backgroundColor: theme.primary + '33', borderColor: theme.primary, borderWidth: 2 }]}>
              <Text style={[styles.value, { color: value ? theme.text : theme.textSecondary, fontWeight: value ? '700' : '400' }, changed.includes(p.id) && { color: theme.warning }]}>{value || '·'}</Text>
            </View>
          );
        })}
      </View>
    </Pressable>
  );
});

type Props = {
  items: GridItem[];
  products: GridProduct[];
  units: Record<string, Record<string, string>>;
  amounts: Record<string, number>;
  corrected: Record<string, string>;
  selected: GridCell | null;
  onPick: (doctorId: string, index: number) => void;
  onDoctor: (id: string) => void;
  onMrf: (id: string) => void;
};

/**
 * Doctor-wise units as a table that grows with the page. The doctor column is separate from the product columns, so it never moves; only
 * the product columns scroll sideways. A picked cell is scrolled into view, above the keyboard.
 */
export function DoctorSalesGrid({ items, products, units, amounts, corrected, selected, onPick, onDoctor, onMrf }: Props) {
  const theme = useTheme();
  const area = use(ScrollAreaContext);
  const { width, height } = useWindowDimensions();
  const nameWidth = Math.min(150, Math.round(width * 0.38));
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

  const picked = selected?.doctorId;
  const pickedProduct = selected?.productId;
  useEffect(() => {
    if (!picked || !pickedProduct) return;
    const column = products.findIndex((p) => p.id === pickedProduct);
    if (column >= 0) {
      const left = column * CELL;
      if (left < x.current.offset || left + CELL > x.current.offset + x.current.width) sideways.current?.scrollTo({ x: Math.max(0, left - CELL), animated: true });
    }
    // Once the keyboard is up, keep the row in the part of the screen it leaves free.
    const timer = setTimeout(() => {
      let rowTop = 0;
      for (const item of items) {
        if (item.kind === 'doctor' && item.doctor.id === picked) break;
        rowTop += heightOf(item);
      }
      const scroll = area?.ref.current;
      if (!scroll || !area) return;
      const offset = area.offset.current ?? 0;
      const free = height - keyboard.current - 330;
      const y = top.current + rowTop;
      if (y < offset + 10 || y + ROW > offset + free) scroll.scrollTo({ y: Math.max(0, y - 90), animated: true });
    }, 150);
    return () => clearTimeout(timer);
  }, [picked, pickedProduct, products, items, area, height]);

  const pickedIndex = pickedProduct ? products.findIndex((p) => p.id === pickedProduct) : -1;
  return (
    <View onLayout={(e) => (top.current = e.nativeEvent.layout.y)} style={[styles.table, { borderColor: theme.border }]}>
      <View style={{ width: nameWidth }}>
        {items.map((item) =>
          item.kind === 'area' ? (
            <View key={item.id} style={[styles.bar, styles.areaName, { backgroundColor: theme.backgroundSelected, borderBottomColor: theme.border }]}>
              <ThemedText type="smallBold" numberOfLines={2}>{item.area || 'No area'}</ThemedText>
            </View>
          ) : (
            <NameCell key={item.doctor.id} doctor={item.doctor} amountPaise={amounts[item.doctor.id] ?? 0} onDoctor={onDoctor} onMrf={onMrf} />
          ),
        )}
      </View>
      <ScrollView
        ref={sideways}
        horizontal
        nestedScrollEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator
        scrollEventThrottle={32}
        onScroll={(e) => (x.current.offset = e.nativeEvent.contentOffset.x)}
        onLayout={(e) => (x.current.width = e.nativeEvent.layout.width)}
        style={styles.flex}>
        <View style={{ width: products.length * CELL }}>
          {items.map((item) =>
            item.kind === 'area' ? (
              <Heads key={item.id} products={products} />
            ) : (
              <Cells key={item.doctor.id} doctorId={item.doctor.id} products={products} units={units[item.doctor.id]} corrected={corrected[item.doctor.id] ?? ''} picked={item.doctor.id === picked ? pickedIndex : -1} onPick={onPick} />
            ),
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  table: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: Spacing.two, overflow: 'hidden' },
  bar: { flexDirection: 'row', height: BAR, alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  areaName: { paddingHorizontal: Spacing.two },
  head: { width: CELL, alignItems: 'center', paddingHorizontal: 2 },
  headText: { fontSize: 12, lineHeight: 14, fontWeight: '700', textAlign: 'center' },
  packText: { fontSize: 11, lineHeight: 14, textAlign: 'center' },
  name: { height: ROW, justifyContent: 'center', paddingHorizontal: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  cells: { height: ROW, borderBottomWidth: StyleSheet.hairlineWidth },
  cellsInner: { flexDirection: 'row', flex: 1 },
  cell: { width: CELL, alignItems: 'center', justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth },
  value: { fontSize: 16 },
});
