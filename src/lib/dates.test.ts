import { describe, it, expect, afterEach, vi } from 'vitest';
import { addMonths, addYears, format } from 'date-fns';
import type { Subscription } from './types';
import {
  currentCycleStart, nextRenewal, isPaid, cycleKey, allCycleStarts,
  isExpired, daysUntil, monthlyCost, annualCost, todayISO, hasStarted, isOverdue, isDueToday,
  isInTrial, trialEndDate, trialPresetOf,
  isInPromo, promoEndDate, promoPresetOf, cycleCost, effectiveCost, isFirstFullPriceCycle,
} from './dates';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2025-12-25', trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null,
    email: '', payment_method: '', website_url: '', auto_renew: true, status: 'active',
    reminder_days: 7, notes: '', color: '#000', created_at: '', updated_at: '',
    ...overrides,
  };
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd');

// Freeze "today" so the cycle math is deterministic. Local noon (no `Z`) keeps
// startOfDay(new Date()) on the intended calendar day in any timezone.
function freezeToday(dateStr: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${dateStr}T12:00:00`));
}
afterEach(() => vi.useRealTimers());

describe('currentCycleStart', () => {
  it('is the last billing day, mid-cycle', () => {
    freezeToday('2026-07-10');
    expect(iso(currentCycleStart(mkSub()))).toBe('2026-06-25');
  });

  it('on the renewal day itself, advances to the STARTING cycle so today can be marked paid', () => {
    freezeToday('2026-07-25');
    expect(iso(currentCycleStart(mkSub()))).toBe('2026-07-25');
  });

  it('stays on that same cycle the day after the renewal day', () => {
    freezeToday('2026-07-26');
    expect(iso(currentCycleStart(mkSub()))).toBe('2026-07-25');
  });

  it('is the start date on the very first day', () => {
    freezeToday('2025-12-25');
    expect(iso(currentCycleStart(mkSub()))).toBe('2025-12-25');
  });

  it('is the start date for lifetime and non-auto-renewing subs', () => {
    freezeToday('2026-07-25');
    expect(iso(currentCycleStart(mkSub({ billing_cycle: 'lifetime', start_date: '2020-01-01' })))).toBe('2020-01-01');
    expect(iso(currentCycleStart(mkSub({ auto_renew: false })))).toBe('2025-12-25');
  });
});

describe('nextRenewal', () => {
  it('is today on the renewal day when unpaid ("renews today")', () => {
    freezeToday('2026-07-25');
    expect(iso(nextRenewal(mkSub())!)).toBe('2026-07-25');
    expect(iso(nextRenewal(mkSub(), new Set([cycleKey('sub-1', '2026-06-25')]))!)).toBe('2026-07-25');
  });

  it('advances to the next cycle on the renewal day once today\'s cycle is paid', () => {
    freezeToday('2026-07-25');
    const paid = new Set([cycleKey('sub-1', '2026-07-25')]);
    expect(iso(nextRenewal(mkSub(), paid)!)).toBe('2026-08-25');
  });

  it('returns null once a non-auto-renewing sub\'s single cycle is paid on its start date', () => {
    freezeToday('2025-12-25');
    const sub = mkSub({ auto_renew: false });
    expect(iso(nextRenewal(sub, new Set())!)).toBe('2025-12-25');
    expect(nextRenewal(sub, new Set([cycleKey('sub-1', '2025-12-25')]))).toBeNull();
  });

  it('returns null on the renewal day once paid if the following cycle passes end_date', () => {
    freezeToday('2026-07-25');
    const sub = mkSub({ end_date: '2026-08-01' });
    expect(iso(nextRenewal(sub, new Set())!)).toBe('2026-07-25');
    expect(nextRenewal(sub, new Set([cycleKey('sub-1', '2026-07-25')]))).toBeNull();
  });

  it('is the next billing day, mid-cycle', () => {
    freezeToday('2026-07-10');
    expect(iso(nextRenewal(mkSub())!)).toBe('2026-07-25');
  });

  it('is null for lifetime, paused, cancelled, and expired subs', () => {
    freezeToday('2026-07-10');
    expect(nextRenewal(mkSub({ billing_cycle: 'lifetime' }))).toBeNull();
    expect(nextRenewal(mkSub({ status: 'paused' }))).toBeNull();
    expect(nextRenewal(mkSub({ status: 'cancelled' }))).toBeNull();
    expect(nextRenewal(mkSub({ end_date: '2026-01-01' }))).toBeNull();
  });

  it('is null once a non-auto-renewing sub has passed its first cycle', () => {
    freezeToday('2026-07-10');
    expect(nextRenewal(mkSub({ auto_renew: false }))).toBeNull();
  });
});

// Relationship between currentCycleStart and nextRenewal:
// - On a billing day while unpaid, both equal today (the cycle due today).
// - Once paid on the billing day, or on any mid-cycle day, nextRenewal is currentCycleStart + 1 period.
describe('relationship between currentCycleStart and nextRenewal', () => {
  for (const cycle of ['monthly', 'yearly'] as const) {
    it(`${cycle}: mid-cycle and paid renewal day advance by one period; unpaid renewal day equals today`, () => {
      const sub = mkSub({ billing_cycle: cycle, start_date: '2025-12-25' });
      const advance = cycle === 'monthly' ? addMonths : addYears;
      const renewalDay = cycle === 'monthly' ? '2026-07-25' : '2026-12-25';

      freezeToday('2026-07-10');
      expect(iso(advance(currentCycleStart(sub), 1))).toBe(iso(nextRenewal(sub, new Set())!));

      freezeToday(renewalDay);
      expect(iso(currentCycleStart(sub))).toBe(renewalDay);
      expect(iso(nextRenewal(sub, new Set())!)).toBe(renewalDay);
      const paid = new Set([cycleKey(sub.id, renewalDay)]);
      expect(iso(advance(currentCycleStart(sub), 1))).toBe(iso(nextRenewal(sub, paid)!));
    });
  }
});

describe('isPaid (payment-history lookup, single source of truth)', () => {
  it('is true when the current cycle has a payment record', () => {
    freezeToday('2026-07-25'); // current cycle is 2026-07-25
    const paid = new Set([cycleKey('sub-1', '2026-07-25')]);
    expect(isPaid(mkSub(), paid)).toBe(true);
  });

  it('is false on the renewal day when only the previous cycle was paid', () => {
    freezeToday('2026-07-25');
    const paid = new Set([cycleKey('sub-1', '2026-06-25')]);
    expect(isPaid(mkSub(), paid)).toBe(false);
  });

  it('ignores last_paid_date entirely', () => {
    freezeToday('2026-07-25');
    // A subscription with last_paid_date set but no matching payment record is NOT paid.
    expect(isPaid(mkSub({ last_paid_date: '2026-07-25' }), new Set())).toBe(false);
  });

  it('works with a Map lookup as well as a Set', () => {
    freezeToday('2026-07-25');
    const paid = new Map([[cycleKey('sub-1', '2026-07-25'), '2026-07-25']]);
    expect(isPaid(mkSub(), paid)).toBe(true);
  });
});

describe('hasStarted', () => {
  it('is true on the start date itself (inclusive)', () => {
    freezeToday('2025-12-25');
    expect(hasStarted(mkSub())).toBe(true);
  });

  it('is true well after the start date', () => {
    freezeToday('2026-07-25');
    expect(hasStarted(mkSub())).toBe(true);
  });

  it('is false the day before the start date', () => {
    freezeToday('2025-12-24');
    expect(hasStarted(mkSub())).toBe(false);
  });
});

describe('isOverdue', () => {
  it('is true when the current cycle is strictly past and unpaid', () => {
    freezeToday('2026-07-26'); // currentCycleStart advances to 2026-07-25 (1 day ago)
    expect(isOverdue(mkSub(), new Set())).toBe(true);
  });

  it('is false once the current cycle is paid', () => {
    freezeToday('2026-07-26');
    const paid = new Set([cycleKey('sub-1', '2026-07-25')]);
    expect(isOverdue(mkSub(), paid)).toBe(false);
  });

  it('is false on the billing day itself — due today, not overdue', () => {
    freezeToday('2026-07-25'); // == currentCycleStart; daysUntil === 0, not < 0
    expect(isOverdue(mkSub(), new Set())).toBe(false);
  });

  it('is never true for lifetime subs, even decades unpaid', () => {
    freezeToday('2026-07-26');
    expect(isOverdue(mkSub({ billing_cycle: 'lifetime', start_date: '2000-01-01' }), new Set())).toBe(false);
  });

  it('is never true for cancelled subs', () => {
    freezeToday('2026-07-26');
    expect(isOverdue(mkSub({ status: 'cancelled' }), new Set())).toBe(false);
  });

  it('is never true for paused subs, even with an objectively past-due cycle', () => {
    freezeToday('2026-07-26');
    expect(isOverdue(mkSub({ status: 'paused' }), new Set())).toBe(false);
  });

  it('is never true for expired subs', () => {
    freezeToday('2026-07-26');
    expect(isOverdue(mkSub({ end_date: '2026-07-01' }), new Set())).toBe(false);
  });

  it('is false for a subscription that has not started yet', () => {
    freezeToday('2026-07-25');
    expect(isOverdue(mkSub({ start_date: '2026-08-01' }), new Set())).toBe(false);
  });
});

describe('isDueToday', () => {
  it('is true on an ongoing renewal day when today\'s cycle is unpaid (even if previous cycle was paid)', () => {
    freezeToday('2026-07-25');
    const paidPrev = new Set([cycleKey('sub-1', '2026-06-25')]);
    expect(isDueToday(mkSub(), paidPrev)).toBe(true);
  });

  it('is false once today\'s cycle is marked paid', () => {
    freezeToday('2026-07-25');
    const paidToday = new Set([cycleKey('sub-1', '2026-07-25')]);
    expect(isDueToday(mkSub(), paidToday)).toBe(false);
  });

  it('is false the day after the billing day (becomes overdue instead)', () => {
    freezeToday('2026-07-26');
    expect(isDueToday(mkSub(), new Set())).toBe(false);
    expect(isOverdue(mkSub(), new Set())).toBe(true);
  });

  it('is false before start_date and for lifetime, paused, cancelled, and expired subs', () => {
    freezeToday('2026-07-25');
    expect(isDueToday(mkSub({ start_date: '2026-08-01' }), new Set())).toBe(false);
    expect(isDueToday(mkSub({ billing_cycle: 'lifetime', start_date: '2026-07-25' }), new Set())).toBe(false);
    expect(isDueToday(mkSub({ status: 'paused' }), new Set())).toBe(false);
    expect(isDueToday(mkSub({ status: 'cancelled' }), new Set())).toBe(false);
    expect(isDueToday(mkSub({ end_date: '2026-07-01' }), new Set())).toBe(false);
  });
});

describe('allCycleStarts', () => {
  it('lists every cycle start up to the current one, newest first', () => {
    freezeToday('2026-03-10'); // start 2025-12-25 → cycles: 12-25, 01-25, 02-25
    expect(allCycleStarts(mkSub())).toEqual(['2026-02-25', '2026-01-25', '2025-12-25']);
  });

  it('already includes the new cycle ON the renewal day itself so History can mark it paid', () => {
    freezeToday('2026-02-25');
    expect(allCycleStarts(mkSub())).toEqual(['2026-02-25', '2026-01-25', '2025-12-25']);
  });

  it('is empty for lifetime subs', () => {
    freezeToday('2026-07-25');
    expect(allCycleStarts(mkSub({ billing_cycle: 'lifetime' }))).toEqual([]);
  });

  it('is empty when the subscription has not started yet', () => {
    freezeToday('2026-07-25');
    expect(allCycleStarts(mkSub({ start_date: '2026-08-01' }))).toEqual([]);
  });

  it('includes exactly the start date on the very first day', () => {
    freezeToday('2025-12-25');
    expect(allCycleStarts(mkSub())).toEqual(['2025-12-25']);
  });

  it('is empty for a paused subscription, even one with a long unpaid history', () => {
    freezeToday('2026-07-25'); // would otherwise list several past cycles
    expect(allCycleStarts(mkSub({ status: 'paused' }))).toEqual([]);
  });

  it('is empty for a cancelled subscription', () => {
    freezeToday('2026-07-25');
    expect(allCycleStarts(mkSub({ status: 'cancelled' }))).toEqual([]);
  });

  it('is empty for an expired subscription', () => {
    freezeToday('2026-07-25');
    expect(allCycleStarts(mkSub({ end_date: '2026-07-01' }))).toEqual([]);
  });

  it('caps at exactly the first cycle for a non-auto-renewing subscription, no matter how far past today is', () => {
    freezeToday('2026-07-25'); // would otherwise be several cycles past start
    expect(allCycleStarts(mkSub({ auto_renew: false }))).toEqual(['2025-12-25']);
  });
});

describe('misc helpers', () => {
  it('cycleKey joins id and cycle start', () => {
    expect(cycleKey('a', '2026-06-25')).toBe('a:2026-06-25');
  });

  it('isExpired reflects the end date', () => {
    freezeToday('2026-07-25');
    expect(isExpired(mkSub({ end_date: '2026-07-01' }))).toBe(true);
    expect(isExpired(mkSub({ end_date: '2026-08-01' }))).toBe(false);
    expect(isExpired(mkSub({ end_date: null }))).toBe(false);
  });

  it('daysUntil counts calendar days', () => {
    freezeToday('2026-07-25');
    expect(daysUntil(new Date('2026-07-28T12:00:00'))).toBe(3);
    expect(daysUntil(new Date('2026-07-25T12:00:00'))).toBe(0);
  });

  it('monthlyCost normalizes yearly and zeroes inactive/lifetime', () => {
    expect(monthlyCost(mkSub({ billing_cycle: 'monthly', cost: 12 }))).toBe(12);
    expect(monthlyCost(mkSub({ billing_cycle: 'yearly', cost: 120 }))).toBe(10);
    expect(monthlyCost(mkSub({ billing_cycle: 'lifetime', cost: 99 }))).toBe(0);
    expect(monthlyCost(mkSub({ status: 'paused', cost: 12 }))).toBe(0);
  });

  it('todayISO returns the frozen local date', () => {
    freezeToday('2026-07-25');
    expect(todayISO()).toBe('2026-07-25');
  });
});

describe('free trials (trial sits before start_date)', () => {
  // Signed up 2026-07-01 with a 7-day trial → first paid day 2026-07-08.
  const trialSub = (o: Partial<Subscription> = {}) =>
    mkSub({ trial_start_date: '2026-07-01', start_date: '2026-07-08', ...o });

  it('is in trial from the signup day up to the day before the first charge', () => {
    freezeToday('2026-07-01');
    expect(isInTrial(trialSub())).toBe(true);
    freezeToday('2026-07-07');
    expect(isInTrial(trialSub())).toBe(true);
  });

  it('is no longer in trial on the first charge day', () => {
    freezeToday('2026-07-08');
    expect(isInTrial(trialSub())).toBe(false);
  });

  it('is not in trial before the signup day, or without a trial at all', () => {
    freezeToday('2026-06-30');
    expect(isInTrial(trialSub())).toBe(false);
    freezeToday('2026-07-03');
    expect(isInTrial(mkSub({ start_date: '2026-07-08' }))).toBe(false);
  });

  it('during the trial: next renewal is the first charge, nothing overdue, no history cycles', () => {
    freezeToday('2026-07-05');
    const s = trialSub();
    expect(iso(nextRenewal(s)!)).toBe('2026-07-08');
    expect(isOverdue(s, new Set())).toBe(false);
    expect(allCycleStarts(s)).toEqual([]);
  });

  it('after the trial, cycles count from the first charge day', () => {
    freezeToday('2026-08-20');
    expect(iso(currentCycleStart(trialSub()))).toBe('2026-08-08');
  });

  it('trialEndDate: 7 days, a calendar month, and custom days', () => {
    expect(trialEndDate('2026-07-01', '7d', 0)).toBe('2026-07-08');
    expect(trialEndDate('2026-01-31', '1m', 0)).toBe('2026-02-28');
    expect(trialEndDate('2026-07-01', 'custom', 14)).toBe('2026-07-15');
  });

  it('trialPresetOf recognises each option from the saved dates', () => {
    expect(trialPresetOf({ trial_start_date: null, start_date: '2026-07-08' })).toEqual({ preset: 'none', days: 0 });
    expect(trialPresetOf({ trial_start_date: '2026-07-01', start_date: '2026-07-08' })).toEqual({ preset: '7d', days: 7 });
    expect(trialPresetOf({ trial_start_date: '2026-01-31', start_date: '2026-02-28' })).toEqual({ preset: '1m', days: 28 });
    expect(trialPresetOf({ trial_start_date: '2026-07-01', start_date: '2026-07-13' })).toEqual({ preset: 'custom', days: 12 });
  });
});

describe('promotional pricing (promo_cost + promo_end_date, Stats A)', () => {
  // $5/mo for 3 months starting 2026-12-01, then $20/mo from 2027-03-01.
  const promoSub = (o: Partial<Subscription> = {}) =>
    mkSub({ start_date: '2026-12-01', cost: 20, promo_cost: 5, promo_end_date: '2027-03-01', ...o });

  it('promoEndDate computes 1m, 3m, 6m, 1y, and custom calendar months', () => {
    expect(promoEndDate('2026-12-01', '1m', 0)).toBe('2027-01-01');
    expect(promoEndDate('2026-12-01', '3m', 0)).toBe('2027-03-01');
    expect(promoEndDate('2026-12-01', '6m', 0)).toBe('2027-06-01');
    expect(promoEndDate('2026-12-01', '1y', 0)).toBe('2027-12-01');
    expect(promoEndDate('2026-12-01', 'custom', 4)).toBe('2027-04-01');
    expect(promoEndDate('2026-01-31', '1m', 0)).toBe('2026-02-28');
  });

  it('promoPresetOf recognises presets and custom month lengths', () => {
    expect(promoPresetOf({ promo_cost: null, promo_end_date: null, start_date: '2026-12-01' })).toEqual({ preset: 'none', months: 0 });
    expect(promoPresetOf({ promo_cost: 5, promo_end_date: '2027-01-01', start_date: '2026-12-01' })).toEqual({ preset: '1m', months: 1 });
    expect(promoPresetOf({ promo_cost: 5, promo_end_date: '2027-03-01', start_date: '2026-12-01' })).toEqual({ preset: '3m', months: 3 });
    expect(promoPresetOf({ promo_cost: 5, promo_end_date: '2027-06-01', start_date: '2026-12-01' })).toEqual({ preset: '6m', months: 6 });
    expect(promoPresetOf({ promo_cost: 50, promo_end_date: '2027-12-01', start_date: '2026-12-01' })).toEqual({ preset: '1y', months: 12 });
    expect(promoPresetOf({ promo_cost: 5, promo_end_date: '2027-04-01', start_date: '2026-12-01' })).toEqual({ preset: 'custom', months: 4 });
  });

  it('isInPromo is true strictly before promo_end_date and false on/after it', () => {
    freezeToday('2026-12-01');
    expect(isInPromo(promoSub())).toBe(true);
    freezeToday('2027-02-28');
    expect(isInPromo(promoSub())).toBe(true);
    freezeToday('2027-03-01');
    expect(isInPromo(promoSub())).toBe(false);
  });

  it('cycleCost and effectiveCost charge promo_cost for cycles < promo_end_date and regular cost from promo_end_date onward', () => {
    const s = promoSub();
    expect(cycleCost(s, '2026-12-01')).toBe(5);
    expect(cycleCost(s, '2027-01-01')).toBe(5);
    expect(cycleCost(s, '2027-02-01')).toBe(5);
    expect(cycleCost(s, '2027-03-01')).toBe(20);
    expect(cycleCost(s, '2027-04-01')).toBe(20);

    freezeToday('2027-02-15');
    expect(effectiveCost(s)).toBe(5);
    freezeToday('2027-03-01');
    expect(effectiveCost(s)).toBe(20);
  });

  it('isFirstFullPriceCycle identifies the exact step-up billing date (including month-end anchors)', () => {
    const s = promoSub();
    expect(isFirstFullPriceCycle(s, new Date('2027-02-01T12:00:00'))).toBe(false);
    expect(isFirstFullPriceCycle(s, new Date('2027-03-01T12:00:00'))).toBe(true);
    expect(isFirstFullPriceCycle(s, new Date('2027-04-01T12:00:00'))).toBe(false);

    // Month-end 31 Jan → 28 Feb 1-month promo:
    const monthEnd = mkSub({ start_date: '2026-01-31', cost: 20, promo_cost: 5, promo_end_date: '2026-02-28' });
    expect(isFirstFullPriceCycle(monthEnd, new Date('2026-02-28T12:00:00'))).toBe(true);
    expect(isFirstFullPriceCycle(monthEnd, new Date('2026-03-31T12:00:00'))).toBe(false);
  });

  it('Stats A: monthlyCost reflects current active rate ($0 in free trial, promo_cost in promo, cost after) and annualCost projects next 12 months', () => {
    // 3 months × $5 + 9 months × $20 = $195 in month 1 of promo
    freezeToday('2026-12-01');
    expect(monthlyCost(promoSub())).toBe(5);
    expect(annualCost(promoSub())).toBe(195);

    // Month 2 of promo: 2 × $5 + 10 × $20 = $210
    freezeToday('2027-01-15');
    expect(monthlyCost(promoSub())).toBe(5);
    expect(annualCost(promoSub())).toBe(210);

    // Promo ended: $20/mo, 12 × $20 = $240
    freezeToday('2027-03-01');
    expect(monthlyCost(promoSub())).toBe(20);
    expect(annualCost(promoSub())).toBe(240);

    // Free trial (1 month): $0 right now, 11 charges in [today, today + 1y) = $220
    freezeToday('2026-12-01');
    const trial = mkSub({ trial_start_date: '2026-12-01', start_date: '2027-01-01', cost: 20 });
    expect(monthlyCost(trial)).toBe(0);
    expect(annualCost(trial)).toBe(220);
  });
});
