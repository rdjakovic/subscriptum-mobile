import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, F } from '../theme';
import { useSubscriptionStore } from '../store/subscriptions';
import type { CycleFilter, StatusFilter, PaymentFilter } from '../store/subscriptions';
import { useCategoryStore } from '../store/categories';

const CYCLES: { value: CycleFilter; label: string }[] = [
  { value: 'all', label: 'ALL' },
  { value: 'monthly', label: 'MONTHLY' },
  { value: 'yearly', label: 'YEARLY' },
  { value: 'lifetime', label: 'LIFETIME' },
];

const STATUSES: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'ANY STATUS' },
  { value: 'active', label: 'ACTIVE' },
  { value: 'paused', label: 'PAUSED' },
  { value: 'cancelled', label: 'CANCELLED' },
  { value: 'expired', label: 'EXPIRED' },
];

const PAYMENTS: { value: PaymentFilter; label: string }[] = [
  { value: 'all', label: 'ANY PAYMENT' },
  { value: 'paid', label: 'PAID' },
  { value: 'unpaid', label: 'UNPAID' },
  { value: 'overdue', label: 'OVERDUE' },
];

export function FilterBar() {
  const {
    search, setSearch,
    cycleFilter, setCycleFilter,
    statusFilter, setStatusFilter,
    categoryFilter, setCategoryFilter,
    paymentFilter, setPaymentFilter,
  } = useSubscriptionStore();
  const categories = useCategoryStore(st => st.categories).map(c => c.name);

  return (
    <View style={s.wrap}>
      <View style={s.segment}>
        {CYCLES.map(c => (
          <Pressable
            key={c.value}
            onPress={() => setCycleFilter(c.value)}
            style={[s.segmentBtn, cycleFilter === c.value && s.segmentBtnActive]}
          >
            <Text style={[s.segmentText, cycleFilter === c.value && s.segmentTextActive]}>{c.label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {STATUSES.map(st => (
          <Pressable
            key={st.value}
            onPress={() => setStatusFilter(st.value)}
            style={[s.chip, statusFilter === st.value && s.chipActive]}
          >
            <Text style={[s.chipText, statusFilter === st.value && s.chipTextActive]}>{st.label}</Text>
          </Pressable>
        ))}
        <View style={s.chipDivider} />
        {PAYMENTS.map(p => (
          <Pressable
            key={p.value}
            onPress={() => setPaymentFilter(p.value)}
            style={[s.chip, paymentFilter === p.value && s.chipActive]}
          >
            <Text style={[s.chipText, paymentFilter === p.value && s.chipTextActive]}>{p.label}</Text>
          </Pressable>
        ))}
        <View style={s.chipDivider} />
        <Pressable onPress={() => setCategoryFilter('')} style={[s.chip, categoryFilter === '' && s.chipActive]}>
          <Text style={[s.chipText, categoryFilter === '' && s.chipTextActive]}>ANY CATEGORY</Text>
        </Pressable>
        {categories.map(cat => (
          <Pressable
            key={cat}
            onPress={() => setCategoryFilter(categoryFilter === cat ? '' : cat)}
            style={[s.chip, categoryFilter === cat && s.chipActive]}
          >
            <Text style={[s.chipText, categoryFilter === cat && s.chipTextActive]}>{cat.toUpperCase()}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <View style={s.searchWrap}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search the ledger…"
          placeholderTextColor={C.inkFaint}
          style={s.search}
          autoCapitalize="none"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} style={s.clear} accessibilityLabel="Clear search">
            <Text style={s.clearText}>×</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8, marginBottom: 12 },
  segment: { flexDirection: 'row', borderWidth: 2, borderColor: C.ink, backgroundColor: C.card },
  segmentBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: C.ink },
  segmentText: { fontFamily: F.monoSemi, fontSize: 10, letterSpacing: 1.5, color: C.inkSoft },
  segmentTextActive: { color: C.paper },
  chips: { gap: 6, alignItems: 'center' },
  chip: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, paddingHorizontal: 10, paddingVertical: 6 },
  chipActive: { backgroundColor: C.ink },
  chipText: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 1.5, color: C.inkSoft },
  chipTextActive: { color: C.paper },
  chipDivider: { width: 1.5, height: 18, backgroundColor: C.line, marginHorizontal: 4 },
  searchWrap: { position: 'relative' },
  search: {
    borderWidth: 2, borderColor: C.ink, backgroundColor: C.card,
    paddingHorizontal: 12, paddingVertical: 9, paddingRight: 36,
    fontFamily: F.mono, fontSize: 13, color: C.ink,
  },
  clear: { position: 'absolute', right: 6, top: 0, bottom: 0, width: 28, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontFamily: F.mono, fontSize: 20, color: C.inkFaint, lineHeight: 22 },
});
