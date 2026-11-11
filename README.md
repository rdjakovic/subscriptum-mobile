# Subscriptum Mobile — Subscription Tracker

The React Native + Expo companion to the Subscriptum web app (`../SubscriptionTracker`). Same ledger aesthetic, same data model, same features — on your phone.

## Features

- Full subscription record: name, description, category, cost, currency, billing cycle (monthly / yearly / lifetime), start & end dates, payment method, website, auto-renew, status, reminder window, notes, color tag
- **Paid tracking**: per-cycle paid confirmation with a tappable ✓ Paid / ! Unpaid badge that resets automatically each billing cycle
- Dashboard stats: normalized monthly & yearly spend, active count, next charge
- **Notifications**:
  - in-app notice panel (renewals due, end dates approaching, expirations)
  - OS-level **local push reminders** via `expo-notifications`, scheduled at 09:00 `reminder_days` before each renewal / end date
- Filters (cycle, status, category) + search, sorted by days until renewal
- Tap a card to edit, long-press to delete

## Storage modes

- **On-device (default)**: AsyncStorage with seed data — works immediately, no backend.
- **Shared Neon Postgres**: point the app at the web project's Express API. Create a `.env` file:

  ```
  EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:3001
  ```

  then start the web project's API (`npm run dev` in `../SubscriptionTracker`) — your phone and PC must be on the same network.

## Running

```bash
npm install
npx expo start        # scan the QR code with Expo Go
```

`npm run android` / `npm run ios` for emulator/simulator builds.

> Note: in Expo Go, local scheduled notifications work, but for full notification fidelity (Android channels, app icon badge) use a development build (`npx expo run:android`).
