import type { Subscription } from './types';
import {
  nextRenewal, daysUntil, fmtMoney, isExpired, currentCycleStart, isOverdue, isInTrial,
  cycleCost, isFirstFullPriceCycle,
} from './dates';
import { format, parseISO } from 'date-fns';

export interface AppNotification {
  id: string;          // stable per sub + date, so dismissals persist
  subId: string;
  title: string;
  detail: string;
  dueInDays: number;
  kind: 'renewal' | 'trial' | 'promo' | 'ending' | 'expired' | 'overdue';
}

/**
 * Build the live notification list from subscriptions.
 * Pure (date-fns only) — shared by the in-app panel and the server-side
 * email reminder job (server/remind.ts), so the two can never drift apart.
 * `paidCycles` is the payment-history lookup isPaid() reads (see dates.ts);
 * both callers must build it from the same records the store/job load.
 */
export function buildNotifications(subs: Subscription[], paidCycles: { has(key: string): boolean }): AppNotification[] {
  const out: AppNotification[] = [];
  for (const s of subs) {
    if (s.status === 'cancelled') continue;

    const renewal = nextRenewal(s, paidCycles);
    if (renewal) {
      const days = daysUntil(renewal);
      if (days <= s.reminder_days && isInTrial(s)) {
        // During a trial the next renewal IS the first charge — say so instead
        // of a plain renewal notice (never both for the same date).
        out.push({
          id: `trial:${s.id}:${format(renewal, 'yyyy-MM-dd')}`,
          subId: s.id,
          kind: 'trial',
          dueInDays: days,
          title: `${s.name} free trial ends ${days === 1 ? 'tomorrow' : `in ${days} days`}`,
          detail: `${fmtMoney(cycleCost(s, renewal), s.currency)} · ${s.billing_cycle} from ${format(renewal, 'd MMM yyyy')}`,
        });
      } else if (days <= s.reminder_days && isFirstFullPriceCycle(s, renewal)) {
        // Transition from promotional pricing to full regular cost — warn with
        // both prices and keep one stable `promo:` id across the reminder window.
        out.push({
          id: `promo:${s.id}:${format(renewal, 'yyyy-MM-dd')}`,
          subId: s.id,
          kind: 'promo',
          dueInDays: days,
          title: days === 0
            ? `${s.name} promo ends today — full price due`
            : `${s.name} promo ends ${days === 1 ? 'tomorrow' : `in ${days} days`}`,
          detail: `${fmtMoney(Number(s.promo_cost), s.currency)} → ${fmtMoney(Number(s.cost), s.currency)} · ${s.billing_cycle} ${days === 0 ? '·' : 'from'} ${format(renewal, 'd MMM yyyy')}`,
        });
      } else if (days <= s.reminder_days) {
        out.push({
          id: `renewal:${s.id}:${format(renewal, 'yyyy-MM-dd')}`,
          subId: s.id,
          kind: 'renewal',
          dueInDays: days,
          title: `${s.name} renews ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`,
          detail: `${fmtMoney(cycleCost(s, renewal), s.currency)} · ${s.billing_cycle} · ${format(renewal, 'd MMM yyyy')}`,
        });
      }
    }

    if (s.end_date) {
      if (isExpired(s)) {
        out.push({
          id: `expired:${s.id}:${s.end_date}`,
          subId: s.id, kind: 'expired', dueInDays: 0,
          title: `${s.name} has expired`,
          detail: `Ended ${format(parseISO(s.end_date), 'd MMM yyyy')}`,
        });
      } else {
        const days = daysUntil(parseISO(s.end_date));
        if (days <= s.reminder_days) {
          out.push({
            id: `ending:${s.id}:${s.end_date}`,
            subId: s.id, kind: 'ending', dueInDays: days,
            title: `${s.name} ends ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}`,
            detail: `End date ${format(parseISO(s.end_date), 'd MMM yyyy')}`,
          });
        }
      }
    }
  }
  // Overdue: same rule as isOverdue() in dates.ts, shared with the Ledger
  // badge/text and History's red styling so all four can never drift apart.
  for (const s of subs) {
    if (!isOverdue(s, paidCycles)) continue;
    const cycleStart = currentCycleStart(s);
    const daysAgo = -daysUntil(cycleStart); // positive = days since billing date
    out.push({
      id: `overdue:${s.id}:${format(cycleStart, 'yyyy-MM-dd')}`,
      subId: s.id,
      kind: 'overdue',
      dueInDays: -daysAgo, // negative so it sorts before upcoming items
      title: `${s.name} — payment overdue`,
      detail: `${fmtMoney(cycleCost(s, cycleStart), s.currency)} was due ${daysAgo === 1 ? 'yesterday' : `${daysAgo} days ago`} · ${format(cycleStart, 'd MMM yyyy')}`,
    });
  }

  return out.sort((a, b) => a.dueInDays - b.dueInDays);
}
