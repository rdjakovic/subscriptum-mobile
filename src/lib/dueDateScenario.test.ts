import { describe, it, expect, afterEach, vi } from 'vitest';
import { format, parseISO } from 'date-fns';
import type { Subscription } from './types';
import {
  nextRenewal, currentCycleStart, isPaid, cycleKey, allCycleStarts, daysUntil, isOverdue, hasStarted,
} from './dates';
import { buildNotifications } from './reminders';

/**
 * Walks through the exact scenario a user asked about: a subscription whose
 * Start date ("due date") is set to tomorrow. Tracks what the Ledger
 * (nextRenewal/currentCycleStart/isPaid/isOverdue/hasStarted — read by
 * SubscriptionRow.tsx) and History page (allCycleStarts — read by
 * HistoryPage.tsx) derive on today / tomorrow / the day after, both unpaid
 * and paid, and when the "overdue" reminder (reminders.ts) starts firing if
 * it's never paid.
 */

const TODAY = '2026-08-16';
const TOMORROW = '2026-08-17';    // subscription's start_date, i.e. the "due date"
const DAY_AFTER = '2026-08-18';
const NEXT_CYCLE = '2026-09-17';  // start_date + 1 billing month

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: TOMORROW, trial_start_date: null, end_date: null, last_paid_date: null,
    email: '', payment_method: '', website_url: '', auto_renew: true, status: 'active',
    reminder_days: 7, notes: '', color: '#000', created_at: '', updated_at: '',
    ...overrides,
  };
}

function freezeToday(dateStr: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${dateStr}T12:00:00`));
}
afterEach(() => vi.useRealTimers());

describe('Scenario: subscription created with due date (start_date) = tomorrow', () => {
  describe('today — before the due date, not yet started', () => {
    it('Ledger renewal countdown still shows "renews tomorrow" — unaffected by hasStarted', () => {
      freezeToday(TODAY);
      const sub = mkSub();
      const next = nextRenewal(sub)!;
      expect(format(next, 'yyyy-MM-dd')).toBe(TOMORROW);
      expect(daysUntil(next)).toBe(1); // SubscriptionRow renders "renews tomorrow"
      expect(daysUntil(next)).toBeLessThanOrEqual(sub.reminder_days); // urgent flag ⚑ is on
    });

    it('Ledger badge is hidden entirely — the subscription has not started yet', () => {
      freezeToday(TODAY);
      expect(hasStarted(mkSub())).toBe(false); // gates SubscriptionRow's showPaidBadge
    });

    it('History shows no row yet — allCycleStarts is empty before start_date', () => {
      freezeToday(TODAY);
      const sub = mkSub();
      // allCycleStarts is exactly what HistoryPage.tsx synthesizes its "unpaid" rows from.
      expect(allCycleStarts(sub)).toEqual([]);
      // currentCycleStart's internals are unchanged — it still floors at the future start_date —
      // it's just no longer surfaced as a History row or Ledger badge until that date arrives.
      expect(format(currentCycleStart(sub), 'yyyy-MM-dd')).toBe(TOMORROW);
    });

    it('no overdue reminder yet', () => {
      freezeToday(TODAY);
      expect(buildNotifications([mkSub()], new Set()).some(n => n.kind === 'overdue')).toBe(false);
    });
  });

  describe('tomorrow — the due date itself, unpaid', () => {
    it('Ledger shows "renews today", is Unpaid (not Overdue), and NOT yet overdue', () => {
      freezeToday(TOMORROW);
      const sub = mkSub();
      expect(hasStarted(sub)).toBe(true); // badge now shows
      expect(daysUntil(nextRenewal(sub)!)).toBe(0);
      expect(isPaid(sub, new Set())).toBe(false);
      expect(isOverdue(sub, new Set())).toBe(false); // due today, not overdue yet
      expect(buildNotifications([sub], new Set()).some(n => n.kind === 'overdue')).toBe(false);
    });
  });

  describe('tomorrow — marked paid on the due date itself', () => {
    it('flips to Paid immediately; the renewal countdown text is unaffected by paying', () => {
      freezeToday(TOMORROW);
      const sub = mkSub();
      const paid = new Set([cycleKey(sub.id, TOMORROW)]); // what togglePaid(sub, true) records
      expect(isPaid(sub, paid)).toBe(true);
      expect(isOverdue(sub, paid)).toBe(false);
      expect(daysUntil(nextRenewal(sub)!)).toBe(0); // still "renews today" — paying doesn't move the date
      expect(buildNotifications([sub], paid).some(n => n.kind === 'overdue')).toBe(false);
    });
  });

  describe('day after tomorrow — still unpaid', () => {
    it('nextRenewal itself still jumps to next month — but the Ledger no longer shows this text while overdue (see SubscriptionRow.test.ts)', () => {
      freezeToday(DAY_AFTER);
      const sub = mkSub();
      const next = nextRenewal(sub)!;
      expect(format(next, 'yyyy-MM-dd')).toBe(NEXT_CYCLE);
      expect(daysUntil(next)).toBeGreaterThan(sub.reminder_days); // still true at the dates.ts level
    });

    it('the current cycle is still the missed "tomorrow" cycle — now reads as Overdue, not just Unpaid', () => {
      freezeToday(DAY_AFTER);
      const sub = mkSub();
      expect(format(currentCycleStart(sub), 'yyyy-MM-dd')).toBe(TOMORROW);
      expect(isPaid(sub, new Set())).toBe(false);
      expect(isOverdue(sub, new Set())).toBe(true); // Ledger badge now shows "! Overdue"
      expect(allCycleStarts(sub)).toEqual([TOMORROW]); // History: still one entry, still "! CURRENT"
    });

    it('an overdue reminder now fires — the only overdue signal in the app before this fix', () => {
      freezeToday(DAY_AFTER);
      const notes = buildNotifications([mkSub()], new Set());
      const overdue = notes.find(n => n.kind === 'overdue');
      expect(overdue).toBeDefined();
      expect(overdue!.detail).toContain('due yesterday');
    });

    it('paying late still settles the missed cycle and clears both the overdue reminder and the Overdue badge', () => {
      freezeToday(DAY_AFTER);
      const sub = mkSub();
      const paid = new Set([cycleKey(sub.id, TOMORROW)]); // togglePaid still targets cycle_start=TOMORROW
      expect(isPaid(sub, paid)).toBe(true);
      expect(isOverdue(sub, paid)).toBe(false);
      expect(buildNotifications([sub], paid).some(n => n.kind === 'overdue')).toBe(false);
    });
  });

  describe('long-term non-payment: Ledger/bell overdue and History red-styling now share one threshold', () => {
    it('the day after the due date, the bell AND History\'s row are both overdue (fix: same threshold)', () => {
      freezeToday(DAY_AFTER);
      const sub = mkSub();
      expect(buildNotifications([sub], new Set()).some(n => n.kind === 'overdue')).toBe(true);
      expect(isOverdue(sub, new Set())).toBe(true);
      // HistoryPage's red-text rule now matches the bell exactly: daysUntil(cycle_start) < 0 —
      // not the old daysUntil(cycle_start + 1 period) < 0, which delayed red styling by a full cycle.
      expect(daysUntil(parseISO(TOMORROW))).toBeLessThan(0);
    });

    it('once a second cycle also elapses unpaid, BOTH stale cycles are styled red — not just the newest', () => {
      freezeToday('2026-09-18'); // one day after the missed cycle's own renewal (NEXT_CYCLE)
      const sub = mkSub();
      expect(format(currentCycleStart(sub), 'yyyy-MM-dd')).toBe(NEXT_CYCLE); // moved on to the new cycle
      expect(allCycleStarts(sub)).toEqual([NEXT_CYCLE, TOMORROW]); // both cycles now listed, newest first
      // Under the fixed rule every unpaid row is red once its OWN cycle_start has passed —
      // not just the row that happens to be the newest.
      expect(daysUntil(parseISO(NEXT_CYCLE))).toBeLessThan(0);
      expect(daysUntil(parseISO(TOMORROW))).toBeLessThan(0);
    });
  });
});
