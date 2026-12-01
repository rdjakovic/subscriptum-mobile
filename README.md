# Subscriptum Mobile — Subscription Tracker

The React Native + Expo companion to the Subscriptum web app (`../Subscriptum`). Same ledger aesthetic, same data model, same features — on your phone.

## Features

- Full subscription record: name, description, category, cost, currency, billing cycle (monthly / yearly / lifetime), introductory offers (free trials and per-cycle promotional pricing), start & end dates, payment method, website, auto-renew, status, reminder window, notes, color tag
- **Paid tracking & History**: per-cycle payment history with tappable `✓ PAID` / `! DUE TODAY` / `! OVERDUE` / `! UNPAID` Ledger badges and a full History tab
- **Dashboard stats**: current active monthly spend, 12-month projected spend (accounting for trials and promo step-ups), active count, next charge, and category breakdown
- **Notifications**:
  - in-app notice panel (overdue payments, renewals due, free trials ending, promotional rates stepping up to full price, end dates approaching, expirations)
  - OS-level **local push reminders** via `expo-notifications`, scheduled at 09:00 `reminder_days` before each renewal / trial end / promo step-up / end date
- Filters (cycle, status, payment, category) + search, sorted by days until renewal
- Tap a card to edit, long-press to delete

## Storage modes

- **On-device (default)**: AsyncStorage with seed data — works immediately, no backend.
- **Shared Cloud Sync (Neon Postgres)**: point the app at the web project's Express API. Create a `.env` file:

  ```
  EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:3001
  ```

  then start the web project's API (`pnpm dev` in `../Subscriptum`) — your phone and PC must be on the same network.

## Running

```bash
pnpm install
pnpm start        # scan the QR code with Expo Go
```

`pnpm android` / `pnpm ios` for emulator/simulator builds, and `pnpm test` to run the Vitest suite.

> Note: in Expo Go, local scheduled notifications work, but for full notification fidelity (Android channels, app icon badge) use a development build (`npx expo run:android`).
