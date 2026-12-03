import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

type Option<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  options: Option<T>[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Pills break onto new lines instead of scrolling sideways. */
  wrap?: boolean;
};

/** A single-choice row of pills (date, working type…). Scrolls sideways when there are many, or wraps. Pills keep their own height. */
export function ChoiceChips<T extends string>({ options, value, onChange, disabled, wrap }: Props<T>) {
  const theme = useTheme();
  return (
    <ScrollView horizontal={!wrap} scrollEnabled={!wrap} showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={[styles.row, wrap && styles.wrapped]}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ selected, disabled }}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              { borderColor: selected ? theme.primary : theme.border },
              selected && { backgroundColor: theme.primary },
              disabled && styles.disabled,
            ]}>
            <ThemedText type="small" themeColor={selected ? 'onPrimary' : 'text'}>
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: Spacing.two, paddingVertical: Spacing.one, alignItems: 'flex-start' },
  wrapped: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  disabled: { opacity: 0.5 },
});
