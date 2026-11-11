import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, F } from '../theme';
import type { Subscription } from '../lib/types';
import { monthlyCost, fmtMoney } from '../lib/dates';

interface CategoryRow {
  category: string;
  amount: number;
  count: number;
}

interface CurrencyBlock {
  currency: string;
  total: number;
  max: number;
  rows: CategoryRow[];
}

/** Monthly recurring spend grouped by category, one block per currency (never summed across currencies). */
function buildBlocks(subscriptions: Subscription[]): CurrencyBlock[] {
  const byCurrency = new Map<string, Map<string, CategoryRow>>();
  for (const x of subscriptions) {
    const mc = monthlyCost(x);
    if (mc === 0) continue;
    let cats = byCurrency.get(x.currency);
    if (!cats) byCurrency.set(x.currency, (cats = new Map()));
    const row = cats.get(x.category) ?? { category: x.category, amount: 0, count: 0 };
    row.amount += mc;
    row.count += 1;
    cats.set(x.category, row);
  }
  return [...byCurrency.entries()]
    .map(([currency, cats]) => {
      const rows = [...cats.values()].sort((a, b) => b.amount - a.amount);
      const total = rows.reduce((sum, r) => sum + r.amount, 0);
      return { currency, total, max: rows[0]?.amount ?? 0, rows };
    })
    .sort((a, b) => b.total - a.total);
}

export function CategoryBreakdown({ subscriptions }: { subscriptions: Subscription[] }) {
  const blocks = useMemo(() => buildBlocks(subscriptions), [subscriptions]);

  if (blocks.length === 0) return null;
  const multiCurrency = blocks.length > 1;

  return (
    <View style={s.card}>
      <Text style={s.label}>BY CATEGORY</Text>
      {blocks.map(block => (
        <View key={block.currency} style={{ marginTop: 12 }}>
          {multiCurrency && <Text style={s.currency}>{block.currency}</Text>}
          {block.rows.map(row => (
            <View
              key={row.category}
              style={s.row}
              accessibilityLabel={`${row.category}: ${fmtMoney(row.amount, block.currency)} per month, ${row.count} subscription${row.count === 1 ? '' : 's'}`}
            >
              <View style={s.rowTop}>
                <Text style={s.cat} numberOfLines={1}>{row.category}</Text>
                <Text style={s.amount}>
                  {fmtMoney(row.amount, block.currency)}
                  <Text style={s.pct}>  {Math.round((row.amount / block.total) * 100)}%</Text>
                </Text>
              </View>
              <View style={s.track}>
                <View style={[s.bar, { width: `${block.max > 0 ? (row.amount / block.max) * 100 : 0}%` }]} />
              </View>
            </View>
          ))}
          <Text style={s.total}>{fmtMoney(block.total, block.currency)} / MONTH</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.card, padding: 14 },
  label: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 2, color: C.inkSoft },
  currency: {
    fontFamily: F.monoSemi, fontSize: 10, letterSpacing: 2, color: C.inkFaint,
    borderBottomWidth: 1, borderColor: C.line, paddingBottom: 4, marginBottom: 8,
  },
  row: { marginBottom: 10 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  cat: { fontFamily: F.mono, fontSize: 12, color: C.ink, flexShrink: 1 },
  amount: { fontFamily: F.mono, fontSize: 12, color: C.ink, fontVariant: ['tabular-nums'] },
  pct: { color: C.inkFaint },
  track: { height: 8, backgroundColor: C.paperWarm },
  bar: { height: '100%', backgroundColor: C.vermillion },
  total: { fontFamily: F.mono, fontSize: 9, letterSpacing: 2, color: C.inkFaint, textAlign: 'right', marginTop: 2 },
});
