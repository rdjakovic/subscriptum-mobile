import AsyncStorage from '@react-native-async-storage/async-storage';
import { format, parseISO, startOfDay, isBefore } from 'date-fns';
import type { Subscription, SubscriptionInput, PaymentRecord, Category } from './types';
import { DEFAULT_CATEGORIES } from './types';
import { currentCycleStart, cycleCost } from './dates';

export type DataMode = 'neon' | 'local';

// Point at the Subscriptum web project's Express API (e.g. http://192.168.1.20:3001)
// to share the Neon Postgres database. Leave unset for on-device storage.
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

const LS_KEY = 'subtrack.local.subscriptions';
const LS_HISTORY_KEY = 'subtrack.local.history';
const LS_CATEGORIES_KEY = 'subtrack.local.categories';

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Local calendar date — toISOString is UTC and can land a day early.
const iso = (d: Date) => format(d, 'yyyy-MM-dd');

// ---------- AsyncStorage fallback (on-device mode, no API needed) ----------

function seed(): Subscription[] {
  const now = new Date();
  const daysAgo = (n: number) => { const d = new Date(now); d.setDate(d.getDate() - n); return d; };
  const monthsAgo = (n: number) => { const d = new Date(now); d.setMonth(d.getMonth() - n); return d; };
  const stamp = now.toISOString();
  const mk = (s: Partial<Subscription>): Subscription => ({
    id: uid(),
    name: '', description: '', category: 'Other', cost: 0, currency: 'USD',
    billing_cycle: 'monthly', start_date: iso(now), trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null, email: '',
    payment_method: 'Credit card', website_url: '', auto_renew: true,
    status: 'active', reminder_days: 7, notes: '', color: '#D94F2B',
    created_at: stamp, updated_at: stamp, ...s,
  });
  return [
    // Renews within the reminder window → the notification bell has something to say.
    mk({ name: 'Netflix', category: 'Streaming', cost: 15.49, billing_cycle: 'monthly', start_date: iso(daysAgo(25)), color: '#C03546', website_url: 'https://netflix.com', description: 'Standard plan, 2 screens', email: 'family@example.com' }),
    mk({ name: 'Spotify', category: 'Music', cost: 11.99, billing_cycle: 'monthly', start_date: iso(monthsAgo(30)), color: '#1F6F54', website_url: 'https://spotify.com', description: 'Premium individual' }),
    mk({ name: 'JetBrains All Products', category: 'Software', cost: 289, billing_cycle: 'yearly', start_date: iso(monthsAgo(9)), color: '#5B4A8A', website_url: 'https://jetbrains.com', reminder_days: 14, email: 'work@example.com' }),
    mk({ name: 'Neon Postgres', category: 'Cloud & Hosting', cost: 19, billing_cycle: 'monthly', start_date: iso(monthsAgo(3)), color: '#2B4C7E', website_url: 'https://neon.tech', description: 'Launch plan' }),
    mk({ name: 'Affinity Suite', category: 'Software', cost: 164.99, billing_cycle: 'lifetime', start_date: iso(monthsAgo(20)), color: '#7A6A4F', description: 'One-time license, owned forever' }),
  ];
}

function paymentFor(sub: Subscription, paidOn: string): PaymentRecord {
  const cycleStart = iso(currentCycleStart(sub));
  return {
    id: uid(), subscription_id: sub.id, subscription_name: sub.name,
    billing_cycle: sub.billing_cycle, cycle_start: cycleStart, paid_on: paidOn,
    amount: cycleCost(sub, cycleStart), currency: sub.currency, color: sub.color,
    created_at: new Date().toISOString(),
  };
}

function normalizeSub(s: Subscription): Subscription {
  return {
    ...s,
    cost: Number(s.cost),
    email: s.email ?? '',
    last_paid_date: s.last_paid_date ?? null,
    trial_start_date: s.trial_start_date ?? null,
    promo_cost: s.promo_cost == null ? null : Number(s.promo_cost),
    promo_end_date: s.promo_end_date ?? null,
  };
}

/**
 * Create the payment history on first run of this version. Paid state now
 * comes from payment records, not `last_paid_date` (mirrors the web app).
 * - Fresh install: mark the paid demo samples paid with real records.
 * - Existing on-device data: carry over each subscription whose
 *   `last_paid_date` covered its current cycle (the old isPaid rule), so
 *   nothing the user had marked paid flips back to unpaid.
 * Skips if history already exists (never clobbers real edits).
 */
async function initLocalHistory(subs: Subscription[], fresh: boolean): Promise<void> {
  if (await AsyncStorage.getItem(LS_HISTORY_KEY)) return;
  const records: PaymentRecord[] = [];
  for (const s of subs) {
    if (fresh) {
      if (s.name === 'Spotify' || s.name === 'Affinity Suite') {
        records.push(paymentFor(s, iso(currentCycleStart(s))));
      }
    } else if (s.last_paid_date) {
      const paid = startOfDay(parseISO(s.last_paid_date));
      if (!isBefore(paid, currentCycleStart(s))) records.push(paymentFor(s, s.last_paid_date));
    }
  }
  await AsyncStorage.setItem(LS_HISTORY_KEY, JSON.stringify(records));
}

async function localRead(): Promise<Subscription[]> {
  const raw = await AsyncStorage.getItem(LS_KEY);
  if (raw) {
    // Backfill fields added after the data was first saved.
    const data = (JSON.parse(raw) as Subscription[]).map(normalizeSub);
    await initLocalHistory(data, false);
    return data;
  }
  const data = seed();
  await AsyncStorage.setItem(LS_KEY, JSON.stringify(data));
  await initLocalHistory(data, true);
  return data;
}

async function localWrite(data: Subscription[]): Promise<void> {
  await AsyncStorage.setItem(LS_KEY, JSON.stringify(data));
}

// ---------- API client ----------

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    if (res.status === 401) throw new Error('Session expired — sign in again.');
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export interface HealthInfo {
  dbConfigured: boolean;
  googleAuth: boolean;
}

export async function checkHealth(): Promise<HealthInfo> {
  if (!API_URL) return { dbConfigured: false, googleAuth: false };
  try {
    return await json<HealthInfo>(await fetch(`${API_URL}/api/health`));
  } catch {
    return { dbConfigured: false, googleAuth: false };
  }
}

export async function detectMode(): Promise<DataMode> {
  return (await checkHealth()).dbConfigured ? 'neon' : 'local';
}

export async function fetchSubscriptions(mode: DataMode): Promise<Subscription[]> {
  if (mode === 'local') return localRead();
  const rows = await json<Subscription[]>(await fetch(`${API_URL}/api/subscriptions`));
  return rows.map(normalizeSub);
}

export async function createSubscription(mode: DataMode, input: SubscriptionInput): Promise<Subscription> {
  if (mode === 'local') {
    const stamp = new Date().toISOString();
    const sub: Subscription = normalizeSub({ ...input, id: uid(), created_at: stamp, updated_at: stamp });
    await localWrite([sub, ...(await localRead())]);
    return sub;
  }
  const row = await json<Subscription>(await fetch(`${API_URL}/api/subscriptions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }));
  return normalizeSub(row);
}

export async function updateSubscription(mode: DataMode, id: string, input: Partial<SubscriptionInput>): Promise<Subscription> {
  if (mode === 'local') {
    const data = await localRead();
    const idx = data.findIndex(s => s.id === id);
    if (idx === -1) throw new Error('not found');
    data[idx] = normalizeSub({ ...data[idx], ...input, updated_at: new Date().toISOString() });
    await localWrite(data);
    return data[idx];
  }
  const row = await json<Subscription>(await fetch(`${API_URL}/api/subscriptions/${id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  }));
  return normalizeSub(row);
}

export async function deleteSubscription(mode: DataMode, id: string): Promise<void> {
  if (mode === 'local') {
    await localWrite((await localRead()).filter(s => s.id !== id));
    return;
  }
  await json(await fetch(`${API_URL}/api/subscriptions/${id}`, { method: 'DELETE' }));
}

// ---------- Payment history ----------

async function localReadHistory(): Promise<PaymentRecord[]> {
  const raw = await AsyncStorage.getItem(LS_HISTORY_KEY);
  return raw ? (JSON.parse(raw) as PaymentRecord[]) : [];
}
async function localWriteHistory(data: PaymentRecord[]): Promise<void> {
  await AsyncStorage.setItem(LS_HISTORY_KEY, JSON.stringify(data));
}

export async function fetchHistory(mode: DataMode): Promise<PaymentRecord[]> {
  if (mode === 'local') return localReadHistory();
  const rows = await json<Record<string, unknown>[]>(await fetch(`${API_URL}/api/history`));
  return rows.map(r => ({ ...r, amount: Number(r.amount) }) as PaymentRecord);
}

export async function addHistoryRecord(
  mode: DataMode,
  record: Omit<PaymentRecord, 'id' | 'created_at'>,
): Promise<PaymentRecord> {
  if (mode === 'local') {
    // One payment per (subscription, cycle) — re-marking updates in place,
    // mirroring the server's upsert.
    const all = await localReadHistory();
    const idx = all.findIndex(r => r.subscription_id === record.subscription_id && r.cycle_start === record.cycle_start);
    if (idx !== -1) {
      all[idx] = { ...all[idx], ...record };
      await localWriteHistory(all);
      return all[idx];
    }
    const r: PaymentRecord = { ...record, id: uid(), created_at: new Date().toISOString() };
    await localWriteHistory([r, ...all]);
    return r;
  }
  const row = await json<Record<string, unknown>>(await fetch(`${API_URL}/api/history`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record),
  }));
  return { ...row, amount: Number(row.amount) } as PaymentRecord;
}

export async function deleteHistoryRecordByCycle(
  mode: DataMode,
  subscriptionId: string,
  cycleStart: string,
): Promise<void> {
  if (mode === 'local') {
    await localWriteHistory((await localReadHistory()).filter(
      r => !(r.subscription_id === subscriptionId && r.cycle_start === cycleStart),
    ));
    return;
  }
  await fetch(
    `${API_URL}/api/history?subscription_id=${subscriptionId}&cycle_start=${encodeURIComponent(cycleStart)}`,
    { method: 'DELETE' },
  );
}

export async function deleteAllHistoryForSubscription(mode: DataMode, subscriptionId: string): Promise<void> {
  if (mode === 'local') {
    await localWriteHistory((await localReadHistory()).filter(r => r.subscription_id !== subscriptionId));
    return;
  }
  await json(await fetch(`${API_URL}/api/history?subscription_id=${subscriptionId}`, { method: 'DELETE' }));
}

// ---------- Categories ----------

async function localReadCategories(): Promise<Category[]> {
  const raw = await AsyncStorage.getItem(LS_CATEGORIES_KEY);
  if (raw) return JSON.parse(raw) as Category[];
  const stamp = new Date().toISOString();
  const data = DEFAULT_CATEGORIES.map(name => ({ id: uid(), name, created_at: stamp }));
  await AsyncStorage.setItem(LS_CATEGORIES_KEY, JSON.stringify(data));
  return data;
}

async function localWriteCategories(data: Category[]): Promise<void> {
  await AsyncStorage.setItem(LS_CATEGORIES_KEY, JSON.stringify(data));
}

export async function fetchCategories(mode: DataMode): Promise<Category[]> {
  if (mode === 'local') return localReadCategories();
  return json(await fetch(`${API_URL}/api/categories`));
}

export async function createCategory(mode: DataMode, name: string): Promise<Category> {
  if (mode === 'local') {
    const data = await localReadCategories();
    if (data.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('a category with this name already exists');
    }
    const cat: Category = { id: uid(), name, created_at: new Date().toISOString() };
    await localWriteCategories([...data, cat]);
    return cat;
  }
  return json(await fetch(`${API_URL}/api/categories`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  }));
}

export async function renameCategory(mode: DataMode, id: string, name: string): Promise<Category> {
  if (mode === 'local') {
    const data = await localReadCategories();
    const idx = data.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('not found');
    if (data.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('a category with this name already exists');
    }
    const oldName = data[idx].name;
    data[idx] = { ...data[idx], name };
    await localWriteCategories(data);

    const subs = await localRead();
    await localWrite(subs.map(s => s.category === oldName ? { ...s, category: name } : s));

    return data[idx];
  }
  return json(await fetch(`${API_URL}/api/categories/${id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
  }));
}

export async function deleteCategory(mode: DataMode, id: string): Promise<void> {
  if (mode === 'local') {
    const data = await localReadCategories();
    const target = data.find(c => c.id === id);
    if (!target) throw new Error('not found');
    const inUse = (await localRead()).filter(s => s.category === target.name).length;
    if (inUse > 0) throw new Error(`${inUse} subscription(s) use this category`);
    await localWriteCategories(data.filter(c => c.id !== id));
    return;
  }
  await json(await fetch(`${API_URL}/api/categories/${id}`, { method: 'DELETE' }));
}
