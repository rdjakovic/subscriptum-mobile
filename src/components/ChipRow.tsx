import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { C, F } from '../theme';

/** Horizontally scrolling single-select chip row — the mobile stand-in for the web app's <select> filters. */
export function ChipRow<T extends string>({
  options, value, onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
      {options.map(o => (
        <Pressable
          key={o.value}
          onPress={() => onChange(o.value)}
          style={[s.chip, value === o.value && s.chipActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: value === o.value }}
        >
          <Text style={[s.chipText, value === o.value && s.chipTextActive]}>{o.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { gap: 6, alignItems: 'center' },
  chip: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, paddingHorizontal: 10, paddingVertical: 6 },
  chipActive: { backgroundColor: C.ink },
  chipText: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 1.5, color: C.inkSoft },
  chipTextActive: { color: C.paper },
});
