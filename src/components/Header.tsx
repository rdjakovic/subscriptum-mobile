import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, F } from '../theme';
import type { DataMode } from '../lib/api';

export function Header({
  noticeCount, mode, onBell, onAdd,
}: {
  noticeCount: number;
  mode: DataMode;
  onBell: () => void;
  onAdd: () => void;
}) {
  return (
    <View style={s.wrap}>
      <Text style={s.kicker}>A LEDGER OF RECURRING EXPENSES</Text>
      <View style={s.row}>
        <Text style={s.title}>
          Sub<Text style={s.titleItalic}>scriptum</Text>
          <Text style={{ color: C.vermillion }}>.</Text>
        </Text>
        <View style={s.actions}>
          <Pressable onPress={onBell} style={s.bell} accessibilityLabel={`Notifications (${noticeCount})`}>
            <Text style={s.bellGlyph}>🔔</Text>
            {noticeCount > 0 && (
              <View style={s.badge}><Text style={s.badgeText}>{noticeCount}</Text></View>
            )}
          </Pressable>
          <Pressable onPress={onAdd} style={s.add}>
            <Text style={s.addText}>+ NEW</Text>
          </Pressable>
        </View>
      </View>
      <Text style={[s.mode, { color: mode === 'neon' ? C.forest : C.gold }]}>
        {mode === 'neon' ? '● NEON POSTGRES' : '○ LOCAL — ON THIS DEVICE'}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderBottomWidth: 4, borderColor: C.ink, paddingBottom: 12, marginBottom: 16 },
  kicker: { fontFamily: F.mono, fontSize: 9, letterSpacing: 3, color: C.inkSoft },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  title: { fontFamily: F.displayBlack, fontSize: 34, color: C.ink },
  titleItalic: { fontFamily: F.displayLightItalic, fontSize: 34 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bell: { width: 42, height: 42, borderWidth: 2, borderColor: C.ink, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  bellGlyph: { fontSize: 16 },
  badge: {
    position: 'absolute', top: -7, right: -7, minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: C.vermillion, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  badgeText: { fontFamily: F.monoSemi, fontSize: 10, color: C.paper },
  add: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.ink, paddingHorizontal: 14, height: 42, justifyContent: 'center' },
  addText: { fontFamily: F.monoSemi, fontSize: 12, letterSpacing: 2, color: C.paper },
  mode: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 2, marginTop: 6 },
});
