import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Subscription } from '../lib/types';
import { renewalText, cycleKey } from '../lib/dates';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2025-12-25', trial_start_date: null, end_date: null, last_paid_date: null,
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

describe('renewalText', () => {
  it('shows the plain countdown when not overdue', () => {
    freezeToday('2026-07-10'); // renews 2026-07-25, 15 days out; current cycle (2026-06-25) is paid
    const paid = new Map([[cycleKey('sub-1', '2026-06-25'), '2026-06-20']]);
    const r = renewalText(mkSub(), paid);
    expect(r).toEqual({ text: 'renews in 15d · 25 Jul', urgent: false, overdue: false });
  });

  it('is urgent (not overdue) inside the reminder window', () => {
    freezeToday('2026-07-20'); // 5 days from 2026-07-25, reminder_days 7; current cycle (2026-06-25) is paid
    const paid = new Map([[cycleKey('sub-1', '2026-06-25'), '2026-06-20']]);
    const r = renewalText(mkSub(), paid);
    expect(r.urgent).toBe(true);
    expect(r.overdue).toBe(false);
  });

  it('switches to overdue wording and stays urgent, 1 day late', () => {
    freezeToday('2026-07-26');
    const r = renewalText(mkSub(), new Map());
    expect(r).toEqual({ text: 'was due yesterday · 25 Jul 2026', urgent: true, overdue: true });
  });

  it('overdue wording pluralizes and keeps accumulating', () => {
    freezeToday('2026-07-30'); // 5 days past 2026-07-25
    const r = renewalText(mkSub(), new Map());
    expect(r.text).toBe('was due 5 days ago · 25 Jul 2026');
  });

  it('is not overdue once the cycle is paid', () => {
    freezeToday('2026-07-26');
    const paid = new Map([[cycleKey('sub-1', '2026-07-25'), '2026-07-26']]);
    const r = renewalText(mkSub(), paid);
    expect(r.overdue).toBe(false);
    expect(r.text).toContain('renews');
  });

  it('overdue takes priority over "auto-renew off" for a non-renewing sub whose one cycle went unpaid', () => {
    freezeToday('2026-07-26');
    const r = renewalText(mkSub({ auto_renew: false }), new Map());
    expect(r.overdue).toBe(true);
  });

  it('expired/cancelled/paused/lifetime branches are unaffected by the overdue check', () => {
    freezeToday('2026-07-26');
    expect(renewalText(mkSub({ end_date: '2026-01-01' }), new Map()).overdue).toBe(false);
    expect(renewalText(mkSub({ status: 'cancelled' }), new Map()).overdue).toBe(false);
    expect(renewalText(mkSub({ status: 'paused' }), new Map()).overdue).toBe(false);
    expect(renewalText(mkSub({ billing_cycle: 'lifetime' }), new Map()).overdue).toBe(false);
  });
});

describe('renewalText — free trial', () => {
  it('counts down to the first charge while in trial', () => {
    freezeToday('2026-07-05');
    const r = renewalText(mkSub({ trial_start_date: '2026-07-01', start_date: '2026-07-08' }), new Map());
    expect(r).toEqual({ text: 'trial ends in 3d · first charge 8 Jul', urgent: true, overdue: false });
  });

  it('says tomorrow on the last trial day', () => {
    freezeToday('2026-07-07');
    const r = renewalText(mkSub({ trial_start_date: '2026-07-01', start_date: '2026-07-08' }), new Map());
    expect(r.text).toBe('trial ends tomorrow · first charge 8 Jul');
  });
});
