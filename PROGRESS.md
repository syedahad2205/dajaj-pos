# DAJAJ — progress and current state (handoff)

_Last updated: 28 Nov 2026 (afternoon)._ Read this first, then `ARCHITECTURE.md` (how the code is organised).

Dajaj is the owner's restaurant in Bengaluru. This repo is:
- **Website** `dajaj.in` — Next.js 14 on Vercel (push to `main` = deploy). Admin back office, POS, Daily Closing, Finance.
- **Staff app "Dajaj Team"** — React Native 0.75 in `mobile/` (iOS + Android), bundle/app id `com.thestappen.dajajinternal`.
- **Firebase** project `dajaj-pos` (Firestore + Auth). Rules in `firestore.rules`.
- Shared business logic in `shared/` (used by both website and app — never copy logic).

---

## 1. Where things stand right now

| Item | State |
|---|---|
| Website | **Live** at commit `62c2bd6` (custom roles). Later local commit `09842ba` is only the app build bump. |
| Firestore rules | **Published** 28 Nov 2026 (custom roles, `can(feature, access)`). |
| iOS App Store | Build 2 got Guideline 2.1 "information needed" (28 Nov). **Resubmitted with build 3** + iPhone screen recording attached + full review notes → Waiting for Review. Version 1.0, **release = MANUAL** — do not release until Apple grants Unlisted distribution. (Resubmitting a rejected version: API PATCH fails; use App Store Connect version page → *Update Review* → *Resubmit to App Review*.) |
| Unlisted distribution | Request submitted to Apple 27 Nov 2026 (India + UAE, ~10 staff). Waiting for Apple's email. |
| iOS build 5 | **In TestFlight 28 Nov 2026** (internal group). New filter dropdowns / joined bars, Passbook table (newest first, tap a row), custom date range on Transactions + Passbook. Android versionCode 5 set, not built yet (Play internal test planned 29 Nov). Not submitted for review — build 3 is still in App Review. |
| iOS build 3 | In TestFlight (roles + AI photo Quick entry); also the build now in App Review. |
| Android | Play Console app **Dajaj Team** (The Stappen personal account `dev@thestappen.com`, app id 4972531938418940136). Internal testing track, tester list **"Dajaj Team"** (owner's Gmail; add staff emails there). **Release 4 (1.0)** = build 4, **target SDK 36** (Play requires 36; build 3 at SDK 34 was refused and removed from the draft) — **published to internal testers 28 Nov 2026** (target-36 layout checked on the emulator: OK). Testers see the temporary name 'com.thestappen.dajajinternal (unreviewed)' until the Play store listing / app content is completed and reviewed. Bundle: `~/dajaj-build/android/DajajTeam-1.0-4.aab`. Opt-in link: https://play.google.com/apps/internaltest/4701689980697537577 |
| Apple review login | `applereview@dajaj.in`, a **Manager** staff account (password set by the owner in App Store Connect → App Review). **Do not change its role while in review.** Pause it after approval (dajaj.in/admin/staff). |

### Open items / next steps
1. Play: owner opens the opt-in link on an Android phone (signed in with the Gmail on the tester list) and installs. Add staff Gmails to the "Dajaj Team" list. Optional: complete store listing + App content (data safety, content rating, privacy policy) so the real name shows instead of the temporary package name. Future Android builds: bump `versionCode` in `mobile/android/app/build.gradle`, then `cd /Users/syed/dajaj-pos/mobile/android && ./gradlew bundleRelease`; the owner drags the .aab into Play Console (no Play API key on this Mac — a Google service account linked to Play Console would allow uploads from the shell).
1b. Test bill DAJAJ-000089 (₹200 cash, 28 Nov) came from the App Review recording — owner said they will void it.
2. Test a **restricted staff role** end to end (create e.g. "Cashier" with POS only, give it to a test account — not the Apple review account) on web and app: hidden pages, "View only" notes, blocked edits.
3. After Apple approves build 2 **and** grants Unlisted: release manually (App Store Connect API, see §4), share the private App Store link with staff, pause `applereview@dajaj.in`.
4. Next App Store update = build 3 (or later) with roles + photo Quick entry. If build 2 is rejected, submit build 3 instead.
5. Android: real-device test of direct WhatsApp bill sharing; decide on Play Store (internal testing track) if the owner wants it.
6. Raise iOS minimum version to 15 before April 2027 (Apple requirement; currently 13.4).
7. Later / needs owner input: map menu items → stock items so POS sales deduct stock.

---

## 1b. Telegram closing bot — built and deployed 28 Nov 2026

Staff send a photo of the Daily Closing & Stock sheet to the bot, then PhonePe / Zomato / Swiggy screenshots (or type `upi 5400` etc.), check the summary and tap **Save closing**.
- Code: `services/telegramClosingBot.ts` (flow, commands, save), `app/api/webhooks/telegram/route.ts` (webhook, checks the secret header), `lib/telegram/api.ts`, `lib/telegram/actAsStaff.ts` (signs in AS the linked staff member: custom token → ID token → same client Firestore as mobile routes, so rules + audit log apply), `lib/geminiSalesScreenshot.ts` (reads the dashboard figure).
- Sheet reading = the website's Read from Image (`services/dailyClosingImageService.ts`); photo turned upright server-side with `sharp` (added for this).
- Bot-only rules: Tikka order × 8 and Tandoori Kebab order × 4 (sheet writes chickens); stock opening ≠ expected → reason "Opening as per daily sheet"; refuses a day that already has expenses/deposits (from the website) or a sheet dated for another day.
- Linking: Staff & Roles → **Telegram link** next to a person (Admin only) → one-time 24 h `t.me/<bot>?start=<code>` link. Needs Daily Closing **Edit** in their role. Paused staff are refused. `/unlink` in the bot disconnects.
- Firestore (Admin SDK only, default-deny rules keep clients out): `telegram_links`, `telegram_link_codes`, `telegram_drafts`, `telegram_updates` (dedupe of Telegram retries).
- Env on Vercel: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`. After deploy, register the webhook once:
  `curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" -d url=https://www.dajaj.in/api/webhooks/telegram -d secret_token=$TELEGRAM_WEBHOOK_SECRET -d 'allowed_updates=["message","callback_query"]'`
- **Check mode**: photo with caption `check` (or `/check` then a photo within 10 min) → reads the sheet, makes no draft, saves nothing; for a closed day lists differences from what is saved (expenses, deposits, Juice Lab, stock, shawarma, closing cash incl. sign flips).
- Live since 28 Nov 2026: webhook set, owner linked and tested `/status`. Not done yet: a full closing saved through the bot; the Dajaj Team app has no Telegram link button (web only).

## 2. Roles and permissions (custom roles) — built 27–28 Nov 2026

Owner's decisions: **Admin = fixed full access**; old Managers moved to an **editable ready-made "Manager" role**; **only Admins manage staff & roles**.

- **Admin** = `admins/{uid}`. Everything, always.
- **Staff** = `managers/{uid}` with `roleId` (missing → `"manager"`). Access from `staff_roles/{roleId}.perms`:
  `{ pos: ['read','write'], bills: ['read'], … }` — read = view, write = add/change/delete.
- Feature catalog (25 features in 4 groups) + `can()`, `MANAGER_PRESET`: **`shared/features.ts`**.
- UI: **Staff & Roles** — web `/admin/staff` (`app/admin/staff/page.tsx`, `components/staff/RoleEditor.tsx`), app Admin → Staff & roles (`mobile/src/modules/admin/screens/StaffScreen.tsx`, `RoleEditor.tsx`). People tab (assign role, pause, remove, give access) + Roles tab (new / edit / duplicate, View/Edit switches per feature, group quick buttons).
- Enforcement (same keys everywhere): Firestore rules `can()`; API `withMobileFeature` / `withFeature` / `requireFeatureCaller` (via `services/roleService.ts → getStaffAccess`); web page guard `lib/useRequireAuth.ts` + `lib/featureRoutes.ts`; app `whoami` returns `perms` → `mobile/src/core/auth/permissions.ts`, tabs + Admin hub filter, edit buttons hidden when view-only.
- Known trade-off: anyone with **any** Finance feature can read all finance collections at the database level (pages still hidden). Same as old Managers.
- Full description: `ARCHITECTURE.md` → "Roles and permissions".

## 3. What was built in this period (newest first)

| Commit | What |
|---|---|
| `09842ba` | Build 3 (iOS build number 3, Android versionCode 3). |
| `62c2bd6` | Docs: roles model in ARCHITECTURE.md. |
| `201bec7` | **App AI photo Quick entry**: take a receipt photo / pick a payment screenshot → `/api/finance/quick-entry/analyze` (same AI reader as website) fills the form; duplicate + failed-payment warnings. Uses `react-native-image-picker@7.2.3`; `NSCameraUsageDescription` added. |
| `b924860` | App custom roles (tabs, Admin hub, Staff & roles screen, view-only). |
| `5bf6bca` | Web custom roles (Staff & Roles page, guards, FinanceNav filtered + "View only" note, staff land on first allowed page). |
| `155372f` | Roles backend: `shared/features.ts`, `services/roleService.ts`, role APIs `/api/staff/roles(/[id])`, feature checks on routes, rules. |
| `79a8947` | Android: build fix for the space in the path (gradle-plugin patch), app name "Dajaj Team", tab icons match iOS, dark status bar icons, Settings shows real version. |
| `6ac3bb2` | Web `/admin/staff` page (first version); iOS build 2. |
| `cb2e852` | App test fixes after full simulator test. |
| `c2422f1` | RN build fixes for "dajaj pos" folder name kept as patch-package patches (`mobile/patches/`). |
| `d8fd399` | App: Zomato & Swiggy native. |
| `34422c8` | App Admin tab: 22 admin areas native, using the website's APIs. |
| `e43ffcc` | Only Admin + Manager roles (retired POS staff, finance manager, cashier); shared business logic; bill PDFs; app admin hub. |
| `fd3f6ab` | App POS: category rail + item tile grid, cart bar. |
| `9e16ac9` | Staff app: offline POS, Daily Closing parity, POS totals in closing. |

Earlier highlights: bill sharing as a light DAJAJ-branded PDF with optional customer mobile → WhatsApp (Android opens the chat directly; iOS share sheet), order history (Bills tab with day navigation), Zomato import now leads to payout entry like Swiggy, Riders/Orders/Delivery parked behind feature flags (`lib/features.ts`).

## 4. App Store / TestFlight setup (all from this Mac, no Apple ID login needed)

- Team `8X8XFT235G`; ASC app id **6839892628** ("Dajaj Team"); version 1.0.
- ASC API key **RMXMGB2VWR**, issuer `3739ef4d-2fdb-4b9d-a0be-a957e4f42b0b`, file `~/yanivo/apps/mobile/credentials/AuthKey_RMXMGB2VWR.p8` (shared with Yanivo/Shedo).
- Apple Distribution cert in `~/Library/Keychains/dajaj-signing.keychain-db` (password in `~/dajaj-build/signing/keychain.pass`); profile "Dajaj Team App Store".
- **Release a build:** bump `CURRENT_PROJECT_VERSION` in `mobile/ios/DajajFinance.xcodeproj/project.pbxproj` + `BUILD_NUMBER` in `mobile/src/core/diagnostics/deviceInfo.ts` + Android `versionCode`, then run `~/dajaj-build/release.sh` (archives from the space-free symlink `/Users/syed/dajaj-pos`, exports with `~/dajaj-build/ExportOptions.plist`, uploads). Run `pod install` first if native deps changed (`LANG=en_US.UTF-8`, ruby gems bin on PATH).
- **ASC API from the shell:** `node ~/dajaj-build/tools/asc.mjs METHOD /v1/path [json]`. Screenshot upload helper: `~/dajaj-build/tools/upload_shots.py`. Store screenshots: `~/dajaj-build/screens/`.
- TestFlight internal group "Dajaj Team" gets every build automatically (tester: owner's Apple ID).
- Listing done: description, keywords, subtitle "Staff POS for Dajaj", privacy URL `https://www.dajaj.in/privacy`, support `https://www.dajaj.in`, Business/Food & Drink, all-ages rating, free, App Privacy (name, email, phone, user ID, purchase history — app functionality, linked, no tracking), 4 iPhone 6.9" screenshots, review notes.
- **China mainland removed** from availability (its two compliance forms blocked submission).
- To release after approval (release type MANUAL): `POST /v1/appStoreVersionReleaseRequests` for version id `65d777e0-2cba-4840-ad8b-e709d82ffe6f` (or the Release button in App Store Connect).

## 4b. Building on GitHub Actions (preferred since 29 Nov 2026, keeps the Mac's disk/CPU free)

Workflow `.github/workflows/build.yml` ("Build app"), manual only:

```bash
gh workflow run build.yml -R syedahad2205/dajaj-pos -f platform=both -f build_number=7
gh run watch -R syedahad2205/dajaj-pos      # then: gh run download <run id> -R syedahad2205/dajaj-pos
```

- `platform` = android / ios / both. `build_number` sets iOS `CURRENT_PROJECT_VERSION`, Android `versionCode` and the in-app `BUILD_NUMBER` **on the runner only** (the repo is not bumped; bump it in a commit afterwards if you want the repo to match). Empty = whatever the repo has. Every TestFlight upload needs a new number.
- **iOS** (`xcode-27` runner, ~12 min): archives `DajajFinance` Release with manual signing (Apple Distribution cert + profile "Dajaj Team App Store"), exports the .ipa, uploads to TestFlight with `altool` + ASC key RMXMGB2VWR (`upload` input, default on). Never submits for review. The .ipa is also kept as artifact `dajaj-ios-N` (14 days); on failure `archive.log` is kept as `dajaj-ios-log-N`.
- **Android** (ubuntu, ~13 min): `./gradlew bundleRelease` signed with the upload key (fails if it would be debug-signed); .aab is artifact `dajaj-android-N` → drag into Play Console → Internal testing (no Play API key yet).
- Repo secrets: `IOS_DIST_P12_B64` / `IOS_DIST_P12_PASSWORD` (p12 made from `~/dajaj-build/signing/dist.key` + `dist.pem`), `IOS_PROFILE_B64`, `ASC_API_KEY_P8`, `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PROPERTIES` (copy of `~/dajaj-build/signing/android/keystore.properties`; storeFile is rewritten on the runner). Re-set with `gh secret set NAME -R syedahad2205/dajaj-pos < file` when the cert/profile is renewed (both expire 27 Nov 2027).
- Xcode 27 fixes done **only on the runner** (the Mac's Xcode 26 build is unchanged): deployment target raised to iOS 15.0 for every target (Xcode 27 rejects RN 0.75's 13.4), so CI builds need iOS 15+; and the app's `$(TOOLCHAIN_DIR)/usr/lib/swift` search path is pointed at XcodeDefault.xctoolchain (on Xcode 27 it resolved to the Metal toolchain → `swiftCompatibility56` link error). Also overrides `.xcode.env.local` (Mac's Homebrew node path).
- First runs: iOS build 6 uploaded to TestFlight 29 Nov (run 46230061822); Android versionCode 6 .aab in run 46227357120 (not yet in Play).
- GitHub Free: macOS minutes count ×10, so an iOS run costs ~120 of the 2,000 monthly minutes (shared with the games).

## 5. Build / dev notes (gotchas)

- The repo path has a space (`dajaj pos`): React Native scripts break → fixed by `mobile/patches/*.patch` (applied by patch-package on `npm install`). Release archive must run from `/Users/syed/dajaj-pos` (symlink).
- Android: compileSdk/targetSdk **36** (`mobile/android/build.gradle`) with `android.suppressUnsupportedCompileSdk=36` in `gradle.properties` (AGP 8.6 predates 36). Release signing reads `~/dajaj-build/signing/android/keystore.properties` (upload key + password there; never commit). Build release from the symlink path `/Users/syed/dajaj-pos`.
- `mobile` npm needs `--legacy-peer-deps`. Android needs `mobile/android/local.properties` (`sdk.dir=…`, not committed).
- Android emulator: AVD **`xperia_tall`** works; `Pixel_3a…` AVD is broken. **Run only one emulator/simulator at a time** (Mac RAM).
- iOS simulator for Debug: iPhone 17 Pro with the debug app installed as `com.syntaxandco.dajajfinance` (keeps the owner's sign-in). Metro on 8081 (`/tmp/dajaj-metro.log`); if it hangs, restart with `--reset-cache`.
- The app talks to `https://www.dajaj.in` (not `dajaj.in`: the redirect drops the Authorization header).
- Local `.env.local` has no Firebase Admin creds → server routes that use Firebase Admin only work on Vercel.
- Verify rules without publishing: `npx -y firebase-tools@13 deploy --only firestore:rules --dry-run --project dajaj-pos`.
- Before pushing web: `npx tsc --noEmit -p .` and `npx next build` (lint errors fail the Vercel build).

## 6. Owner's working rules (keep following)

- **Ask before**: pushing `main` / deploying, publishing Firestore rules, writes to live data, anything sent to Apple/Google.
- Never type the owner's passwords or 2FA codes; the owner enters them.
- Don't commit the owner's own local edits: root `package.json`, root `package-lock.json`, `services/financeDashboardService.ts`, `mobile/ios/.xcode.env.local`.
- One simulator/emulator at a time.
- Daily Closings on dajaj.in are filled from sheet photos via the `dajaj-daily-closing` skill (done through 26 Nov 2026).
