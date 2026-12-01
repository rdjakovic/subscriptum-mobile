import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { format } from 'date-fns';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Subscription } from './types';
import { fetchSubscriptions, fetchHistory } from './api';

const iso = (d: Date) => format(d, 'yyyy-MM-dd');

function sub(over: Partial<Subscription>): Subscription {
  return {
    id: 'x', name: 'X', description: '', category: 'Other', cost: 10, currency: 'EUR',
    billing_cycle: 'monthly', start_date: '2026-01-10', trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null, email: '',
    payment_method: '', website_url: '', auto_renew: true, status: 'active', reminder_days: 7,
    notes: '', color: '#000', created_at: '', updated_at: '', ...over,
  };
}

describe('on-device payment history init', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 20, 12)); // 20 Jun 2026 → current cycle starts 10 Jun
  });
  afterEach(() => { vi.useRealTimers(); });

  it('migrates last_paid_date that covers the current cycle into a payment record', async () => {
    await AsyncStorage.setItem('subtrack.local.subscriptions', JSON.stringify([
      sub({ id: 'paid', last_paid_date: '2026-06-12' }),      // paid this cycle → migrate
      sub({ id: 'stale', last_paid_date: '2026-05-15' }),     // paid a previous cycle → unpaid now
      sub({ id: 'never' }),
      sub({ id: 'life', billing_cycle: 'lifetime', start_date: '2025-03-01', last_paid_date: '2025-03-01' }),
    ]));

    await fetchSubscriptions('local');
    const history = await fetchHistory('local');

    expect(history.map(r => [r.subscription_id, r.cycle_start, r.paid_on]).sort()).toEqual([
      ['life', '2025-03-01', '2025-03-01'],
      ['paid', '2026-06-10', '2026-06-12'],
    ]);
  });

  it('never overwrites existing history', async () => {
    await AsyncStorage.setItem('subtrack.local.subscriptions', JSON.stringify([sub({ id: 'paid', last_paid_date: '2026-06-12' })]));
    await AsyncStorage.setItem('subtrack.local.history', '[]');

    await fetchSubscriptions('local');
    expect(await fetchHistory('local')).toEqual([]);
  });

  it('fresh install seeds paid records for the demo samples', async () => {
    const subs = await fetchSubscriptions('local');
    const history = await fetchHistory('local');

    const paidNames = history.map(r => subs.find(s => s.id === r.subscription_id)?.name).sort();
    expect(paidNames).toEqual(['Affinity Suite', 'Spotify']);
    expect(subs.every(s => s.last_paid_date === null)).toBe(true);
    expect(history.every(r => r.paid_on <= iso(new Date()))).toBe(true);
  });

  it('backfills promo_cost and promo_end_date for older saved rows and coerces numeric promo_cost', async () => {
    const legacy = { ...sub({ id: 'legacy' }) } as Record<string, unknown>;
    delete legacy.promo_cost;
    delete legacy.promo_end_date;
    const stringPromo = { ...sub({ id: 'promo', promo_end_date: '2026-09-10' }), promo_cost: '4.99' };
    await AsyncStorage.setItem('subtrack.local.subscriptions', JSON.stringify([legacy, stringPromo]));

    const loaded = await fetchSubscriptions('local');
    expect(loaded[0].promo_cost).toBeNull();
    expect(loaded[0].promo_end_date).toBeNull();
    expect(loaded[1].promo_cost).toBe(4.99);
    expect(loaded[1].promo_end_date).toBe('2026-09-10');
  });
});
