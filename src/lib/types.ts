export type BillingCycle = 'monthly' | 'yearly' | 'lifetime';
export type SubscriptionStatus = 'active' | 'paused' | 'cancelled';

export interface Subscription {
  id: string;
  name: string;
  description: string;
  category: string;
  cost: number;
  currency: string;
  billing_cycle: BillingCycle;
  start_date: string;        // ISO date (yyyy-MM-dd) — first PAID day; billing cycles count from here
  trial_start_date: string | null; // ISO date a free trial began, or null. The trial runs up to (not including) start_date
  promo_cost: number | null; // Discounted price per cycle before promo_end_date, or null
  promo_end_date: string | null; // ISO date regular cost begins (exclusive cutoff), or null
  end_date: string | null;   // ISO date or null (open-ended / lifetime)
  last_paid_date: string | null; // ISO date the user last confirmed a payment, or null
  email: string;             // email address used for this subscription
  payment_method: string;
  website_url: string;
  auto_renew: boolean;
  status: SubscriptionStatus;
  reminder_days: number;
  notes: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export type SubscriptionInput = Omit<Subscription, 'id' | 'created_at' | 'updated_at'>;

export interface PaymentRecord {
  id: string;
  subscription_id: string;
  subscription_name: string;
  billing_cycle: BillingCycle;
  cycle_start: string;   // ISO date — start of the billing period paid
  paid_on: string;       // ISO date — when user clicked "Paid"
  amount: number;
  currency: string;
  color: string;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  created_at: string;
}

export const DEFAULT_CATEGORIES = [
  'Streaming', 'Music', 'Software', 'Cloud & Hosting', 'News & Reading',
  'Gaming', 'Fitness & Health', 'Finance', 'Education', 'Utilities', 'Other',
] as const;

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'RSD', 'JPY', 'CAD', 'AUD'] as const;

export const PAYMENT_METHODS = [
  'Credit card', 'Debit card', 'PayPal', 'Bank transfer', 'Apple Pay', 'Google Pay', 'Crypto', 'Other',
] as const;

export const SWATCHES = [
  '#D94F2B', '#1F6F54', '#2B4C7E', '#8E3B62', '#B8860B',
  '#5B4A8A', '#C03546', '#3A7D7C', '#7A6A4F', '#22232A',
] as const;
