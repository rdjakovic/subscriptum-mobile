import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Subscription } from './types';
import { buildNotifications } from './reminders';
import { cycleKey, isOverdue } from './dates';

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

const kinds = (subs: Subscription[], paid: Set<string> = new Set()) =>
  buildNotifications(subs, paid).map(n => n.kind);

describe('buildNotifications — overdue depends on paidCycles', () => {
  it('flags an unpaid past-due cycle as overdue', () => {
    freezeToday('2026-07-26'); // current cycle 2026-07-25 started yesterday, unpaid
    expect(kinds([mkSub()])).toContain('overdue');
  });

  it('does NOT flag an overdue notice when the current cycle is paid', () => {
    freezeToday('2026-07-26');
    const paid = new Set([cycleKey('sub-1', '2026-07-25')]);
    expect(kinds([mkSub()], paid)).not.toContain('overdue');
  });

  it('regression: a paid sub on its renewal day is neither overdue nor duplicated', () => {
    freezeToday('2026-07-25'); // renews today; current cycle 2026-06-25 is paid
    const paid = new Set([cycleKey('sub-1', '2026-06-25')]);
    const notes = buildNotifications([mkSub()], paid);
    expect(notes.some(n => n.kind === 'overdue')).toBe(false);
    // "renews today" is within the 7-day reminder window, so a renewal notice appears.
    expect(notes.some(n => n.kind === 'renewal')).toBe(true);
  });

  it('never flags lifetime subs as overdue', () => {
    freezeToday('2026-07-26');
    expect(kinds([mkSub({ billing_cycle: 'lifetime' })])).not.toContain('overdue');
  });

  it('never flags paused subs as overdue — pausing silences the bell the same way cancelling does', () => {
    freezeToday('2026-07-26');
    expect(kinds([mkSub({ status: 'paused' })])).not.toContain('overdue');
  });

  it('never flags expired subs as overdue', () => {
    freezeToday('2026-07-26');
    expect(kinds([mkSub({ end_date: '2026-07-01' })])).not.toContain('overdue');
  });

  it('invariant: flags overdue exactly when isOverdue() says so, for any sub/paid combination', () => {
    freezeToday('2026-07-26');
    const subs = [
      mkSub({ id: 'a' }), mkSub({ id: 'b', status: 'cancelled' }), mkSub({ id: 'c', billing_cycle: 'lifetime' }),
      mkSub({ id: 'd', status: 'paused' }), mkSub({ id: 'e', end_date: '2026-07-01' }),
    ];
    const paid = new Set([cycleKey('a', '2026-07-25')]); // 'a' paid; the rest unpaid either way
    for (const s of subs) {
      const flagged = buildNotifications([s], paid).some(n => n.kind === 'overdue');
      expect(flagged).toBe(isOverdue(s, paid));
    }
  });
});

describe('buildNotifications — renewal and end-of-life', () => {
  it('emits a renewal notice within reminder_days of the next billing date', () => {
    freezeToday('2026-07-20'); // renews 2026-07-25, 5 days out, reminder_days 7
    expect(kinds([mkSub()])).toContain('renewal');
  });

  it('omits the renewal notice when the billing date is further than reminder_days', () => {
    freezeToday('2026-07-01'); // renews 2026-07-25, 24 days out
    expect(kinds([mkSub()])).not.toContain('renewal');
  });

  it('emits an expired notice past the end date', () => {
    freezeToday('2026-07-25');
    expect(kinds([mkSub({ end_date: '2026-07-01' })])).toContain('expired');
  });

  it('emits an ending notice as the end date approaches', () => {
    freezeToday('2026-07-25');
    expect(kinds([mkSub({ end_date: '2026-07-28' })])).toContain('ending');
  });

  it('skips cancelled subs entirely', () => {
    freezeToday('2026-07-26');
    expect(buildNotifications([mkSub({ status: 'cancelled' })], new Set())).toHaveLength(0);
  });
});

describe('buildNotifications — free trials', () => {
  const trialSub = (o: Partial<Subscription> = {}) =>
    mkSub({ trial_start_date: '2026-07-01', start_date: '2026-07-08', ...o });

  it('announces the trial ending instead of a renewal, once inside reminder_days', () => {
    freezeToday('2026-07-05'); // first charge in 3 days
    const notes = buildNotifications([trialSub()], new Set());
    expect(notes.map(n => n.kind)).toEqual(['trial']);
    expect(notes[0].id).toBe('trial:sub-1:2026-07-08');
    expect(notes[0].title).toBe('Test free trial ends in 3 days');
  });

  it('stays quiet when the trial end is further out than reminder_days', () => {
    freezeToday('2026-07-01');
    expect(kinds([trialSub({ reminder_days: 2 })])).toEqual([]);
  });

  it('is a normal renewal notice again once the trial is over', () => {
    freezeToday('2026-08-03'); // next charge 2026-08-08
    expect(kinds([trialSub()], new Set([cycleKey('sub-1', '2026-07-08')]))).toEqual(['renewal']);
  });

  it('a cancelled trial gets no notices', () => {
    freezeToday('2026-07-05');
    expect(kinds([trialSub({ status: 'cancelled' })])).toEqual([]);
  });
});
