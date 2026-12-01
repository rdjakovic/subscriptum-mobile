import { describe, it, expect, afterEach, vi } from 'vitest';
import type { Subscription } from './types';
import { buildNotifications } from './reminders';
import { cycleKey, isOverdue } from './dates';

function mkSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1', name: 'Test', description: '', category: 'Other', cost: 10, currency: 'USD',
    billing_cycle: 'monthly', start_date: '2025-12-25', trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null,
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

  it('on the renewal day: emits a renewal notice (not overdue) while unpaid, and clears once today is paid', () => {
    freezeToday('2026-07-25'); // renews today; previous cycle 2026-06-25 was paid
    const paidPrevOnly = new Set([cycleKey('sub-1', '2026-06-25')]);
    const unpaidNotes = buildNotifications([mkSub()], paidPrevOnly);
    expect(unpaidNotes.some(n => n.kind === 'overdue')).toBe(false);
    expect(unpaidNotes.some(n => n.kind === 'renewal')).toBe(true);

    // Once today's renewal (2026-07-25) is marked paid, next renewal is 31 days out (> reminder_days).
    const paidToday = new Set([cycleKey('sub-1', '2026-06-25'), cycleKey('sub-1', '2026-07-25')]);
    const paidNotes = buildNotifications([mkSub()], paidToday);
    expect(paidNotes).toHaveLength(0);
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

describe('buildNotifications — promotional pricing', () => {
  const promoSub = (o: Partial<Subscription> = {}) =>
    mkSub({ start_date: '2026-12-01', cost: 20, promo_cost: 5, promo_end_date: '2027-03-01', ...o });

  it('uses promo_cost in mid-promo renewal and overdue notices', () => {
    freezeToday('2026-12-28'); // 2026-12-01 unpaid (overdue) + 2027-01-01 renews in 4d (both $5)
    const notes = buildNotifications([promoSub()], new Set());
    const overdue = notes.find(n => n.kind === 'overdue')!;
    const renewal = notes.find(n => n.kind === 'renewal')!;
    expect(overdue.detail).toContain('$5.00');
    expect(renewal.detail).toContain('$5.00');
  });

  it('emits a promo step-up notice before full price kicks in, keeping the same id on the step-up day', () => {
    const paidPromo = new Set([
      cycleKey('sub-1', '2026-12-01'),
      cycleKey('sub-1', '2027-01-01'),
      cycleKey('sub-1', '2027-02-01'),
    ]);
    freezeToday('2027-02-25'); // 4 days before 2027-03-01
    const before = buildNotifications([promoSub()], paidPromo);
    expect(before.map(n => n.kind)).toEqual(['promo']);
    expect(before[0].id).toBe('promo:sub-1:2027-03-01');
    expect(before[0].title).toBe('Test promo ends in 4 days');
    expect(before[0].detail).toBe('$5.00 → $20.00 · monthly from 1 Mar 2027');

    // On 2027-03-01 while unpaid, id stays `promo:sub-1:2027-03-01` (no duplicate send/re-pop)
    freezeToday('2027-03-01');
    const onDay = buildNotifications([promoSub()], paidPromo);
    expect(onDay.map(n => n.id)).toEqual(['promo:sub-1:2027-03-01']);

    // Once 2027-03-01 is paid, notice clears
    const paidMarch = new Set([...paidPromo, cycleKey('sub-1', '2027-03-01')]);
    expect(buildNotifications([promoSub()], paidMarch)).toEqual([]);
  });
});
