import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { BillingCycle, Subscription } from '../lib/types';
import { CategoryBreakdown } from './CategoryBreakdown';
import { StatsBar } from './StatsBar';
import { ChipRow } from './ChipRow';

type TypeFilter = BillingCycle | 'all';

const TYPES: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'ALL TYPES' },
  { value: 'monthly', label: 'MONTHLY' },
  { value: 'yearly', label: 'YEARLY' },
  { value: 'lifetime', label: 'LIFETIME' },
];

export function StatisticsPage({
  subscriptions,
  paidCycles,
}: {
  subscriptions: Subscription[];
  paidCycles?: { has(key: string): boolean };
}) {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const visible = useMemo(
    () => (typeFilter === 'all' ? subscriptions : subscriptions.filter(x => x.billing_cycle === typeFilter)),
    [subscriptions, typeFilter],
  );

  return (
    <View>
      <View style={{ marginBottom: 12 }}>
        <ChipRow options={TYPES} value={typeFilter} onChange={setTypeFilter} />
      </View>
      <StatsBar subscriptions={visible} paidCycles={paidCycles} />
      <CategoryBreakdown subscriptions={visible} />
    </View>
  );
}
