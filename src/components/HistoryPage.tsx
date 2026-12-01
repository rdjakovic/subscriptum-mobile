import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { addMonths, addYears, format, isBefore, parseISO, subMonths } from 'date-fns';
import { C, F } from '../theme';
import type { PaymentRecord, Subscription, BillingCycle } from '../lib/types';
import { fetchHistory } from '../lib/api';
import type { DataMode } from '../lib/api';
import { fmtMoney, allCycleStarts, daysUntil, isExpired, today, todayISO, cycleCost } from '../lib/dates';
import { useSubscriptionStore } from '../store/subscriptions';
import { useHistoryFilterStore } from '../store/historyFilters';
import type { PeriodFilter } from '../store/historyFilters';
import { HistoryFilterBar } from './HistoryFilterBar';

// Entry building, filtering and grouping mirror the web app's HistoryPage.tsx;
// only the rendering is mobile (cards instead of a 5-column grid).

type Entry =
  | { kind: 'paid';   record: PaymentRecord; sub: Subscription | null }
  | { kind: 'unpaid'; sub: Subscription; cycleStart: string; amount: number; currency: string; billingCycle: BillingCycle };

function entryKey(e: Entry) {
  return e.kind === 'paid'
    ? `paid:${e.record.subscription_id}:${e.record.cycle_start}`
    : `unpaid:${e.sub.id}:${e.cycleStart}`;
}

// Same threshold as isOverdue() in dates.ts / the bell: the entry's own cycle_start
// is strictly in the past. Only unpaid entries can be overdue.
function isEntryOverdue(e: Entry): boolean {
  return e.kind === 'unpaid' && daysUntil(parseISO(e.cycleStart)) < 0;
}

// Renewal/due date = end of the billing cycle.
function cycleRenewalDate(cycleStart: string, billingCycle: BillingCycle): Date {
  const d = parseISO(cycleStart);
  if (billingCycle === 'monthly') return addMonths(d, 1);
  if (billingCycle === 'yearly')  return addYears(d, 1);
  return d;
}

function periodLabel(cycleStart: string, billingCycle: BillingCycle): string {
  if (billingCycle === 'lifetime') return 'Lifetime';
  const start = parseISO(cycleStart);
  const renewal = cycleRenewalDate(cycleStart, billingCycle);
  return `${format(start, 'd MMM yyyy')} – ${format(renewal, 'd MMM yyyy')}`;
}

function groupByMonth(entries: Entry[]): { label: string; items: Entry[] }[] {
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    const [cs, bc] = e.kind === 'paid'
      ? [e.record.cycle_start, e.record.billing_cycle]
      : [e.cycleStart, e.billingCycle];
    const key = bc === 'lifetime'
      ? 'LIFETIME'
      : format(cycleRenewalDate(cs, bc), 'MMMM yyyy').toUpperCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(e);
  }
  return Array.from(groups.entries()).map(([label, items]) => ({ label, items }));
}

const CYCLE: Record<string, string> = { monthly: 'MONTHLY', yearly: 'YEARLY', lifetime: 'LIFETIME' };

const PERIOD_MONTHS: Record<Exclude<PeriodFilter, 'all'>, number> = {
  '1m': 1, '3m': 3, '6m': 6, '1y': 12, '2y': 24,
};

// Unpaid cycles are synthesized client-side; a wide period on a long-lived
// account can produce thousands of rows. Render guard only — totals below
// still count the full match.
const RENDER_CAP = 300;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function HistoryPage({ mode }: { mode: DataMode }) {
  const { subscriptions, markHistoryCyclePaid, removeHistoryCyclePaid } = useSubscriptionStore();
  const { search, cycleFilter, statusFilter, paymentFilter, periodFilter } = useHistoryFilterStore();
  const [data, setData] = useState<{ mode: DataMode | null; records: PaymentRecord[]; error: string | null }>({ mode: null, records: [], error: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingPaid, setPendingPaid] = useState<{ key: string; date: string } | null>(null);
  const { records, error } = data;
  const loading = data.mode !== mode;

  useEffect(() => {
    let ignore = false;
    fetchHistory(mode)
      .then(result => { if (!ignore) setData({ mode, records: result, error: null }); })
      .catch(err  => { if (!ignore) setData({ mode, records: [], error: (err as Error).message }); });
    return () => { ignore = true; };
  }, [mode]);

  const paidKeys = useMemo(
    () => new Set(records.map(r => `${r.subscription_id}:${r.cycle_start}`)),
    [records],
  );

  const entries = useMemo((): Entry[] => {
    const subById = new Map(subscriptions.map(x => [x.id, x]));
    const out: Entry[] = records.map(r => ({
      kind: 'paid', record: r, sub: subById.get(r.subscription_id) ?? null,
    }));
    for (const sub of subscriptions) {
      for (const cs of allCycleStarts(sub)) {
        if (!paidKeys.has(`${sub.id}:${cs}`)) {
          out.push({ kind: 'unpaid', sub, cycleStart: cs, amount: cycleCost(sub, cs), currency: sub.currency, billingCycle: sub.billing_cycle });
        }
      }
    }
    out.sort((a, b) => {
      const da = a.kind === 'paid' ? a.record.cycle_start : a.cycleStart;
      const db = b.kind === 'paid' ? b.record.cycle_start : b.cycleStart;
      if (db !== da) return db.localeCompare(da);
      const na = a.kind === 'paid' ? a.record.subscription_name : a.sub.name;
      const nb = b.kind === 'paid' ? b.record.subscription_name : b.sub.name;
      return na.localeCompare(nb);
    });
    return out;
  }, [records, subscriptions, paidKeys]);

  const visible = useMemo((): Entry[] => {
    const q = search.trim().toLowerCase();
    const cutoff = periodFilter === 'all' ? null : subMonths(today(), PERIOD_MONTHS[periodFilter]);
    return entries.filter(e => {
      const cycle = e.kind === 'paid' ? e.record.billing_cycle : e.billingCycle;
      if (cycleFilter !== 'all' && cycle !== cycleFilter) return false;
      if (paymentFilter === 'overdue') {
        if (!isEntryOverdue(e)) return false;
      } else if (paymentFilter === 'unpaid') {
        if (e.kind !== 'unpaid' || isEntryOverdue(e)) return false;
      } else if (paymentFilter !== 'all' && e.kind !== paymentFilter) return false;
      if (statusFilter !== 'all') {
        // Paid records of deleted subscriptions have no status to match.
        if (!e.sub) return false;
        const effectiveStatus = isExpired(e.sub) ? 'expired' : e.sub.status;
        if (effectiveStatus !== statusFilter) return false;
      }
      if (cutoff) {
        const cycleStart = e.kind === 'paid' ? e.record.cycle_start : e.cycleStart;
        if (isBefore(cycleRenewalDate(cycleStart, cycle), cutoff)) return false;
      }
      if (q) {
        const name = e.kind === 'paid' ? e.record.subscription_name : e.sub.name;
        const haystack = e.sub
          ? `${e.sub.name} ${e.sub.description} ${e.sub.category} ${e.sub.notes} ${e.sub.email}`
          : name;
        if (!haystack.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [entries, search, cycleFilter, statusFilter, paymentFilter, periodFilter]);

  async function handleMarkPaid(e: Entry & { kind: 'unpaid' }, paidOn: string) {
    setBusy(entryKey(e));
    setActionError(null);
    try {
      await markHistoryCyclePaid(e.sub, e.cycleStart, paidOn);
      const fresh = await fetchHistory(mode);
      setData(d => ({ ...d, records: fresh }));
      setPendingPaid(null);
    } catch (err) {
      setActionError((err as Error).message);
    } finally { setBusy(null); }
  }

  async function handleUnmark(e: Entry & { kind: 'paid' }) {
    if (!e.sub) return;
    setBusy(entryKey(e));
    setActionError(null);
    try {
      await removeHistoryCyclePaid(e.sub, e.record.cycle_start);
      setData(d => ({ ...d, records: d.records.filter(r => r.id !== e.record.id) }));
    } catch (err) {
      setActionError((err as Error).message);
    } finally { setBusy(null); }
  }

  if (loading) return <Text style={s.loading}>OPENING THE LEDGER…</Text>;
  if (error)   return <Text style={s.error}>{error}</Text>;
  if (entries.length === 0) return (
    <View style={s.emptyBox}>
      <Text style={s.emptyTitle}>No entries.</Text>
      <Text style={s.emptySub}>Add a subscription to start tracking payment history.</Text>
    </View>
  );

  const capped      = visible.length > RENDER_CAP ? visible.slice(0, RENDER_CAP) : visible;
  const groups      = groupByMonth(capped);
  const paidCount   = visible.filter(e => e.kind === 'paid').length;
  const unpaidCount = visible.filter(e => e.kind === 'unpaid').length;
  const todayStr    = todayISO();

  return (
    <View>
      <HistoryFilterBar />
      {actionError && <Text style={s.error}>{actionError}</Text>}

      {visible.length === 0 ? (
        <View style={s.emptyBox}>
          <Text style={s.emptyTitle}>Blank page.</Text>
          <Text style={s.emptySub}>Nothing matches your filters.</Text>
        </View>
      ) : (
        <>
          {visible.length > RENDER_CAP && (
            <Text style={s.note}>
              Showing the {RENDER_CAP} most recent of {visible.length} matching entries.
              Narrow the period or filters to see older ones.
            </Text>
          )}

          {groups.map(({ label, items }) => (
            <View key={label}>
              <View style={s.divider}>
                <Text style={s.dividerText}>{label}</Text>
                <View style={s.dividerLine} />
              </View>

              {items.map(entry => {
                const key = entryKey(entry);
                const isBusy = busy === key;

                if (entry.kind === 'paid') {
                  const { record, sub } = entry;
                  return (
                    <View key={key} style={s.row}>
                      <View style={s.rowTop}>
                        <View style={[s.dot, { backgroundColor: record.color }]} />
                        <Text style={s.name} numberOfLines={1}>{record.subscription_name}</Text>
                        <Text style={s.amount}>{fmtMoney(record.amount, record.currency)}</Text>
                      </View>
                      <View style={s.rowMeta}>
                        <Text style={s.cycle}>{CYCLE[record.billing_cycle] ?? record.billing_cycle.toUpperCase()}</Text>
                        <Text style={s.period} numberOfLines={1}>{periodLabel(record.cycle_start, record.billing_cycle)}</Text>
                      </View>
                      <View style={s.rowStatus}>
                        <Text style={s.paidOn}>✓ PAID {format(parseISO(record.paid_on), 'd MMM yyyy').toUpperCase()}</Text>
                        {sub && (
                          <Pressable
                            disabled={isBusy}
                            onPress={() => { void handleUnmark(entry); }}
                            style={[s.btn, isBusy && { opacity: 0.4 }]}
                            accessibilityLabel={`Remove payment record for ${record.subscription_name}`}
                          >
                            <Text style={s.btnText}>UNDO</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                }

                const { sub, cycleStart, amount, currency, billingCycle } = entry;
                const overdue = isEntryOverdue(entry);
                const pending = pendingPaid?.key === key ? pendingPaid : null;
                const dateValid = !!pending && DATE_RE.test(pending.date) && pending.date >= cycleStart && pending.date <= todayStr;
                return (
                  <View key={key} style={[s.row, s.rowUnpaid]}>
                    <View style={s.rowTop}>
                      <View style={[s.dot, { backgroundColor: sub.color }]} />
                      <Text style={s.name} numberOfLines={1}>{sub.name}</Text>
                      <Text style={[s.amount, { color: C.inkSoft }]}>{fmtMoney(amount, currency)}</Text>
                    </View>
                    <View style={s.rowMeta}>
                      <Text style={s.cycle}>{CYCLE[billingCycle] ?? billingCycle.toUpperCase()}</Text>
                      <Text style={[s.period, overdue && s.periodOverdue]} numberOfLines={1}>
                        {periodLabel(cycleStart, billingCycle)}
                      </Text>
                    </View>
                    {pending ? (
                      <View style={s.rowStatus}>
                        <TextInput
                          value={pending.date}
                          onChangeText={date => setPendingPaid({ key, date })}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={C.inkFaint}
                          style={s.dateInput}
                          autoCapitalize="none"
                          accessibilityLabel={`Paid on date, between ${cycleStart} and ${todayStr}`}
                        />
                        <Pressable
                          disabled={isBusy || !dateValid}
                          onPress={() => { void handleMarkPaid(entry, pending.date); }}
                          style={[s.btn, s.btnPrimary, (isBusy || !dateValid) && { opacity: 0.4 }]}
                        >
                          <Text style={[s.btnText, { color: C.paper }]}>{isBusy ? '…' : 'OK'}</Text>
                        </Pressable>
                        <Pressable disabled={isBusy} onPress={() => setPendingPaid(null)} style={s.btn} accessibilityLabel="Cancel">
                          <Text style={s.btnText}>×</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <View style={s.rowStatus}>
                        <Text style={[s.unpaidBadge, { color: overdue ? C.vermillionDeep : C.vermillion }]}>
                          {overdue ? '! OVERDUE' : '! CURRENT'}
                        </Text>
                        <Pressable
                          disabled={isBusy}
                          onPress={() => setPendingPaid({ key, date: todayStr })}
                          style={[s.btn, isBusy && { opacity: 0.4 }]}
                        >
                          <Text style={s.btnText}>MARK PAID</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          ))}

          <Text style={s.totals}>{paidCount} PAID · {unpaidCount} UNPAID</Text>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  loading: { fontFamily: F.monoMedium, fontSize: 11, letterSpacing: 3, color: C.inkFaint, textAlign: 'center', paddingVertical: 48 },
  error: { fontFamily: F.monoMedium, fontSize: 12, color: C.vermillionDeep, backgroundColor: 'rgba(217,79,43,0.1)', padding: 10, marginBottom: 10 },
  emptyBox: { borderWidth: 2, borderStyle: 'dashed', borderColor: C.line, paddingVertical: 40, paddingHorizontal: 16, alignItems: 'center', gap: 8 },
  emptyTitle: { fontFamily: F.display, fontSize: 24, color: C.inkFaint },
  emptySub: { fontFamily: F.mono, fontSize: 12, color: C.inkSoft, textAlign: 'center' },
  note: { fontFamily: F.mono, fontSize: 11, color: C.inkSoft, backgroundColor: C.paperWarm, borderLeftWidth: 4, borderColor: C.gold, padding: 10, marginBottom: 6 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 6 },
  dividerText: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 2.5, color: C.inkSoft },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.line },
  row: { borderBottomWidth: 1, borderColor: C.line, paddingVertical: 10, gap: 5 },
  rowUnpaid: { opacity: 0.85 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' },
  name: { fontFamily: F.monoMedium, fontSize: 14, color: C.ink, flex: 1 },
  amount: { fontFamily: F.mono, fontSize: 14, color: C.ink, fontVariant: ['tabular-nums'] },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cycle: { fontFamily: F.monoSemi, fontSize: 8, letterSpacing: 1.5, color: C.inkSoft, borderWidth: 1, borderColor: C.inkFaint, paddingHorizontal: 5, paddingVertical: 1 },
  period: { fontFamily: F.mono, fontSize: 11, color: C.inkSoft, flexShrink: 1 },
  periodOverdue: { fontFamily: F.monoSemi, color: C.vermillionDeep },
  rowStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  paidOn: { fontFamily: F.mono, fontSize: 11, color: C.forest, flex: 1 },
  unpaidBadge: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, flex: 1 },
  btn: { borderWidth: 1.5, borderColor: C.ink, paddingHorizontal: 10, paddingVertical: 5 },
  btnPrimary: { backgroundColor: C.ink },
  btnText: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, color: C.ink },
  dateInput: {
    flex: 1, borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card,
    paddingHorizontal: 8, paddingVertical: 5, fontFamily: F.mono, fontSize: 12, color: C.ink,
  },
  totals: { fontFamily: F.mono, fontSize: 9, letterSpacing: 2.5, color: C.inkFaint, textAlign: 'center', marginTop: 20 },
});
