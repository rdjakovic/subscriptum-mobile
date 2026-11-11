import { describe, it, expect, afterEach, vi } from 'vitest';
import { addMonths, addYears, format } from 'date-fns';
import type { Subscription } from './types';
import {
  currentCycleStart, nextRenewal, isPaid, cycleKey, allCycleStarts,
  isExpired, daysUntil, monthlyCost, todayISO, hasStarted, isOverdue,
  isInTrial, trialEndDate, trialPresetOf,
} from './dates';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2025-12-25', trial_start_date: null, end_date: null, last_paid_date: null,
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

  it('on the renewal day itself, stays in the ENDING cycle (boundary fix)', () => {
    freezeToday('2026-07-25');
    expect(iso(currentCycleStart(mkSub()))).toBe('2026-06-25');
  });

  it('advances the day after the renewal day', () => {
    freezeToday('2026-07-26');
    expect(iso(currentCycleStart(mkSub()))).toBe('2026-07-25');
  });

  it('is the start date on the very first day', () => {
    freezeToday('2025-12-25');
    expect(iso(currentCycleStart(mkSub()))).toBe('2025-12-25');
  });

  it('is the start date for lifetime subs', () => {
    freezeToday('2026-07-25');
    expect(iso(currentCycleStart(mkSub({ billing_cycle: 'lifetime', start_date: '2020-01-01' })))).toBe('2020-01-01');
  });
});

describe('nextRenewal', () => {
  it('is today on the renewal day ("renews today")', () => {
    freezeToday('2026-07-25');
    expect(iso(nextRenewal(mkSub())!)).toBe('2026-07-25');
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

// The exact invariant the boundary bug violated: the current cycle's renewal
// must equal the next renewal on every day, including the billing day.
describe('invariant currentCycleStart + one period === nextRenewal', () => {
  for (const cycle of ['monthly', 'yearly'] as const) {
    for (const today of ['2026-07-10', '2026-07-25', '2026-07-26', '2027-01-01']) {
      it(`${cycle} on ${today}`, () => {
        freezeToday(today);
        const sub = mkSub({ billing_cycle: cycle, start_date: '2025-12-25' });
        const advance = cycle === 'monthly' ? addMonths : addYears;
        expect(iso(advance(currentCycleStart(sub), 1))).toBe(iso(nextRenewal(sub)!));
      });
    }
  }
});

describe('isPaid (payment-history lookup, single source of truth)', () => {
  it('is true when the current cycle has a payment record', () => {
    freezeToday('2026-07-25'); // current cycle is 2026-06-25
    const paid = new Set([cycleKey('sub-1', '2026-06-25')]);
    expect(isPaid(mkSub(), paid)).toBe(true);
  });

  it('is false when only a different cycle is paid', () => {
    freezeToday('2026-07-25');
    const paid = new Set([cycleKey('sub-1', '2026-05-25')]);
    expect(isPaid(mkSub(), paid)).toBe(false);
  });

  it('regression: on the renewal day a paid cycle reads paid AND renews today', () => {
    freezeToday('2026-07-25');
    const sub = mkSub();
    const paid = new Set([cycleKey(sub.id, '2026-06-25')]);
    expect(isPaid(sub, paid)).toBe(true);
    expect(iso(nextRenewal(sub)!)).toBe('2026-07-25');
  });

  it('ignores last_paid_date entirely', () => {
    freezeToday('2026-07-25');
    // A subscription with last_paid_date set but no matching payment record is NOT paid.
    expect(isPaid(mkSub({ last_paid_date: '2026-07-25' }), new Set())).toBe(false);
  });

  it('works with a Map lookup as well as a Set', () => {
    freezeToday('2026-07-25');
    const paid = new Map([[cycleKey('sub-1', '2026-06-25'), '2026-07-20']]);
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

  it('is false on the billing day itself — not due yet, no grace period needed', () => {
    freezeToday('2025-12-25'); // == start_date == currentCycleStart; daysUntil === 0, not < 0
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

describe('allCycleStarts', () => {
  it('lists every cycle start up to the current one, newest first', () => {
    freezeToday('2026-03-10'); // start 2025-12-25 → cycles: 12-25, 01-25, 02-25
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
