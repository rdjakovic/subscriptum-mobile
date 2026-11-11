import { create } from 'zustand';
import type { CycleFilter, StatusFilter, PaymentFilter } from './subscriptions';

export type PeriodFilter = 'all' | '1m' | '3m' | '6m' | '1y' | '2y';

interface HistoryFilterState {
  search: string;
  cycleFilter: CycleFilter;
  statusFilter: StatusFilter;
  paymentFilter: PaymentFilter;
  periodFilter: PeriodFilter;

  setSearch: (v: string) => void;
  setCycleFilter: (v: CycleFilter) => void;
  setStatusFilter: (v: StatusFilter) => void;
  setPaymentFilter: (v: PaymentFilter) => void;
  setPeriodFilter: (v: PeriodFilter) => void;
}

export const useHistoryFilterStore = create<HistoryFilterState>((set) => ({
  search: '',
  cycleFilter: 'all',
  statusFilter: 'all',
  paymentFilter: 'all',
  periodFilter: '3m',

  setSearch: (search) => set({ search }),
  setCycleFilter: (cycleFilter) => set({ cycleFilter }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setPaymentFilter: (paymentFilter) => set({ paymentFilter }),
  setPeriodFilter: (periodFilter) => set({ periodFilter }),
}));
