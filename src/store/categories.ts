import { create } from 'zustand';
import type { Category } from '../lib/types';
import * as api from '../lib/api';
import type { DataMode } from '../lib/api';
import { useSubscriptionStore } from './subscriptions';

interface CategoryState {
  categories: Category[];
  mode: DataMode;
  loading: boolean;
  error: string | null;

  load: () => Promise<void>;
  add: (name: string) => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export const useCategoryStore = create<CategoryState>((set, get) => ({
  categories: [],
  mode: 'local',
  loading: true,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      const mode = await api.detectMode();
      const categories = await api.fetchCategories(mode);
      set({ categories, mode, loading: false });
    } catch (err) {
      set({ error: (err as Error).message, loading: false });
    }
  },

  add: async (name) => {
    const cat = await api.createCategory(get().mode, name);
    set({ categories: [...get().categories, cat].sort((a, b) => a.name.localeCompare(b.name)) });
  },

  rename: async (id, name) => {
    const cat = await api.renameCategory(get().mode, id, name);
    set({ categories: get().categories.map(c => c.id === id ? cat : c).sort((a, b) => a.name.localeCompare(b.name)) });
    await useSubscriptionStore.getState().load();
  },

  remove: async (id) => {
    await api.deleteCategory(get().mode, id);
    set({ categories: get().categories.filter(c => c.id !== id) });
  },
}));
