import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Subscription } from '../lib/types';
import { cycleKey } from '../lib/dates';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  cancelAllScheduledNotificationsAsync: vi.fn(),
  scheduleNotificationAsync: vi.fn(),
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

import * as Notifications from 'expo-notifications';
import { useNotificationStore } from './notifications';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 20, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2026-12-01', trial_start_date: null, promo_cost: null, promo_end_date: null,
    end_date: null, last_paid_date: null, email: '', payment_method: '', website_url: '', auto_renew: true,
    status: 'active', reminder_days: 7, notes: '', color: '#000', created_at: '', updated_at: '',
    ...overrides,
  };
}

describe('useNotificationStore.scheduleReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    useNotificationStore.setState({ dismissed: [], permission: 'granted' });
  });
  afterEach(() => vi.useRealTimers());

  it('schedules discounted promo price during promo cycles and warns before full-price step-up', async () => {
    const promo = mkSub({ cost: 20, promo_cost: 5, promo_end_date: '2027-03-01' });

    // Mid-promo: next renewal is 2027-01-01 ($5 promo)
    vi.setSystemTime(new Date('2026-12-10T08:00:00'));
    await useNotificationStore.getState().scheduleReminders([promo], new Set([cycleKey('sub-1', '2026-12-01')]));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: {
        title: 'Test renews 1 Jan',
        body: '$5.00 · monthly — check your card balance.',
      },
    }));

    // Final promo cycle: next renewal is 2027-03-01 ($20 full price)
    vi.clearAllMocks();
    vi.setSystemTime(new Date('2027-02-10T08:00:00'));
    await useNotificationStore.getState().scheduleReminders([promo], new Set([cycleKey('sub-1', '2027-02-01')]));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: {
        title: 'Test promo ends 1 Mar',
        body: '$5.00 → $20.00 · monthly from 1 Mar — cancel before then if you don\'t want full price.',
      },
    }));
  });

  it('rolls OS push reminder past today once today\'s renewal is marked paid before 09:00', async () => {
    const sub = mkSub({ start_date: '2026-06-25', cost: 10 });
    vi.setSystemTime(new Date('2026-07-25T08:00:00'));

    // Unpaid at 08:00 on renewal day → schedules for 09:00 today (25 Jul)
    await useNotificationStore.getState().scheduleReminders([sub], new Set([cycleKey('sub-1', '2026-06-25')]));
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ title: 'Test renews 25 Jul' }),
    }));

    // Paid at 08:05 on renewal day → rolls forward to next month (25 Aug)
    vi.clearAllMocks();
    await useNotificationStore.getState().scheduleReminders(
      [sub],
      new Set([cycleKey('sub-1', '2026-06-25'), cycleKey('sub-1', '2026-07-25')]),
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({ title: 'Test renews 25 Aug' }),
    }));
  });
});
