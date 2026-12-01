import { create } from 'zustand';
import type { Subscription, SubscriptionInput, BillingCycle, SubscriptionStatus } from '../lib/types';
import * as api from '../lib/api';
import type { DataMode } from '../lib/api';
import { nextRenewal, daysUntil, currentCycleStart, isPaid, isExpired, todayISO, cycleKey, hasStarted, isOverdue, cycleCost } from '../lib/dates';
import { usePreferencesStore } from './preferences';
import { format } from 'date-fns';

export type CycleFilter = BillingCycle | 'all';
export type StatusFilter = SubscriptionStatus | 'expired' | 'all';
export type PaymentFilter = 'all' | 'paid' | 'unpaid' | 'overdue';

interface SubscriptionState {
  subscriptions: Subscription[];
  // Paid billing cycles, keyed `${subId}:${cycleStart}` → paid_on. The single
  // source of truth for isPaid(), loaded from and kept in sync with payment_history.
  paidCycles: Map<string, string>;
  mode: DataMode;
  loading: boolean;
  error: string | null;

  search: string;
  cycleFilter: CycleFilter;
  statusFilter: StatusFilter;
  categoryFilter: string; // '' = all
  paymentFilter: PaymentFilter;

  load: () => Promise<void>;
  add: (input: SubscriptionInput) => Promise<void>;
  update: (id: string, input: Partial<SubscriptionInput>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  togglePaid: (sub: Subscription, paid: boolean) => Promise<void>;
  markHistoryCyclePaid: (sub: Subscription, cycleStart: string, paidOn: string) => Promise<void>;
  removeHistoryCyclePaid: (sub: Subscription, cycleStart: string) => Promise<void>;

  setSearch: (v: string) => void;
  setCycleFilter: (v: CycleFilter) => void;
  setStatusFilter: (v: StatusFilter) => void;
  setCategoryFilter: (v: string) => void;
  setPaymentFilter: (v: PaymentFilter) => void;
}

export const useSubscriptionStore = create<SubscriptionState>((set, get) => ({
  subscriptions: [],
  paidCycles: new Map(),
  mode: 'local',
  loading: true,
  error: null,

  search: '',
  cycleFilter: 'all',
  statusFilter: 'all',
  categoryFilter: '',
  paymentFilter: 'all',

  load: async () => {
    set({ loading: true, error: null });
    try {
      const mode = await api.detectMode();
      const [subscriptions, history] = await Promise.all([
        api.fetchSubscriptions(mode),
        api.fetchHistory(mode),
      ]);
      const paidCycles = new Map(history.map(r => [cycleKey(r.subscription_id, r.cycle_start), r.paid_on]));
      set({ subscriptions, paidCycles, mode, loading: false });
    } catch (err) {
      set({ error: (err as Error).message, loading: false });
    }
  },

  add: async (input) => {
    const sub = await api.createSubscription(get().mode, input);
    set({ subscriptions: [sub, ...get().subscriptions] });
  },

  update: async (id, input) => {
    const sub = await api.updateSubscription(get().mode, id, input);
    set({ subscriptions: get().subscriptions.map(s => (s.id === id ? sub : s)) });
  },

  remove: async (id) => {
    // Subscription delete goes first and is the only step reflected in local
    // state: if the history wipe below fails afterward, it degrades to the
    // app's own supported "history outlives its subscription" state instead
    // of the reverse — a resurrected subscription with its history erased.
    await api.deleteSubscription(get().mode, id);
    const paidCycles = new Map(get().paidCycles);
    for (const key of paidCycles.keys()) if (key.startsWith(`${id}:`)) paidCycles.delete(key);
    set({ subscriptions: get().subscriptions.filter(s => s.id !== id), paidCycles });

    if (usePreferencesStore.getState().deleteHistoryWithSubscription) {
      await api.deleteAllHistoryForSubscription(get().mode, id);
    }
  },

  togglePaid: async (sub, paid) => {
    const cycleStart = format(currentCycleStart(sub), 'yyyy-MM-dd');
    if (paid) {
      await get().markHistoryCyclePaid(sub, cycleStart, todayISO());
    } else {
      await get().removeHistoryCyclePaid(sub, cycleStart);
    }
  },

  markHistoryCyclePaid: async (sub, cycleStart, paidOn) => {
    await api.addHistoryRecord(get().mode, {
      subscription_id: sub.id,
      subscription_name: sub.name,
      billing_cycle: sub.billing_cycle,
      cycle_start: cycleStart,
      paid_on: paidOn,
      amount: cycleCost(sub, cycleStart),
      currency: sub.currency,
      color: sub.color,
    });
    set({ paidCycles: new Map(get().paidCycles).set(cycleKey(sub.id, cycleStart), paidOn) });
  },

  removeHistoryCyclePaid: async (sub, cycleStart) => {
    await api.deleteHistoryRecordByCycle(get().mode, sub.id, cycleStart);
    const next = new Map(get().paidCycles);
    next.delete(cycleKey(sub.id, cycleStart));
    set({ paidCycles: next });
  },

  setSearch: (search) => set({ search }),
  setCycleFilter: (cycleFilter) => set({ cycleFilter }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setCategoryFilter: (categoryFilter) => set({ categoryFilter }),
  setPaymentFilter: (paymentFilter) => set({ paymentFilter }),
}));

/** Days until next renewal; non-renewing subs (lifetime, paused, cancelled, expired) sort last. */
function renewalRank(sub: Subscription, paidCycles: { has(key: string): boolean }): number {
  const next = nextRenewal(sub, paidCycles);
  return next ? daysUntil(next) : Number.MAX_SAFE_INTEGER;
}

export function filterSubscriptions(state: SubscriptionState): Subscription[] {
  const q = state.search.trim().toLowerCase();
  return state.subscriptions
    .filter(s => {
      if (state.cycleFilter !== 'all' && s.billing_cycle !== state.cycleFilter) return false;
      if (state.statusFilter !== 'all') {
        const effectiveStatus = isExpired(s) ? 'expired' : s.status;
        if (effectiveStatus !== state.statusFilter) return false;
      }
      if (state.categoryFilter && s.category !== state.categoryFilter) return false;
      if (state.paymentFilter !== 'all') {
        // No paid/unpaid/overdue badge is shown pre-start or once expired — keep the filter consistent with that.
        if (!hasStarted(s) || isExpired(s)) return false;
        // Paid / Unpaid / Overdue are mutually exclusive, matching the Ledger badge:
        // an overdue sub shows "! Overdue", never "! Unpaid", so the filter mirrors that split.
        const paid = isPaid(s, state.paidCycles);
        const overdue = isOverdue(s, state.paidCycles);
        if (state.paymentFilter === 'paid' && !paid) return false;
        if (state.paymentFilter === 'unpaid' && (paid || overdue)) return false;
        if (state.paymentFilter === 'overdue' && !overdue) return false;
      }
      if (q && !`${s.name} ${s.description} ${s.category} ${s.notes} ${s.email}`.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => renewalRank(a, state.paidCycles) - renewalRank(b, state.paidCycles) || a.name.localeCompare(b.name));
}
