import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Subscription } from '../lib/types';

// The store talks to the network through ../lib/api; mock it so these are unit
// tests of the store's own logic (paidCycles bookkeeping), not the transport.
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
import { useSubscriptionStore, filterSubscriptions } from './subscriptions';
import { cycleKey } from '../lib/dates';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2025-12-25', trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null,
    email: '', payment_method: '', website_url: '', auto_renew: true, status: 'active',
    reminder_days: 7, notes: '', color: '#000', created_at: '', updated_at: '',
    ...overrides,
  };
}

// Frozen on a billing day → current cycle for the mkSub default is 2026-07-25 (the cycle renewing today).
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-07-25T12:00:00'));
  useSubscriptionStore.setState({
    subscriptions: [], paidCycles: new Map(), mode: 'neon', loading: false, error: null,
    search: '', cycleFilter: 'all', statusFilter: 'all', categoryFilter: '', paymentFilter: 'all',
  });
});
afterEach(() => vi.useRealTimers());

const CURRENT = '2026-07-25';

describe('filterSubscriptions — payment filter reads paidCycles', () => {
  it('splits paid vs unpaid (including due today) vs overdue — mutually exclusive, matching the Ledger badge', () => {
    const base = useSubscriptionStore.getState();
    const state = {
      ...base,
      subscriptions: [
        mkSub({ id: 'a' }),                            // paid below (for today's 2026-07-25 renewal)
        mkSub({ id: 'b' }),                            // unpaid, due today (2026-07-25) — not overdue
        mkSub({ id: 'c', start_date: '2025-12-20' }),  // unpaid, current cycle 2026-07-20 — overdue
      ],
      paidCycles: new Map([
        [cycleKey('a', '2026-06-25'), '2026-06-25'],
        [cycleKey('a', CURRENT), '2026-07-25'],
        [cycleKey('b', '2026-06-25'), '2026-06-25'],   // 'b' paid last month, due today
      ]),
    };
    expect(filterSubscriptions({ ...state, paymentFilter: 'paid' }).map(s => s.id)).toEqual(['a']);
    expect(filterSubscriptions({ ...state, paymentFilter: 'unpaid' }).map(s => s.id)).toEqual(['b']);
    expect(filterSubscriptions({ ...state, paymentFilter: 'overdue' }).map(s => s.id)).toEqual(['c']);
    expect(filterSubscriptions({ ...state, paymentFilter: 'all' })).toHaveLength(3);
  });

  it('excludes not-yet-started subscriptions from the paid, unpaid, and overdue buckets', () => {
    const base = useSubscriptionStore.getState();
    const state = {
      ...base,
      // frozen "today" (see beforeEach) is 2026-07-25
      subscriptions: [
        mkSub({ id: 'a' }),                            // paid below
        mkSub({ id: 'b', start_date: '2026-07-25' }),  // unpaid, due today — not overdue
        mkSub({ id: 'c', start_date: '2026-08-01' }),  // not yet started
      ],
      paidCycles: new Map([[cycleKey('a', CURRENT), '2026-07-01']]),
    };
    expect(filterSubscriptions({ ...state, paymentFilter: 'paid' }).map(s => s.id)).toEqual(['a']);
    expect(filterSubscriptions({ ...state, paymentFilter: 'unpaid' }).map(s => s.id)).toEqual(['b']); // 'c' excluded
    expect(filterSubscriptions({ ...state, paymentFilter: 'overdue' })).toEqual([]); // 'c' excluded even though its cycle math would otherwise floor in the past
    expect(filterSubscriptions({ ...state, paymentFilter: 'all' })).toHaveLength(3); // 'c' still visible unfiltered
  });
});

describe('togglePaid', () => {
  it('records a payment for the current cycle and marks it paid — without touching the subscription', async () => {
    const sub = mkSub({ id: 'x' });
    useSubscriptionStore.setState({ subscriptions: [sub] });

    await useSubscriptionStore.getState().togglePaid(sub, true);

    expect(api.addHistoryRecord).toHaveBeenCalledWith('neon', expect.objectContaining({
      subscription_id: 'x', cycle_start: CURRENT, paid_on: '2026-07-25',
    }));
    expect(api.updateSubscription).not.toHaveBeenCalled(); // no last_paid_date write
    expect(useSubscriptionStore.getState().paidCycles.has(cycleKey('x', CURRENT))).toBe(true);
  });

  it('deletes the payment and clears the paid flag when toggled off', async () => {
    const sub = mkSub({ id: 'x' });
    useSubscriptionStore.setState({ subscriptions: [sub], paidCycles: new Map([[cycleKey('x', CURRENT), '2026-07-01']]) });

    await useSubscriptionStore.getState().togglePaid(sub, false);

    expect(api.deleteHistoryRecordByCycle).toHaveBeenCalledWith('neon', 'x', CURRENT);
    expect(useSubscriptionStore.getState().paidCycles.has(cycleKey('x', CURRENT))).toBe(false);
  });
});

describe('markHistoryCyclePaid / removeHistoryCyclePaid', () => {
  it('records the exact cycle given and never syncs a denormalized field', async () => {
    const sub = mkSub({ id: 'x' });
    await useSubscriptionStore.getState().markHistoryCyclePaid(sub, '2026-05-25', '2026-05-20');

    expect(api.addHistoryRecord).toHaveBeenCalledWith('neon', expect.objectContaining({
      cycle_start: '2026-05-25', paid_on: '2026-05-20',
    }));
    expect(api.updateSubscription).not.toHaveBeenCalled();
    expect(useSubscriptionStore.getState().paidCycles.get(cycleKey('x', '2026-05-25'))).toBe('2026-05-20');
  });

  it('removes just that cycle from paidCycles', async () => {
    const sub = mkSub({ id: 'x' });
    useSubscriptionStore.setState({
      paidCycles: new Map([[cycleKey('x', '2026-05-25'), '2026-05-20'], [cycleKey('x', CURRENT), '2026-07-01']]),
    });
    await useSubscriptionStore.getState().removeHistoryCyclePaid(sub, '2026-05-25');

    const paid = useSubscriptionStore.getState().paidCycles;
    expect(paid.has(cycleKey('x', '2026-05-25'))).toBe(false);
    expect(paid.has(cycleKey('x', CURRENT))).toBe(true); // other cycles untouched
  });

  it('records promo_cost for cycles before promo_end_date and full cost from promo_end_date onward', async () => {
    const promo = mkSub({
      id: 'p', start_date: '2026-05-25', cost: 20, promo_cost: 5, promo_end_date: '2026-07-25',
    });
    await useSubscriptionStore.getState().markHistoryCyclePaid(promo, '2026-06-25', '2026-06-25');
    expect(api.addHistoryRecord).toHaveBeenLastCalledWith('neon', expect.objectContaining({
      cycle_start: '2026-06-25', amount: 5,
    }));

    await useSubscriptionStore.getState().togglePaid(promo, true);
    expect(api.addHistoryRecord).toHaveBeenLastCalledWith('neon', expect.objectContaining({
      cycle_start: '2026-07-25', amount: 20,
    }));
  });
});

describe('load', () => {
  it('builds paidCycles from the fetched payment history', async () => {
    vi.mocked(api.detectMode).mockResolvedValue('neon');
    vi.mocked(api.fetchSubscriptions).mockResolvedValue([mkSub({ id: 'x' })]);
    vi.mocked(api.fetchHistory).mockResolvedValue([{
      id: 'r', subscription_id: 'x', subscription_name: 'Test', billing_cycle: 'monthly',
      cycle_start: CURRENT, paid_on: '2026-07-01', amount: 10, currency: 'USD', color: '#000', created_at: '',
    }]);

    await useSubscriptionStore.getState().load();

    const st = useSubscriptionStore.getState();
    expect(st.subscriptions).toHaveLength(1);
    expect(st.loading).toBe(false);
    expect(st.paidCycles.get(cycleKey('x', CURRENT))).toBe('2026-07-01');
  });
});
