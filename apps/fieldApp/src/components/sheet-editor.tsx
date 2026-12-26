import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

/**
 * The one box figures are typed in, pinned above the keyboard: what is being edited, the value, and ◀ ▶ to the neighbouring cell
 * (along the row, then the next row). The chosen cell is highlighted in the table.
 */
export function SheetEditor({ title, subtitle, value, onChange, onMove, onDone }: { title: string; subtitle: string; value: string; onChange: (text: string) => void; onMove: (step: -1 | 1) => void; onDone: () => void }) {
  const theme = useTheme();
  // Moving to another cell selects its number, so typing replaces it.
  const key = `${title}|${subtitle}`;
  const [at, setAt] = useState<{ key: string; selection: { start: number; end: number } | undefined }>({ key, selection: { start: 0, end: value.length } });
  if (at.key !== key) setAt({ key, selection: { start: 0, end: value.length } });
  const selection = at.key === key ? at.selection : { start: 0, end: value.length };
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
        autoFocus
        keyboardType="number-pad"
        maxLength={6}
        value={value}
        selection={selection}
        onSelectionChange={() => at.selection && setAt({ key, selection: undefined })}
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
