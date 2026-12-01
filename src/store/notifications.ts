import { create } from 'zustand';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { format, parseISO, subDays, setHours } from 'date-fns';
import type { Subscription } from '../lib/types';
import { nextRenewal, fmtMoney, isExpired, isInTrial, cycleCost, isFirstFullPriceCycle } from '../lib/dates';

// In-app notice rules live in ../lib/reminders (shared with the web app and its server email job).
export { buildNotifications } from '../lib/reminders';
export type { AppNotification } from '../lib/reminders';

const DISMISSED_KEY = 'subtrack.notifications.dismissed';

// expo-notifications has no web support — all native calls are guarded.
const NATIVE = Platform.OS !== 'web';

if (NATIVE) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: true,
    }),
  });
}

interface NotificationState {
  dismissed: string[];
  permission: 'unknown' | 'granted' | 'denied';
  hydrate: () => Promise<void>;
  dismiss: (id: string) => void;
  clearAll: (ids: string[]) => void;
  requestPermission: () => Promise<boolean>;
  /** Re-schedule OS-level local notifications for every upcoming renewal / end date. */
  scheduleReminders: (subs: Subscription[], paidCycles?: { has(key: string): boolean }) => Promise<void>;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  dismissed: [],
  permission: 'unknown',

  hydrate: async () => {
    const raw = await AsyncStorage.getItem(DISMISSED_KEY);
    let permission: NotificationState['permission'] = 'denied';
    if (NATIVE) {
      const { status } = await Notifications.getPermissionsAsync();
      permission = status === 'granted' ? 'granted' : 'unknown';
    }
    set({ dismissed: raw ? (JSON.parse(raw) as string[]) : [], permission });
  },

  dismiss: (id) => {
    const dismissed = [...get().dismissed, id];
    set({ dismissed });
    void AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
  },

  clearAll: (ids) => {
    const dismissed = [...new Set([...get().dismissed, ...ids])];
    set({ dismissed });
    void AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
  },

  requestPermission: async () => {
    if (!NATIVE) { set({ permission: 'denied' }); return false; }
    const { status } = await Notifications.requestPermissionsAsync();
    const granted = status === 'granted';
    set({ permission: granted ? 'granted' : 'denied' });
    return granted;
  },

  scheduleReminders: async (subs, paidCycles) => {
    if (!NATIVE || get().permission !== 'granted') return;
    await Notifications.cancelAllScheduledNotificationsAsync();

    const now = new Date();
    for (const s of subs) {
      if (s.status !== 'active') continue;

      const targets: { date: Date; title: string; body: string }[] = [];
      const renewal = nextRenewal(s, paidCycles);
      if (renewal && isInTrial(s)) {
        // During a trial the next renewal is the first charge — warn in time to cancel.
        targets.push({
          date: renewal,
          title: `${s.name} free trial ends ${format(renewal, 'd MMM')}`,
          body: `First charge ${fmtMoney(cycleCost(s, renewal), s.currency)} that day — cancel before then if you don't want it.`,
        });
      } else if (renewal && isFirstFullPriceCycle(s, renewal)) {
        // Transition from promotional pricing to full regular cost — warn in time to cancel.
        targets.push({
          date: renewal,
          title: `${s.name} promo ends ${format(renewal, 'd MMM')}`,
          body: `${fmtMoney(Number(s.promo_cost), s.currency)} → ${fmtMoney(Number(s.cost), s.currency)} · ${s.billing_cycle} from ${format(renewal, 'd MMM')} — cancel before then if you don't want full price.`,
        });
      } else if (renewal) {
        targets.push({
          date: renewal,
          title: `${s.name} renews ${format(renewal, 'd MMM')}`,
          body: `${fmtMoney(cycleCost(s, renewal), s.currency)} · ${s.billing_cycle} — check your card balance.`,
        });
      }
      if (s.end_date && !isExpired(s)) {
        targets.push({
          date: parseISO(s.end_date),
          title: `${s.name} ends ${format(parseISO(s.end_date), 'd MMM')}`,
          body: 'This subscription reaches its end date.',
        });
      }

      for (const t of targets) {
        // Fire at 09:00, reminder_days before the event (or on the day if that's already past).
        let when = setHours(subDays(t.date, s.reminder_days), 9);
        if (when <= now) when = setHours(t.date, 9);
        if (when <= now) continue; // event is today and 9:00 passed — in-app notices cover it
        await Notifications.scheduleNotificationAsync({
          content: { title: t.title, body: t.body },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
        });
      }
    }
  },
}));
