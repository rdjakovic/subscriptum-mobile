import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, F } from '../theme';
import type { AppNotification } from '../store/notifications';
import { useNotificationStore } from '../store/notifications';

const KIND: Record<AppNotification['kind'], { text: string; color: string }> = {
  overdue: { text: 'OVERDUE', color: C.vermillionDeep },
  renewal: { text: 'RENEWAL', color: C.vermillion },
  trial: { text: 'TRIAL', color: C.forest },
  promo: { text: 'PROMO', color: C.gold },
  ending: { text: 'ENDING', color: C.gold },
  expired: { text: 'EXPIRED', color: C.inkFaint },
};

export function NotificationPanel({
  visible, items, onClose,
}: {
  visible: boolean;
  items: AppNotification[];
  onClose: () => void;
}) {
  const { dismiss, clearAll, permission, requestPermission } = useNotificationStore();

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.panel} onPress={() => {}}>
          <View style={s.header}>
            <Text style={s.title}>Notices</Text>
            {items.length > 0 && (
              <Pressable onPress={() => clearAll(items.map(i => i.id))}>
                <Text style={s.clearAll}>CLEAR ALL</Text>
              </Pressable>
            )}
          </View>

          {items.length === 0 ? (
            <Text style={s.empty}>Nothing due. Your ledger is quiet.</Text>
          ) : (
            <FlatList
              data={items}
              keyExtractor={i => i.id}
              style={{ maxHeight: 360 }}
              renderItem={({ item }) => (
                <View style={[s.item, item.kind === 'overdue' && { backgroundColor: 'rgba(217,79,43,0.05)' }]}>
                  <Text style={[s.kind, { color: KIND[item.kind].color, borderColor: KIND[item.kind].color }]}>
                    {KIND[item.kind].text}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemTitle}>{item.title}</Text>
                    <Text style={s.itemDetail} numberOfLines={1}>{item.detail}</Text>
                  </View>
                  <Pressable onPress={() => dismiss(item.id)} hitSlop={8}>
                    <Text style={s.dismiss}>×</Text>
                  </Pressable>
                </View>
              )}
            />
          )}

          <View style={s.footer}>
            {permission === 'granted' ? (
              <Text style={s.permGranted}>✓ Push reminders scheduled on this device</Text>
            ) : permission === 'denied' ? (
              <Text style={s.permDenied}>
                {Platform.OS === 'web' ? 'Push reminders work on the phone app only' : 'Push notifications blocked in system settings'}
              </Text>
            ) : (
              <Pressable onPress={requestPermission}>
                <Text style={s.permAsk}>ENABLE PUSH REMINDERS →</Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(34,35,42,0.5)', justifyContent: 'flex-start', padding: 16, paddingTop: 110 },
  panel: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.card },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 2, borderColor: C.ink, paddingHorizontal: 14, paddingVertical: 10,
  },
  title: { fontFamily: F.displayLightItalic, fontSize: 19, color: C.ink },
  clearAll: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 1.5, color: C.inkSoft, textDecorationLine: 'underline' },
  empty: { fontFamily: F.mono, fontSize: 12, color: C.inkFaint, textAlign: 'center', paddingVertical: 28 },
  item: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line,
  },
  kind: { fontFamily: F.monoSemi, fontSize: 8, letterSpacing: 1.5, borderWidth: 1, paddingHorizontal: 4, paddingVertical: 2, marginTop: 1 },
  itemTitle: { fontFamily: F.monoMedium, fontSize: 12, color: C.ink },
  itemDetail: { fontFamily: F.mono, fontSize: 10, color: C.inkSoft, marginTop: 2 },
  dismiss: { fontFamily: F.mono, fontSize: 18, color: C.inkFaint, lineHeight: 20 },
  footer: { borderTopWidth: 2, borderColor: C.ink, paddingHorizontal: 14, paddingVertical: 10 },
  permGranted: { fontFamily: F.mono, fontSize: 10, color: C.forest },
  permDenied: { fontFamily: F.mono, fontSize: 10, color: C.inkFaint },
  permAsk: { fontFamily: F.monoSemi, fontSize: 10, letterSpacing: 1.5, color: C.vermillion },
});
