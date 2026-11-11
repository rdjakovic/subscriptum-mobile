import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DELETE_HISTORY_KEY = 'subtrack.settings.deleteHistoryWithSubscription';

interface PreferencesState {
  deleteHistoryWithSubscription: boolean;
  /** Load persisted preferences — AsyncStorage is async, so call once at startup. */
  hydrate: () => Promise<void>;
  setDeleteHistoryWithSubscription: (v: boolean) => void;
}

export const usePreferencesStore = create<PreferencesState>((set) => ({
  deleteHistoryWithSubscription: false,

  hydrate: async () => {
    set({ deleteHistoryWithSubscription: (await AsyncStorage.getItem(DELETE_HISTORY_KEY)) === '1' });
  },

  setDeleteHistoryWithSubscription: (v) => {
    void AsyncStorage.setItem(DELETE_HISTORY_KEY, v ? '1' : '0');
    set({ deleteHistoryWithSubscription: v });
  },
}));
