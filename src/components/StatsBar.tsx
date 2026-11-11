import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, F } from '../theme';
import type { Subscription } from '../lib/types';
import { monthlyCost, nextRenewal, daysUntil, fmtMoney } from '../lib/dates';

function Stat({ label, values, sub, accent }: {
  label: string;
  values: string[]; // one entry per currency; stacks vertically when >1
  sub?: string;
  accent?: boolean;
}) {
  const multi = values.length > 1;
  return (
    <View style={s.stat}>
      <Text style={s.label}>{label}</Text>
      <View style={{ marginTop: 6 }}>
        {values.map((v, i) => (
          <Text
            key={v}
            style={[
              s.value,
              multi && s.valueMulti,
              accent && i === 0 && { color: C.vermillion },
              i > 0 && { color: C.inkSoft },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {v}
          </Text>
        ))}
      </View>
      {!!sub && <Text style={s.sub} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}

function soonestRenewal(subscriptions: Subscription[]): { sub: Subscription; date: Date } | null {
  let soonest: { sub: Subscription; date: Date } | null = null;
  for (const x of subscriptions) {
    const d = nextRenewal(x);
    if (d && (!soonest || d < soonest.date)) soonest = { sub: x, date: d };
  }
  return soonest;
}

/** Single full-width line with the same info as the "Next charge" stat card. */
export function NextChargeLine({ subscriptions }: { subscriptions: Subscription[] }) {
  const next = useMemo(() => soonestRenewal(subscriptions), [subscriptions]);
  const nextDays = next ? daysUntil(next.date) : null;

  return (
    <View style={s.line}>
      <Text style={s.label}>NEXT CHARGE</Text>
      <Text style={s.lineValue}>{next ? (nextDays === 0 ? 'Today' : `${nextDays}d`) : '—'}</Text>
      <Text style={s.lineSub} numberOfLines={1}>
        {next ? `${next.sub.name} · ${fmtMoney(Number(next.sub.cost), next.sub.currency)}` : 'nothing scheduled'}
      </Text>
    </View>
  );
}

export function StatsBar({ subscriptions }: { subscriptions: Subscription[] }) {
  const stats = useMemo(() => {
    // Group monthly costs by currency so mixed currencies are never summed together.
    const monthly = new Map<string, number>();
    for (const x of subscriptions) {
      const mc = monthlyCost(x);
      if (mc === 0) continue;
      monthly.set(x.currency, (monthly.get(x.currency) ?? 0) + mc);
    }
    // Sort by descending amount so the biggest number shows first.
    const sorted = [...monthly.entries()].sort((a, b) => b[1] - a[1]);

    const active = subscriptions.filter(x => x.status === 'active').length;
    const lifetime = subscriptions.filter(x => x.billing_cycle === 'lifetime').length;

    return { sorted, active, lifetime, soonest: soonestRenewal(subscriptions) };
  }, [subscriptions]);

  const next = stats.soonest;
  const nextDays = next ? daysUntil(next.date) : null;

  const monthValues = stats.sorted.length ? stats.sorted.map(([cur, amt]) => fmtMoney(amt, cur)) : ['—'];
  const yearValues = stats.sorted.length ? stats.sorted.map(([cur, amt]) => fmtMoney(amt * 12, cur)) : ['—'];

  return (
    <View style={s.grid}>
      <Stat label="PER MONTH" accent values={monthValues} sub="recurring, normalized" />
      <Stat label="PER YEAR" values={yearValues} sub="projected annual" />
      <Stat label="ACTIVE" values={[String(stats.active)]} sub={`${stats.lifetime} lifetime owned`} />
      <Stat
        label="NEXT CHARGE"
        values={[next ? (nextDays === 0 ? 'Today' : `${nextDays}d`) : '—']}
        sub={next ? `${next.sub.name} · ${fmtMoney(Number(next.sub.cost), next.sub.currency)}` : 'nothing scheduled'}
      />
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  stat: {
    flexBasis: '47%', flexGrow: 1, borderWidth: 2, borderColor: C.ink,
    backgroundColor: C.card, padding: 12,
  },
  label: { fontFamily: F.monoMedium, fontSize: 9, letterSpacing: 2, color: C.inkSoft },
  value: { fontFamily: F.display, fontSize: 24, color: C.ink },
  valueMulti: { fontSize: 19 },
  sub: { fontFamily: F.mono, fontSize: 10, color: C.inkFaint, marginTop: 3 },
  line: {
    flexDirection: 'row', alignItems: 'baseline', gap: 10, borderWidth: 2, borderColor: C.ink,
    backgroundColor: C.card, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12,
  },
  lineValue: { fontFamily: F.display, fontSize: 18, color: C.ink },
  lineSub: { fontFamily: F.mono, fontSize: 11, color: C.inkFaint, flexShrink: 1 },
});
