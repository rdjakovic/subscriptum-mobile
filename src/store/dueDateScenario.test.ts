import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Subscription } from '../lib/types';

// Same mocking pattern as subscriptions.test.ts: the store talks to the
// network through ../lib/api, so mock it to unit-test the store's own
// paidCycles bookkeeping via the real togglePaid() code path.
vi.mock('../lib/api', () => ({
  detectMode: vi.fn(),
  fetchSubscriptions: vi.fn(),
  fetchHistory: vi.fn(),
  createSubscription: vi.fn(),
  updateSubscription: vi.fn(),
  deleteSubscription: vi.fn(),
  addHistoryRecord: vi.fn(),
  deleteHistoryRecordByCycle: vi.fn(),
}));

import * as api from '../lib/api';
import { useSubscriptionStore } from './subscriptions';
import { cycleKey, isPaid, nextRenewal, daysUntil } from '../lib/dates';
import { buildNotifications } from '../lib/reminders';

const TOMORROW = '2026-08-17';   // subscription's start_date, i.e. the "due date"
const DAY_AFTER = '2026-08-18';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: TOMORROW, trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null,
    email: '', payment_method: '', website_url: '', auto_renew: true, status: 'active',
    reminder_days: 7, notes: '', color: '#000', created_at: '', updated_at: '',
    ...overrides,
  };
}

function freezeToday(dateStr: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${dateStr}T12:00:00`));
}

beforeEach(() => {
  vi.clearAllMocks();
  useSubscriptionStore.setState({
    subscriptions: [], paidCycles: new Map(), mode: 'neon', loading: false, error: null,
    search: '', cycleFilter: 'all', statusFilter: 'all', categoryFilter: '', paymentFilter: 'all',
  });
});
afterEach(() => vi.useRealTimers());

describe('Scenario: marking a "due tomorrow" subscription paid at different times', () => {
  it('marking paid ON the due date records cycle_start = due date, paid_on = today', async () => {
    freezeToday(TOMORROW);
    const sub = mkSub();
    useSubscriptionStore.setState({ subscriptions: [sub] });

    await useSubscriptionStore.getState().togglePaid(sub, true);

    expect(api.addHistoryRecord).toHaveBeenCalledWith('neon', expect.objectContaining({
      cycle_start: TOMORROW, paid_on: TOMORROW,
    }));
    const paidCycles = useSubscriptionStore.getState().paidCycles;
    expect(isPaid(sub, paidCycles)).toBe(true);
    expect(buildNotifications([sub], paidCycles).some(n => n.kind === 'overdue')).toBe(false);
  });

  it('not paying by the due date leaves it unpaid and triggers an overdue reminder the next day', () => {
    freezeToday(TOMORROW);
    const sub = mkSub();
    useSubscriptionStore.setState({ subscriptions: [sub] });
    // (no togglePaid call — the user never pays)

    freezeToday(DAY_AFTER);
    const paidCycles = useSubscriptionStore.getState().paidCycles; // still empty
    expect(isPaid(sub, paidCycles)).toBe(false);
    expect(buildNotifications([sub], paidCycles).some(n => n.kind === 'overdue')).toBe(true);
  });

  it('marking paid the day AFTER the due date still settles the missed cycle and clears overdue', async () => {
    freezeToday(DAY_AFTER);
    const sub = mkSub();
    useSubscriptionStore.setState({ subscriptions: [sub] });

    await useSubscriptionStore.getState().togglePaid(sub, true);

    expect(api.addHistoryRecord).toHaveBeenCalledWith('neon', expect.objectContaining({
      cycle_start: TOMORROW, paid_on: DAY_AFTER, // still targets the missed cycle, just paid late
    }));
    const paidCycles = useSubscriptionStore.getState().paidCycles;
    expect(isPaid(sub, paidCycles)).toBe(true);
    expect(buildNotifications([sub], paidCycles).some(n => n.kind === 'overdue')).toBe(false);
    // Paying late doesn't move the due-date countdown — it already advanced to next month on its own.
    expect(daysUntil(nextRenewal(sub)!)).toBeGreaterThan(sub.reminder_days);
  });

  it('unmarking paid (togglePaid false) removes just that cycle\'s payment record', async () => {
    freezeToday(TOMORROW);
    const sub = mkSub();
    useSubscriptionStore.setState({
      subscriptions: [sub],
      paidCycles: new Map([[cycleKey(sub.id, TOMORROW), TOMORROW]]),
    });

    await useSubscriptionStore.getState().togglePaid(sub, false);

    expect(api.deleteHistoryRecordByCycle).toHaveBeenCalledWith('neon', sub.id, TOMORROW);
    expect(useSubscriptionStore.getState().paidCycles.has(cycleKey(sub.id, TOMORROW))).toBe(false);
  });

  it('on the next renewal day of an already-paid ongoing subscription, togglePaid marks the NEW cycle paid without touching the previous one', async () => {
    const NEXT_CYCLE = '2026-09-17';
    freezeToday(NEXT_CYCLE);
    const sub = mkSub();
    useSubscriptionStore.setState({
      subscriptions: [sub],
      paidCycles: new Map([[cycleKey(sub.id, TOMORROW), TOMORROW]]),
    });

    expect(isPaid(sub, useSubscriptionStore.getState().paidCycles)).toBe(false);

    await useSubscriptionStore.getState().togglePaid(sub, true);

    expect(api.addHistoryRecord).toHaveBeenCalledWith('neon', expect.objectContaining({
      cycle_start: NEXT_CYCLE, paid_on: NEXT_CYCLE,
    }));
    const paidCycles = useSubscriptionStore.getState().paidCycles;
    expect(paidCycles.get(cycleKey(sub.id, TOMORROW))).toBe(TOMORROW);
    expect(paidCycles.get(cycleKey(sub.id, NEXT_CYCLE))).toBe(NEXT_CYCLE);
    expect(isPaid(sub, paidCycles)).toBe(true);
  });
});
