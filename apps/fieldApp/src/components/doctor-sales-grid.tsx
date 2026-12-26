import { memo, useState } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees } from '@/lib/money';

import { ThemedText } from './themed-text';

export type GridProduct = { id: string; name: string; packSize: string | null; ptsPaise: number | null };
export type GridDoctor = { id: string; name: string; area: string; mrfLakhs: number | null; mine: boolean };

const CELL = 64;
const ROW = 78;

type RowProps = {
  doctor: GridDoctor;
  products: GridProduct[];
  /** Units as typed, by product. */
  units: Record<string, string> | undefined;
  /** The doctor's month in paise. */
  amountPaise: number;
  /** Products whose units a manager corrected, as `productId,productId`. */
  corrected: string;
  editable: boolean;
  nameWidth: number;
  scrollX: Animated.Value;
  onUnits: (doctorId: string, productId: string, text: string) => void;
  onDoctor: (doctorId: string) => void;
  onMrf: (doctorId: string) => void;
  onCorrected: (doctorId: string, productId: string) => void;
};

const Row = memo(function Row({ doctor, products, units, amountPaise, corrected, editable, nameWidth, scrollX, onUnits, onDoctor, onMrf, onCorrected }: RowProps) {
  const theme = useTheme();
  const changed = corrected ? corrected.split(',') : [];
  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      {/* Moved with the sideways scroll by the same amount, so it never leaves the left edge. */}
      <Animated.View style={[styles.name, { width: nameWidth, backgroundColor: theme.backgroundElement, borderRightColor: theme.border, transform: [{ translateX: scrollX }] }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`About ${doctor.name}`} onPress={() => onDoctor(doctor.id)}>
          <ThemedText type="smallBold" numberOfLines={1}>{doctor.name}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.small}>{doctor.area || '—'}</ThemedText>
          <ThemedText type="smallBold" themeColor="primary" numberOfLines={1}>{formatRupees(amountPaise)}</ThemedText>
        </Pressable>
        {doctor.mine ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`MRF of ${doctor.name}`} hitSlop={4} onPress={() => onMrf(doctor.id)}>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.small}>{`MRF ${doctor.mrfLakhs === null ? '—' : `${doctor.mrfLakhs} L`} ✎`}</ThemedText>
          </Pressable>
        ) : null}
      </Animated.View>
      {products.map((p) => {
        const value = units?.[p.id] ?? '';
        const border = changed.includes(p.id) ? theme.warning : value ? theme.primary : theme.border;
        return (
          <View key={p.id} style={styles.cell}>
            {editable ? (
              <TextInput
                accessibilityLabel={`${p.name} units for ${doctor.name}`}
                keyboardType="number-pad"
                maxLength={6}
                selectTextOnFocus
                value={value}
                onChangeText={(text) => onUnits(doctor.id, p.id, text.replace(/[^0-9]/g, ''))}
                style={[styles.input, { color: theme.text, borderColor: border, backgroundColor: theme.background }]}
              />
            ) : (
              <Pressable disabled={!changed.includes(p.id)} onPress={() => onCorrected(doctor.id, p.id)} style={[styles.input, styles.read, { borderColor: border }]}>
                <ThemedText type="small">{value || '–'}</ThemedText>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
});

type Props = Omit<RowProps, 'doctor' | 'units' | 'amountPaise' | 'corrected' | 'nameWidth' | 'scrollX'> & {
  doctors: GridDoctor[];
  units: Record<string, Record<string, string>>;
  amountOf: (doctorId: string) => number;
  correctedOf: (doctorId: string) => string;
};

/**
 * Doctor-wise units as a sheet: the doctor column stays at the left, only the product columns scroll sideways, and the product headings
 * stay on top while the doctors scroll up and down.
 */
export function DoctorSalesGrid({ doctors, units, amountOf, correctedOf, products, ...row }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const nameWidth = Math.min(170, Math.round(width * 0.42));
  const [scrollX] = useState(() => new Animated.Value(0));
  const [onScroll] = useState(() => Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }));
  return (
    <Animated.ScrollView horizontal bounces={false} overScrollMode="never" onScroll={onScroll} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" style={[styles.frame, { borderColor: theme.border }]}>
      <View style={{ width: nameWidth + products.length * CELL }}>
        <View style={[styles.head, { borderBottomColor: theme.border, backgroundColor: theme.backgroundSelected }]}>
          <Animated.View style={[styles.name, { width: nameWidth, backgroundColor: theme.backgroundSelected, borderRightColor: theme.border, transform: [{ translateX: scrollX }] }]}>
            <ThemedText type="smallBold">{`Doctor (${doctors.length})`}</ThemedText>
          </Animated.View>
          {products.map((p) => (
            <View key={p.id} style={styles.cell}>
              <ThemedText type="smallBold" numberOfLines={2} style={styles.title}>{p.name}</ThemedText>
              <ThemedText type="small" numberOfLines={1} themeColor={p.ptsPaise === null ? 'warning' : 'textSecondary'} style={styles.small}>{p.ptsPaise === null ? 'no PTS' : (p.packSize ?? '')}</ThemedText>
            </View>
          ))}
        </View>
        <FlatList
          style={styles.list}
          data={doctors}
          keyExtractor={(d) => d.id}
          nestedScrollEnabled
          removeClippedSubviews={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          getItemLayout={(_d, index) => ({ length: ROW, offset: ROW * index, index })}
          renderItem={({ item }) => <Row {...row} products={products} doctor={item} units={units[item.id]} amountPaise={amountOf(item.id)} corrected={correctedOf(item.id)} nameWidth={nameWidth} scrollX={scrollX} />}
        />
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: Spacing.two },
  list: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', height: ROW, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { alignSelf: 'stretch', justifyContent: 'center', paddingHorizontal: Spacing.two, borderRightWidth: 1, zIndex: 1 },
  cell: { width: CELL, alignItems: 'center', paddingHorizontal: Spacing.half },
  input: { width: CELL - 8, height: 44, borderWidth: 1, borderRadius: Spacing.two, textAlign: 'center', fontSize: 16, padding: 0 },
  read: { alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center', fontSize: 12, lineHeight: 15 },
  small: { fontSize: 11, lineHeight: 15 },
});
