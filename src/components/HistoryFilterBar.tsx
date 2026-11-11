import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, F } from '../theme';
import { useHistoryFilterStore } from '../store/historyFilters';
import type { PeriodFilter } from '../store/historyFilters';
import type { CycleFilter, StatusFilter, PaymentFilter } from '../store/subscriptions';
import { ChipRow } from './ChipRow';

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: '1m', label: 'LAST MONTH' },
  { value: '3m', label: 'LAST 3 MONTHS' },
  { value: '6m', label: 'LAST 6 MONTHS' },
  { value: '1y', label: 'LAST YEAR' },
  { value: '2y', label: 'LAST 2 YEARS' },
  { value: 'all', label: 'ALL TIME' },
];

const PAYMENTS: { value: PaymentFilter; label: string }[] = [
  { value: 'all', label: 'ANY PAYMENT' },
  { value: 'paid', label: 'PAID' },
  { value: 'unpaid', label: 'UNPAID' },
  { value: 'overdue', label: 'OVERDUE' },
];

const CYCLES: { value: CycleFilter; label: string }[] = [
  { value: 'all', label: 'ALL CYCLES' },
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

export function HistoryFilterBar() {
  const {
    search, setSearch,
    cycleFilter, setCycleFilter,
    statusFilter, setStatusFilter,
    paymentFilter, setPaymentFilter,
    periodFilter, setPeriodFilter,
  } = useHistoryFilterStore();

  return (
    <View style={s.wrap}>
      <ChipRow options={PERIODS} value={periodFilter} onChange={setPeriodFilter} />
      <ChipRow options={PAYMENTS} value={paymentFilter} onChange={setPaymentFilter} />
      <ChipRow options={CYCLES} value={cycleFilter} onChange={setCycleFilter} />
      <ChipRow options={STATUSES} value={statusFilter} onChange={setStatusFilter} />
      <View>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search history…"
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
  search: {
    borderWidth: 2, borderColor: C.ink, backgroundColor: C.card,
    paddingHorizontal: 12, paddingVertical: 9, paddingRight: 36,
    fontFamily: F.mono, fontSize: 13, color: C.ink,
  },
  clear: { position: 'absolute', right: 6, top: 0, bottom: 0, width: 28, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontFamily: F.mono, fontSize: 20, color: C.inkFaint, lineHeight: 22 },
});
