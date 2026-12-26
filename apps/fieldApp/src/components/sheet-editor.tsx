import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

/**
 * The one box figures are typed in, pinned above the keyboard: what is being edited, the value, and ◀ ▶ to the neighbouring cell
 * (along the row, then the next row). The chosen cell is highlighted in the table.
 */
export function SheetEditor({ cell, title, subtitle, value, onChange, onMove, onDone }: { /** Which cell this is: the number is selected again only when it changes, never while typing. */ cell: string; title: string; subtitle: string; value: string; onChange: (text: string) => void; onMove: (step: -1 | 1) => void; onDone: () => void }) {
  const theme = useTheme();
  const input = useRef<TextInput>(null);
  // Moving to another cell selects its number, so typing replaces it. Only then: the selection is never held, so a second digit adds to the first.
  const length = useRef(value.length);
  useEffect(() => {
    length.current = value.length;
  });
  useEffect(() => {
    const timer = setTimeout(() => input.current?.setSelection(0, length.current), 40);
    return () => clearTimeout(timer);
  }, [cell]);
  return (
    <View style={[styles.bar, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
      <View style={styles.label}>
        <ThemedText type="smallBold" numberOfLines={1}>{title}</ThemedText>
        <Text style={[styles.sub, { color: theme.textSecondary }]}>{subtitle}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous cell" hitSlop={6} onPress={() => onMove(-1)} style={[styles.step, { borderColor: theme.border }]}>
        <Text style={[styles.stepText, { color: theme.primary }]}>◀</Text>
      </Pressable>
      <TextInput
        accessibilityLabel="Units"
        ref={input}
        autoFocus
        keyboardType="number-pad"
        maxLength={6}
        value={value}
        onChangeText={(t) => onChange(t.replace(/[^0-9]/g, ''))}
        style={[styles.input, { color: theme.text, borderColor: theme.primary, backgroundColor: theme.background }]}
      />
      <Pressable accessibilityRole="button" accessibilityLabel="Next cell" hitSlop={6} onPress={() => onMove(1)} style={[styles.step, { borderColor: theme.border }]}>
        <Text style={[styles.stepText, { color: theme.primary }]}>▶</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Done" hitSlop={6} onPress={onDone}>
        <ThemedText type="smallBold" themeColor="primary">Done</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Spacing.two, padding: Spacing.two },
  label: { flex: 1 },
  sub: { fontSize: 11, lineHeight: 14 },
  step: { width: 38, height: 40, borderWidth: 1, borderRadius: Spacing.two, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 16 },
  input: { width: 76, height: 44, borderWidth: 2, borderRadius: Spacing.two, textAlign: 'center', fontSize: 18, padding: 0 },
});
