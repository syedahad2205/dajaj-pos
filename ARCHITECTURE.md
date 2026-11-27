# DAJAJ — how the code is organised

One repo, two apps, one set of business rules.

```
dajaj pos/
├── shared/      Business logic used by BOTH apps (pure TypeScript, no Firebase/React)
├── services/    Server-side data access — reads/writes Firestore, applies the rules
├── app/api/     HTTP API (Next.js routes): check who is calling, then call a service
├── lib/         Web helpers (auth hooks, Firebase setup, feature flags)
├── app/         Web pages (dajaj.in)
├── components/  Web UI pieces
├── mobile/      Staff app (React Native) — POS, Bills, Daily Closing, Admin
└── firestore.rules  The last line of defence on every read/write
```

## The layers, and the one rule for each

| Layer | Lives in | Rule |
|---|---|---|
| **Business logic** | `shared/` | Pure functions and types only — same input, same output, on web, server and phone. No Firebase, no React, no `fetch`. |
| **Data access** | `services/` | The only place that knows Firestore collection names and how documents are shaped. |
| **API** | `app/api/**/route.ts` | Thin: verify the caller (`lib/mobileStaffAuth.ts`, `lib/firebaseServerApp.ts`), call a service, return JSON. No business logic here. |
| **Web UI** | `app/`, `components/` | Shows data and collects input. Calculations come from `shared/`. |
| **App UI** | `mobile/src/` | Same as web UI. Talks to the server through `/api/mobile/v1/*` and imports `@shared/*` for calculations. |
| **Security** | `firestore.rules` + API auth | Never trust the client: the server recomputes totals (e.g. bills) and the rules block anything a role may not do. |

## What is in `shared/`

| File | What |
|---|---|
| `shared/roles.ts` | The two staff roles (**admin**, **manager**) and which areas each may use. |
| `shared/money.ts` | `roundCurrency` — every ₹ amount is 2 decimals. |
| `shared/dates.ts` | Business days are **India dates** (`istDateKey`, `shiftDateKey`). |
| `shared/pos/billTotals.ts` | Subtotal, delivery, discount (₹ or %), grand total, line totals. |
| `shared/finance/stock.ts` | Daily Closing stock & shawarma types and the estimated-sales maths. |
| `shared/pos/salesSummary.ts` | Item sales by category/variant for a set of bills. |
| `shared/platforms/zomatoCsv.ts`, `swiggyCsv.ts` | Parsing the Zomato / Swiggy report CSVs. |
| `shared/staff.ts` | The Admin/Manager list shape. |

Web imports it as `@/shared/...`; the app as `@shared/...` (wired in `mobile/babel.config.js`, `mobile/metro.config.js`, `mobile/tsconfig.json`).

**When you add logic that both apps need, put it in `shared/` — never copy it.**

## Roles

Only two staff roles exist:

- **Admin** — everything (web admin, and the app's Admin tab).
- **Manager** — POS, Bills, Daily Closing (and Transactions on the web).

Roles are records in Firestore: `admins/{uid}` and `managers/{uid}`. Checked in three places, all mirroring `shared/roles.ts`:
web pages (`lib/useRequireAuth.ts`), the API (`lib/mobileStaffAuth.ts`, `lib/mobileFinanceAuth.ts`) and `firestore.rules` (`isAdmin()`, `isManager()`).

Retired roles (POS staff, finance manager, Daily Closing cashier) are switched off in `lib/features.ts` and the rules; their old records stay for history.

## Feature flags

`lib/features.ts` turns whole areas on/off. Off = the route returns 404 (blocked in `middleware.ts`), not just hidden. Currently off: Delivery/Riders, Admin Orders, online ordering, customer app, POS-staff approvals, cashier logins.

## Adding a new admin area (web + app)

1. Calculations → `shared/<area>/…` (pure).
2. Firestore reads/writes → `services/<area>Service.ts`.
3. API → `app/api/mobile/v1/<area>/route.ts` using `verifyMobileStaffRequest(request, ["admin"])`.
4. Web page and app screen both call that API and import from `shared/`.
5. App: call it with `serverApi()` (`mobile/src/core/api/serverApi.ts`), declare the response fields the screen reads next to it (e.g. `modules/admin/finance/api.ts`), build the screen from `modules/admin/ui.tsx`, and register it in `mobile/src/modules/admin/registry.ts` — it then appears in the Admin tab.

Server helpers for routes: `withMobilePos` / `withMobileAdmin` (`lib/mobilePosRoute.ts`, run as the caller so Firestore rules apply) and `withAdmin` (`lib/staffApiRoute.ts`, Firebase Admin — for things like creating sign-in accounts). Data functions that both the website and a server route use take an optional `db` argument (e.g. `lib/menu-builder.ts`, `services/stockService.ts`).

## The app's Admin tab

| Area | Status |
|---|---|
| Store: Sales, Menu builder, Stock control, Customer feedback | Native |
| Finance: Dashboard, Closing history, Transactions, Quick entry (+activity), Passbook, Reports (P&L), Accounts, Categories, Vendors, Owner withdrawals, AI assistant | Native |
| Finance settings: Managers & Admins, Defaults, Locks, Pigmi, Quick entry rules, Audit log | Native |
| Finance settings: Backup (Excel) | Website only — file-based |
| Zomato, Swiggy: Reports & payouts, Import CSV, Analytics (Zomato), Item categories (Swiggy) | Native — `/api/mobile/v1/admin/platforms/{zomato,swiggy}` over the same services; CSV import end to end in `services/platformImportService.ts` |

## Releasing

- **Web:** push to `main` → Vercel deploys dajaj.in. Firestore rules: `npx firebase-tools deploy --only firestore:rules --project dajaj-pos` (only after the code using them is live).
- **iOS app (TestFlight):** `~/dajaj-build/release.sh` on the release Mac (signing + upload, no prompts).

## Build notes (iOS)

The project folder name has a space ("dajaj pos"), which React Native 0.75's build scripts don't quote. `mobile/patches/react-native+0.75.4.patch` fixes the four scripts and is re-applied automatically after every `npm install` (`postinstall: patch-package`). Release builds run from the space-free link `/Users/syed/dajaj-pos` (see `~/dajaj-build/release.sh`).
