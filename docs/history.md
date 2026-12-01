# History

## 2026-12-01 — Promotional Pricing & 12-Month Spend Projection

**Description:** Port per-cycle promotional pricing (`promo_cost` + `promo_end_date`), price step-up notices, and 12-month spend projections from the web app under a unified Introductory Offer control.

**Summary:**

- Synced `promo_cost` and `promo_end_date` onto `Subscription` (`src/lib/types.ts`) and added `normalizeSub()` backfilling/coercion in `src/lib/api.ts` for both on-device AsyncStorage and shared Express API modes.
- Synced `promoEndDate()`, `promoPresetOf()`, `isInPromo()`, `cycleCost()`, `effectiveCost()`, `isFirstFullPriceCycle()`, and Stats A `monthlyCost()` / `annualCost()` helpers (`src/lib/dates.ts`), plus `promo` step-up notices in `src/lib/reminders.ts`, `src/components/NotificationPanel.tsx`, and OS push reminder scheduling (`src/store/notifications.ts`).
- Replaced the standalone Free Trial selector in `src/components/SubscriptionForm.tsx` with the unified `NONE | FREE TRIAL | PROMOTION` Introductory Offer control, added the `PROMO` badge and struck-through regular cost on `src/components/SubscriptionRow.tsx`, and wired `cycleCost()` and `annualCost()` into `src/store/subscriptions.ts`, `src/components/HistoryPage.tsx`, and `src/components/StatsBar.tsx`.
- Synced web unit/scenario tests and added mobile API normalization and OS notification scheduling tests (`src/lib/api.test.ts`, `src/store/notifications.test.ts`).

## 2026-12-01 — Renewal-Day Payment & Due Today Status

**Description:** Advance recurring billing cycles on the renewal day itself so renewals can be marked paid immediately on both Ledger and History, showing a `! DUE TODAY` badge and rolling countdowns and reminders forward once paid.

**Summary:**

- Synced `currentCycleStart()`, `nextRenewal(sub, paidCycles)`, `isDueToday()`, and `renewalText()` (`src/lib/dates.ts`), `buildNotifications()` (`src/lib/reminders.ts`), and `filterSubscriptions()` (`src/store/subscriptions.ts`) from the web app.
- Rendered `! DUE TODAY` on `src/components/SubscriptionRow.tsx` and threaded `paidCycles` through `App.tsx`, `src/components/StatisticsPage.tsx`, `src/components/StatsBar.tsx`, and `src/store/notifications.ts` so Next Charge, Ledger sorting, and OS push reminders advance past today once today's cycle is paid.
