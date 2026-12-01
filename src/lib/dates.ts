import {
  addDays, addMonths, addYears, differenceInCalendarDays, differenceInCalendarMonths, format, isBefore, isSameDay, parseISO, startOfDay,
} from 'date-fns';
import type { Subscription } from './types';

export function today(): Date {
  return startOfDay(new Date());
}

/**
 * Today's LOCAL calendar date as yyyy-MM-dd. Never derive "today" from
 * toISOString() — that's UTC, which is still *yesterday* until 2 a.m. CEST,
 * and a UTC paid date compared against local cycle starts breaks isPaid().
 */
export function todayISO(): string {
  return format(today(), 'yyyy-MM-dd');
}

/** Has this subscription's end date passed? */
export function isExpired(sub: Subscription): boolean {
  if (!sub.end_date) return false;
  return isBefore(parseISO(sub.end_date), today());
}

/** Has this subscription's billing period begun yet? Inclusive — it has
 * started ON its start_date itself (mirrors currentCycleStart flooring
 * at start_date on that same day). */
export function hasStarted(sub: Subscription): boolean {
  return !isBefore(today(), startOfDay(parseISO(sub.start_date)));
}

/**
 * Free trials sit BEFORE start_date: a trial runs from trial_start_date up to
 * (not including) start_date, the first paid day. All billing logic keeps
 * counting from start_date, so during a trial the subscription simply hasn't
 * started yet — nothing is overdue, History has no cycles, and nextRenewal()
 * is the first charge. Purely date-based; callers gate on status as usual.
 */
export function isInTrial(sub: Subscription): boolean {
  if (!sub.trial_start_date) return false;
  return !isBefore(today(), startOfDay(parseISO(sub.trial_start_date))) && !hasStarted(sub);
}

export type TrialPreset = 'none' | '7d' | '1m' | 'custom';

/** First paid day (yyyy-MM-dd) for a trial starting on trialStart. "1 month" is
 * a calendar month (31 Jan → 28 Feb), not 30 days. */
export function trialEndDate(trialStart: string, preset: Exclude<TrialPreset, 'none'>, customDays: number): string {
  const d = parseISO(trialStart);
  const end = preset === '1m' ? addMonths(d, 1) : addDays(d, preset === '7d' ? 7 : customDays);
  return format(end, 'yyyy-MM-dd');
}

/** Which trial option a saved subscription corresponds to (for the edit form). */
export function trialPresetOf(sub: Pick<Subscription, 'trial_start_date' | 'start_date'>): { preset: TrialPreset; days: number } {
  if (!sub.trial_start_date) return { preset: 'none', days: 0 };
  const trialStart = parseISO(sub.trial_start_date);
  const start = parseISO(sub.start_date);
  const days = differenceInCalendarDays(start, trialStart);
  if (days === 7) return { preset: '7d', days };
  if (isSameDay(addMonths(trialStart, 1), start)) return { preset: '1m', days };
  return { preset: 'custom', days };
}

export type PromoPreset = 'none' | '1m' | '3m' | '6m' | '1y' | 'custom';

/**
 * Exclusive cutoff date (yyyy-MM-dd) when promotional pricing ends and regular
 * `cost` begins. Cycles with `cycle_start < promo_end_date` bill at `promo_cost`.
 */
export function promoEndDate(
  startDate: string,
  preset: Exclude<PromoPreset, 'none'>,
  customMonths: number,
): string {
  const d = parseISO(startDate);
  const months = preset === '1m' ? 1 : preset === '3m' ? 3 : preset === '6m' ? 6 : preset === '1y' ? 12 : customMonths;
  return format(addMonths(d, months), 'yyyy-MM-dd');
}

/** Which promotion option a saved subscription corresponds to (for the edit form). */
export function promoPresetOf(
  sub: Pick<Subscription, 'promo_cost' | 'promo_end_date' | 'start_date'>,
): { preset: PromoPreset; months: number } {
  if (sub.promo_cost == null || !sub.promo_end_date) return { preset: 'none', months: 0 };
  const start = parseISO(sub.start_date);
  const end = parseISO(sub.promo_end_date);
  const months = Math.max(1, differenceInCalendarMonths(end, start));
  if (isSameDay(addMonths(start, 1), end)) return { preset: '1m', months: 1 };
  if (isSameDay(addMonths(start, 3), end)) return { preset: '3m', months: 3 };
  if (isSameDay(addMonths(start, 6), end)) return { preset: '6m', months: 6 };
  if (isSameDay(addMonths(start, 12), end)) return { preset: '1y', months: 12 };
  return { preset: 'custom', months };
}

/**
 * Is promotional pricing still in effect (`today < promo_end_date`)?
 * Purely date-based (mirrors isInTrial); callers gate on status/isExpired as usual.
 */
export function isInPromo(sub: Subscription): boolean {
  if (sub.promo_cost == null || !sub.promo_end_date || sub.billing_cycle === 'lifetime') return false;
  return isBefore(today(), startOfDay(parseISO(sub.promo_end_date)));
}

/**
 * Cost for a specific billing cycle (identified by its `cycle_start`).
 * Cycles starting strictly before `promo_end_date` bill at `promo_cost`;
 * cycles on or after `promo_end_date` bill at regular `cost`.
 */
export function cycleCost(sub: Subscription, cycleStart: Date | string): number {
  if (sub.promo_cost != null && sub.promo_end_date && sub.billing_cycle !== 'lifetime') {
    const cs = typeof cycleStart === 'string' ? startOfDay(parseISO(cycleStart)) : startOfDay(cycleStart);
    if (isBefore(cs, startOfDay(parseISO(sub.promo_end_date)))) {
      return Number(sub.promo_cost);
    }
  }
  return Number(sub.cost);
}

/** Cost of the subscription's current (or first upcoming) billing cycle. */
export function effectiveCost(sub: Subscription): number {
  return cycleCost(sub, currentCycleStart(sub));
}

/**
 * Is `renewalDate` the first full-price billing cycle right after a promotion ends?
 * Advances forward from `start_date` so month-end anchors (31 Jan → 28 Feb) match
 * `nextRenewal()` and `allCycleStarts()` without reverse-month drift.
 */
export function isFirstFullPriceCycle(sub: Subscription, renewalDate: Date): boolean {
  if (sub.promo_cost == null || !sub.promo_end_date || sub.billing_cycle === 'lifetime') return false;
  const promoEnd = startOfDay(parseISO(sub.promo_end_date));
  const start = startOfDay(parseISO(sub.start_date));
  const r = startOfDay(renewalDate);
  if (isBefore(r, promoEnd) || !isBefore(start, promoEnd)) return false;
  for (let i = 1; ; i++) {
    const cs = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
    if (!isBefore(cs, promoEnd)) return isSameDay(r, cs);
  }
}

/**
 * Next date the subscription bills, advancing from start_date by its cycle.
 * When `paidCycles` is provided and today's billing cycle is already paid,
 * advances past today to the next scheduled billing date so countdowns and
 * reminders reflect the next unpaid charge instead of staying on "renews today".
 * Returns null for lifetime plans, expired, cancelled, or non-renewing subs.
 */
export function nextRenewal(sub: Subscription, paidCycles?: { has(key: string): boolean }): Date | null {
  if (sub.billing_cycle === 'lifetime') return null;
  if (sub.status !== 'active' || isExpired(sub)) return null;

  const start = startOfDay(parseISO(sub.start_date));
  const now = today();
  let next = start;
  let i = 0;
  while (isBefore(next, now)) {
    i += 1;
    next = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
  }
  if (paidCycles && isSameDay(next, now) && paidCycles.has(cycleKey(sub.id, format(next, 'yyyy-MM-dd')))) {
    i += 1;
    next = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
  }
  if (sub.end_date && isBefore(startOfDay(parseISO(sub.end_date)), next)) return null;
  if (!sub.auto_renew && i > 0) return null; // won't renew again
  return next;
}

/**
 * Start of the billing cycle we are currently in (most recent billing date <= today,
 * floored at start_date before the subscription begins). The renewal day itself
 * starts the new cycle (`next <= now`), matching `start_date` on day 1 so a
 * renewal due today can be marked paid immediately on both Ledger and History.
 * Lifetime and non-auto-renewing subscriptions only ever have one cycle at `start_date`.
 */
export function currentCycleStart(sub: Subscription): Date {
  const start = startOfDay(parseISO(sub.start_date));
  if (sub.billing_cycle === 'lifetime' || !sub.auto_renew) return start;
  const now = today();
  let prev = start;
  for (let i = 1; ; i++) {
    const next = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
    if (isBefore(now, next)) return prev; // stop once next is strictly in the future (next > now)
    prev = next;
  }
}

/** Key identifying one paid billing cycle in a paidCycles lookup. */
export function cycleKey(subId: string, cycleStart: string): string {
  return `${subId}:${cycleStart}`;
}

/**
 * Has the current billing cycle been paid? Derived from the payment history —
 * the single source of truth — not a denormalized field: a cycle is paid iff a
 * payment record exists for it. `paidCycles` is any `.has(key)` lookup built
 * from those records (the store passes a Map of key → paid_on; the server
 * reminder job a Set of keys). Lifetime subs have one cycle keyed at their
 * start date, so this works for them too.
 */
export function isPaid(sub: Subscription, paidCycles: { has(key: string): boolean }): boolean {
  return paidCycles.has(cycleKey(sub.id, format(currentCycleStart(sub), 'yyyy-MM-dd')));
}

export function daysUntil(date: Date): number {
  return differenceInCalendarDays(date, today());
}

/**
 * Is the subscription's current billing cycle overdue? Mirrors reminders.ts's
 * overdue rule exactly (reminders.ts calls this directly), so the Ledger
 * badge/text, History, and the bell can never drift apart. Excludes lifetime
 * (currentCycleStart is always in the past for it, since it never renews —
 * without this guard it would show "Overdue" forever), any non-active status
 * (paused/cancelled — pausing silences the bell the same way cancelling
 * always has; a paused sub isn't something you should be nagged to pay right
 * now), and expired subscriptions. Naturally returns false for a not-yet-started
 * sub (currentCycleStart floors at a future start_date, so daysUntil(currentCycleStart)
 * is never negative there).
 */
export function isOverdue(sub: Subscription, paidCycles: { has(key: string): boolean }): boolean {
  if (sub.status !== 'active' || sub.billing_cycle === 'lifetime' || isExpired(sub)) return false;
  if (isPaid(sub, paidCycles)) return false;
  return daysUntil(currentCycleStart(sub)) < 0;
}

/**
 * Is the subscription's current billing cycle due today and still unpaid?
 * Excludes lifetime, paused/cancelled, and expired subscriptions — same
 * lifecycle guards as isOverdue(). Naturally false before start_date.
 */
export function isDueToday(sub: Subscription, paidCycles: { has(key: string): boolean }): boolean {
  if (sub.status !== 'active' || sub.billing_cycle === 'lifetime' || isExpired(sub)) return false;
  if (isPaid(sub, paidCycles)) return false;
  return daysUntil(currentCycleStart(sub)) === 0;
}

/**
 * Current active normalized monthly cost (Stats A):
 * 0 for inactive, expired, lifetime, or free-trial subscriptions ($0 right now);
 * otherwise `effectiveCost(sub)` (yearly / 12) so active promotions reflect the
 * discounted rate currently being paid and switch to full `cost` once over.
 */
export function monthlyCost(sub: Subscription): number {
  if (sub.status !== 'active' || isExpired(sub) || isInTrial(sub)) return 0;
  if (sub.billing_cycle === 'monthly') return effectiveCost(sub);
  if (sub.billing_cycle === 'yearly') return effectiveCost(sub) / 12;
  return 0;
}

/**
 * Projected spend over the next 12 months (Stats A):
 * Sums the actual `cycleCost` of each scheduled billing cycle in the upcoming
 * 1-year window, accounting for remaining promo cycles, free trials, `auto_renew`,
 * and `end_date` (e.g. 3 × $5 + 9 × $20 = $195).
 */
export function annualCost(sub: Subscription): number {
  if (sub.status !== 'active' || isExpired(sub) || sub.billing_cycle === 'lifetime') return 0;
  const start = startOfDay(parseISO(sub.start_date));
  const endDate = sub.end_date ? startOfDay(parseISO(sub.end_date)) : null;

  if (!hasStarted(sub)) {
    const horizon = addYears(today(), 1);
    let sum = 0;
    for (let i = 0; ; i++) {
      if (!sub.auto_renew && i > 0) break;
      const cs = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
      if (!isBefore(cs, horizon)) break;
      if (endDate && isBefore(endDate, cs)) break;
      sum += cycleCost(sub, cs);
    }
    return sum;
  }

  const current = currentCycleStart(sub);
  if (!sub.auto_renew) {
    return endDate && isBefore(endDate, start) ? 0 : cycleCost(sub, start);
  }
  const maxCycles = sub.billing_cycle === 'monthly' ? 12 : 1;
  let startIdx = 0;
  while (isBefore(sub.billing_cycle === 'monthly' ? addMonths(start, startIdx) : addYears(start, startIdx), current)) {
    startIdx++;
  }
  let sum = 0;
  for (let k = 0; k < maxCycles; k++) {
    const cs = sub.billing_cycle === 'monthly' ? addMonths(start, startIdx + k) : addYears(start, startIdx + k);
    if (endDate && isBefore(endDate, cs)) break;
    sum += cycleCost(sub, cs);
  }
  return sum;
}

/**
 * All past billing cycle start dates for a subscription, newest first.
 * Includes the current in-progress cycle so the user can mark it paid.
 * Returns [] for lifetime plans, before the subscription has started, once
 * paused or cancelled (existing payment_history records are untouched —
 * this only stops synthesizing new unpaid rows for cycles that keep
 * "occurring" purely because time passed while non-active), and once
 * expired. For a non-auto-renewing subscription, stops after its one and
 * only cycle — there was never going to be a second one to be unpaid for.
 */
export function allCycleStarts(sub: Subscription): string[] {
  if (sub.billing_cycle === 'lifetime') return [];
  if (!hasStarted(sub)) return []; // nothing to synthesize before the subscription begins
  if (sub.status !== 'active' || isExpired(sub)) return [];
  const start = startOfDay(parseISO(sub.start_date));
  const current = sub.auto_renew ? currentCycleStart(sub) : start;
  const result: string[] = [];
  let i = 0;
  let cs = start;
  while (!isBefore(current, cs)) {
    result.push(format(cs, 'yyyy-MM-dd'));
    i++;
    cs = sub.billing_cycle === 'monthly' ? addMonths(start, i) : addYears(start, i);
  }
  return result.reverse();
}

export function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return format(parseISO(iso), 'd MMM yyyy');
}

export function fmtMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/**
 * Ledger row text + urgency for a subscription, given its payment history.
 * Used by SubscriptionRow.tsx — kept here, not in the component, so it stays
 * plain testable date logic and the Ledger remains a thin view over dates.ts,
 * same as History and the bell.
 */
export function renewalText(
  sub: Subscription,
  paidCycles: { has(key: string): boolean },
): { text: string; urgent: boolean; overdue: boolean } {
  if (isExpired(sub)) return { text: `expired ${fmtDate(sub.end_date)}`, urgent: false, overdue: false };
  if (sub.status === 'cancelled') return { text: 'cancelled', urgent: false, overdue: false };
  if (sub.status === 'paused') return { text: 'paused', urgent: false, overdue: false };
  if (sub.billing_cycle === 'lifetime') return { text: `owned since ${fmtDate(sub.start_date)}`, urgent: false, overdue: false };

  if (isInTrial(sub)) {
    const firstCharge = parseISO(sub.start_date);
    const days = daysUntil(firstCharge); // always >= 1 while in trial
    return {
      text: `trial ends ${days === 1 ? 'tomorrow' : `in ${days}d`} · first charge ${format(firstCharge, 'd MMM')}`,
      urgent: days <= sub.reminder_days,
      overdue: false,
    };
  }

  if (isOverdue(sub, paidCycles)) {
    const daysAgo = -daysUntil(currentCycleStart(sub));
    return {
      text: `was due ${daysAgo === 1 ? 'yesterday' : `${daysAgo} days ago`} · ${format(currentCycleStart(sub), 'd MMM yyyy')}`,
      urgent: true,
      overdue: true,
    };
  }

  const next = nextRenewal(sub, paidCycles);
  if (!next) return { text: sub.auto_renew ? 'no further renewal' : 'auto-renew off', urgent: false, overdue: false };
  const days = daysUntil(next);
  if (days > 0 && isFirstFullPriceCycle(sub, next)) {
    return {
      text: `promo ends ${days === 1 ? 'tomorrow' : `in ${days}d`} · ${fmtMoney(Number(sub.cost), sub.currency)} from ${format(next, 'd MMM')}`,
      urgent: days <= sub.reminder_days,
      overdue: false,
    };
  }
  return {
    text: `renews ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days}d`} · ${format(next, 'd MMM')}`,
    urgent: days <= sub.reminder_days,
    overdue: false,
  };
}
