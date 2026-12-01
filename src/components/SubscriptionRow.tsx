import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { format } from 'date-fns';
import { C, F } from '../theme';
import type { Subscription } from '../lib/types';
import { usePreferencesStore } from '../store/preferences';
import {
  fmtDate, fmtMoney, isExpired, currentCycleStart, cycleKey,
  isOverdue, isDueToday, hasStarted, isInTrial, isInPromo, effectiveCost, renewalText,
} from '../lib/dates';

const CYCLE_LABEL = { monthly: '/ mo', yearly: '/ yr', lifetime: 'once' } as const;

export function SubscriptionRow({
  sub, paidCycles, onEdit, onDelete, onTogglePaid,
}: {
  sub: Subscription;
  paidCycles: ReadonlyMap<string, string>;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePaid: (paid: boolean) => void;
}) {
  const expired = isExpired(sub);
  const inactive = sub.status !== 'active' || expired;
  const renewal = renewalText(sub, paidCycles);
  const paidKey = cycleKey(sub.id, format(currentCycleStart(sub), 'yyyy-MM-dd'));
  const paid = paidCycles.has(paidKey);
  const overdue = isOverdue(sub, paidCycles);
  const dueToday = isDueToday(sub, paidCycles);
  const showPaidBadge = sub.status === 'active' && !expired && hasStarted(sub);
  const inTrial = sub.status === 'active' && !expired && isInTrial(sub);
  const inPromo = sub.status === 'active' && !expired && isInPromo(sub);
  const showNotStartedBadge = sub.status === 'active' && !expired && !hasStarted(sub) && !inTrial;
  // A trial that hasn't begun yet "starts" on its trial day, not its first charge.
  const firstDay = sub.trial_start_date ?? sub.start_date;
  const badgeColor = paid ? C.forest : overdue ? C.vermillionDeep : C.vermillion;
  const stampText = expired ? 'EXPIRED' : sub.status === 'cancelled' ? 'CANCELLED' : sub.status === 'paused' ? 'PAUSED' : null;

  const deleteHistoryWithSubscription = usePreferencesStore(st => st.deleteHistoryWithSubscription);

  const confirmDelete = () => {
    if (!deleteHistoryWithSubscription) {
      Alert.alert('Delete entry', `Remove ${sub.name} from the ledger?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ]);
      return;
    }
    // Mirrors the web app's ConfirmDeleteDialog: the history wipe is permanent, so say how much goes.
    const historyCount = [...paidCycles.keys()].filter(k => k.startsWith(`${sub.id}:`)).length;
    const what = historyCount > 0
      ? `all ${historyCount} payment record${historyCount === 1 ? '' : 's'} in its history`
      : 'its payment history';
    Alert.alert(
      `Delete ${sub.name}?`,
      `"Delete history with subscription" is on in Settings. Deleting ${sub.name} will also permanently erase ${what} — this can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, delete everything', style: 'destructive', onPress: onDelete },
      ],
    );
  };

  return (
    <Pressable onPress={onEdit} onLongPress={confirmDelete} style={[s.card, inactive && { opacity: 0.6 }]}>
      <View style={s.top}>
        <View style={[s.avatar, { backgroundColor: sub.color }]}>
          <Text style={s.avatarText}>{sub.name.charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={s.nameRow}>
            <Text style={s.name} numberOfLines={1}>{sub.name}</Text>
            {sub.billing_cycle === 'lifetime' && (
              <Text style={s.lifetimeBadge}>∞ LIFETIME</Text>
            )}
          </View>
          <Text style={s.meta} numberOfLines={1}>
            {sub.category.toUpperCase()}{sub.payment_method ? ` · ${sub.payment_method.toUpperCase()}` : ''}
          </Text>
          {!!sub.email && <Text style={s.email} numberOfLines={1}>✉ {sub.email}</Text>}
        </View>
        <View style={s.right}>
          <Text style={s.cost}>
            {fmtMoney(effectiveCost(sub), sub.currency)}
            <Text style={s.costCycle}> {CYCLE_LABEL[sub.billing_cycle]}</Text>
            {inPromo && (
              <Text style={s.costRegular}>  {fmtMoney(Number(sub.cost), sub.currency)}</Text>
            )}
          </Text>
          <Text style={[s.renewal, renewal.urgent && s.renewalUrgent, renewal.overdue && s.renewalOverdue]}>
            {renewal.overdue ? '⚠ ' : renewal.urgent ? '⚑ ' : ''}{renewal.text}
          </Text>
        </View>
      </View>

      <View style={s.bottom}>
        <View style={s.badges}>
          {showPaidBadge ? (
            <Pressable
              onPress={() => onTogglePaid(!paid)}
              style={[s.paidBadge, { borderColor: badgeColor }]}
              accessibilityLabel={
                paid
                  ? 'Mark unpaid'
                  : overdue
                    ? 'Payment overdue — mark paid'
                    : dueToday
                      ? 'Payment due today — mark paid'
                      : 'Mark paid'
              }
            >
              <Text style={[s.paidText, { color: badgeColor }]}>
                {paid ? '✓ PAID' : overdue ? '! OVERDUE' : dueToday ? '! DUE TODAY' : '! UNPAID'}
              </Text>
            </Pressable>
          ) : inTrial ? (
            <Text style={s.trial} accessibilityLabel={`Free trial, first charge ${fmtDate(sub.start_date)}`}>TRIAL</Text>
          ) : showNotStartedBadge ? (
            <Text style={s.notStarted}>STARTS {fmtDate(firstDay).toUpperCase()}</Text>
          ) : stampText ? (
            <Text style={s.stamp}>{stampText}</Text>
          ) : null}
          {inPromo && (
            <Text
              style={s.promo}
              accessibilityLabel={`Promotional rate until ${fmtDate(sub.promo_end_date)}, then ${fmtMoney(Number(sub.cost), sub.currency)} ${CYCLE_LABEL[sub.billing_cycle]}`}
            >
              PROMO
            </Text>
          )}
        </View>
        <Text style={s.dates}>{fmtDate(firstDay)} → {fmtDate(sub.end_date)}</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.card, padding: 12, marginBottom: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderWidth: 2, borderColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: F.displayBlack, fontSize: 18, color: C.paper },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontFamily: F.display, fontSize: 17, color: C.ink, flexShrink: 1 },
  lifetimeBadge: { fontFamily: F.monoSemi, fontSize: 8, letterSpacing: 1.5, color: C.gold, borderWidth: 1, borderColor: C.gold, paddingHorizontal: 4, paddingVertical: 1 },
  meta: { fontFamily: F.mono, fontSize: 9, letterSpacing: 1.5, color: C.inkFaint, marginTop: 2 },
  email: { fontFamily: F.mono, fontSize: 9, color: C.inkSoft, marginTop: 2 },
  cost: { fontFamily: F.monoSemi, fontSize: 15, color: C.ink, fontVariant: ['tabular-nums'], textAlign: 'right' },
  costCycle: { fontFamily: F.mono, fontSize: 10, color: C.inkFaint },
  costRegular: { fontFamily: F.mono, fontSize: 11, color: C.inkFaint, textDecorationLine: 'line-through' },
  // Capped so long renewal text ("was due 31 days ago · …") wraps instead of squeezing the name.
  right: { alignItems: 'flex-end', maxWidth: '48%' },
  renewal: { fontFamily: F.mono, fontSize: 10, color: C.inkSoft, marginTop: 2, textAlign: 'right' },
  renewalUrgent: { fontFamily: F.monoSemi, color: C.vermillion },
  renewalOverdue: { color: C.vermillionDeep },
  bottom: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6,
    borderTopWidth: 1, borderStyle: 'dashed', borderColor: C.line, marginTop: 10, paddingTop: 8,
  },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  paidBadge: { borderWidth: 1.5, paddingHorizontal: 8, paddingVertical: 3 },
  paidText: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5 },
  notStarted: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, color: C.inkSoft, borderWidth: 1, borderColor: C.inkFaint, paddingHorizontal: 8, paddingVertical: 3 },
  trial: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, color: C.forest, borderWidth: 1, borderColor: C.forest, paddingHorizontal: 8, paddingVertical: 3 },
  promo: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, color: C.gold, borderWidth: 1, borderColor: C.gold, paddingHorizontal: 8, paddingVertical: 3 },
  stamp: {
    fontFamily: F.displayBlack, fontSize: 11, letterSpacing: 2, color: 'rgba(217,79,43,0.7)',
    borderWidth: 2, borderColor: 'rgba(217,79,43,0.7)', paddingHorizontal: 6, paddingVertical: 1,
    transform: [{ rotate: '-3deg' }],
  },
  dates: { fontFamily: F.mono, fontSize: 9, color: C.inkFaint },
});
