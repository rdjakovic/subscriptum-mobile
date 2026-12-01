import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  useFonts,
  Fraunces_300Light_Italic,
  Fraunces_700Bold,
  Fraunces_900Black,
} from '@expo-google-fonts/fraunces';
import {
  IBMPlexMono_400Regular,
  IBMPlexMono_500Medium,
  IBMPlexMono_600SemiBold,
} from '@expo-google-fonts/ibm-plex-mono';
import { C, F } from './src/theme';
import { useSubscriptionStore, filterSubscriptions } from './src/store/subscriptions';
import { useNotificationStore, buildNotifications } from './src/store/notifications';
import { useCategoryStore } from './src/store/categories';
import { usePreferencesStore } from './src/store/preferences';
import type { Subscription, SubscriptionInput } from './src/lib/types';
import { Header } from './src/components/Header';
import { NextChargeLine } from './src/components/StatsBar';
import { StatisticsPage } from './src/components/StatisticsPage';
import { HistoryPage } from './src/components/HistoryPage';
import { SettingsPage } from './src/components/SettingsPage';
import { FilterBar } from './src/components/FilterBar';
import { SubscriptionRow } from './src/components/SubscriptionRow';
import { SubscriptionForm } from './src/components/SubscriptionForm';
import { NotificationPanel } from './src/components/NotificationPanel';

type Page = 'ledger' | 'history' | 'statistics' | 'settings';

const PAGES: { value: Page; label: string }[] = [
  { value: 'ledger', label: 'LEDGER' },
  { value: 'history', label: 'HISTORY' },
  { value: 'statistics', label: 'STATS' },
  { value: 'settings', label: 'SETTINGS' },
];

function TabBar({ page, onChange }: { page: Page; onChange: (p: Page) => void }) {
  return (
    <View style={s.tabs} accessibilityRole="tablist">
      {PAGES.map(p => (
        <Pressable
          key={p.value}
          onPress={() => onChange(p.value)}
          style={[s.tab, page === p.value && s.tabActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: page === p.value }}
        >
          <Text style={[s.tabText, page === p.value && s.tabTextActive]}>{p.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Fraunces_300Light_Italic, Fraunces_700Bold, Fraunces_900Black,
    IBMPlexMono_400Regular, IBMPlexMono_500Medium, IBMPlexMono_600SemiBold,
  });

  const store = useSubscriptionStore();
  const { subscriptions, paidCycles, mode, loading, error, load, add, update, remove, togglePaid } = store;
  const loadCategories = useCategoryStore(st => st.load);
  const hydratePreferences = usePreferencesStore(st => st.hydrate);
  const { dismissed, hydrate, scheduleReminders, permission } = useNotificationStore();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Subscription | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [page, setPage] = useState<Page>('ledger');

  useEffect(() => {
    void load(); void loadCategories(); void hydrate(); void hydratePreferences();
  }, [load, loadCategories, hydrate, hydratePreferences]);

  // Keep OS-level reminders in sync with the ledger.
  useEffect(() => {
    if (!loading && permission === 'granted') void scheduleReminders(subscriptions, paidCycles);
  }, [subscriptions, paidCycles, loading, permission, scheduleReminders]);

  const notifications = useMemo(
    () => buildNotifications(subscriptions, paidCycles).filter(n => !dismissed.includes(n.id)),
    [subscriptions, paidCycles, dismissed],
  );

  const visible = useMemo(() => filterSubscriptions(store), [store]);

  if (!fontsLoaded) return null;

  const openAdd = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (sub: Subscription) => { setEditing(sub); setFormOpen(true); };
  const handleSave = async (input: SubscriptionInput) => {
    if (editing) await update(editing.id, input);
    else await add(input);
  };

  const header = (
    <>
      <Header
        noticeCount={notifications.length}
        mode={mode}
        onBell={() => setPanelOpen(true)}
        onAdd={openAdd}
      />
      <TabBar page={page} onChange={setPage} />
    </>
  );
  const footer = <Text style={s.footer}>SUBSCRIPTUM — EVERY RENEWAL, ACCOUNTED FOR</Text>;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" />
        {page !== 'ledger' ? (
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            {header}
            {page === 'history' ? (
              <HistoryPage mode={mode} />
            ) : page === 'statistics' ? (
              <StatisticsPage subscriptions={subscriptions} paidCycles={paidCycles} />
            ) : (
              <SettingsPage />
            )}
            {footer}
          </ScrollView>
        ) : (
        <FlatList
          data={loading ? [] : visible}
          keyExtractor={item => item.id}
          contentContainerStyle={s.content}
          ListHeaderComponent={
            <>
              {header}
              <NextChargeLine subscriptions={subscriptions} paidCycles={paidCycles} />
              <FilterBar />
              {error && <Text style={s.error}>{error}</Text>}
            </>
          }
          ListEmptyComponent={
            loading ? (
              <Text style={s.empty}>OPENING THE LEDGER…</Text>
            ) : (
              <View style={s.emptyBox}>
                <Text style={s.emptyTitle}>Blank page.</Text>
                <Text style={s.emptySub}>
                  {subscriptions.length === 0 ? 'No subscriptions recorded yet.' : 'Nothing matches your filters.'}
                </Text>
                {subscriptions.length === 0 && (
                  <Pressable onPress={openAdd} style={s.emptyBtn}>
                    <Text style={s.emptyBtnText}>RECORD YOUR FIRST ENTRY</Text>
                  </Pressable>
                )}
              </View>
            )
          }
          renderItem={({ item }) => (
            <SubscriptionRow
              sub={item}
              paidCycles={paidCycles}
              onEdit={() => openEdit(item)}
              onDelete={() => { void remove(item.id); }}
              onTogglePaid={(paid) => { void togglePaid(item, paid); }}
            />
          )}
          ListFooterComponent={footer}
        />
        )}

        <SubscriptionForm
          visible={formOpen}
          initial={editing}
          onSave={handleSave}
          onClose={() => setFormOpen(false)}
        />
        <NotificationPanel
          visible={panelOpen}
          items={notifications}
          onClose={() => setPanelOpen(false)}
        />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  content: { padding: 16, paddingBottom: 40 },
  tabs: { flexDirection: 'row', borderBottomWidth: 2, borderColor: C.ink, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  tabActive: { backgroundColor: C.ink },
  tabText: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 2, color: C.inkSoft },
  tabTextActive: { color: C.paper },
  error: { fontFamily: F.monoMedium, fontSize: 12, color: C.vermillionDeep, backgroundColor: 'rgba(217,79,43,0.1)', padding: 10, marginBottom: 10 },
  empty: { fontFamily: F.monoMedium, fontSize: 11, letterSpacing: 3, color: C.inkFaint, textAlign: 'center', paddingVertical: 48 },
  emptyBox: { borderWidth: 2, borderStyle: 'dashed', borderColor: C.line, paddingVertical: 40, alignItems: 'center', gap: 8 },
  emptyTitle: { fontFamily: F.display, fontSize: 24, color: C.inkFaint },
  emptySub: { fontFamily: F.mono, fontSize: 12, color: C.inkSoft },
  emptyBtn: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.ink, paddingHorizontal: 18, paddingVertical: 10, marginTop: 10 },
  emptyBtnText: { fontFamily: F.monoSemi, fontSize: 11, letterSpacing: 2, color: C.paper },
  footer: { fontFamily: F.mono, fontSize: 8, letterSpacing: 2.5, color: C.inkFaint, textAlign: 'center', marginTop: 24, borderTopWidth: 2, borderColor: C.ink, paddingTop: 12 },
});
