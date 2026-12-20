<p align="center">
  <img src="assets/images/icon.png" width="140" height="140" alt="Kratos Logo" />
</p>

<h1 align="center">KRATOS</h1>

<p align="center">
  <strong>Sovereign, 100% De-Googled AOSP Multi-Sport Fitness Tracker on Nostr</strong><br/>
  Pure Android GNSS • Zero Google Play Services • Two-Way SpellboundOS Watch Integration • NIP-101e
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-0.2.2-8B5CF6.svg" alt="Version 0.2.2" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-8B5CF6.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Android-100%25%20AOSP-22C55E.svg" alt="100% AOSP" />
  <img src="https://img.shields.io/badge/Google%20Play%20Services-ZERO-EF4444.svg" alt="Zero GMS" />
  <img src="https://img.shields.io/badge/Protocol-Nostr%20NIP--101e%20%2F%20NIP--55-A855F7.svg" alt="Nostr NIP-101e" />
</p>

---

## Screenshots

<p align="center">
  <img src="assets/screenshots/login.png" width="250" alt="Kratos Onboarding" />
  &nbsp;&nbsp;
  <img src="assets/screenshots/home.png" width="250" alt="Kratos Multi-Sport Tracker" />
  &nbsp;&nbsp;
  <img src="assets/screenshots/arena.png" width="250" alt="Kratos Weekly Nostr Arena" />
</p>

---

## Why Kratos?

**Kratos** (`dev.spellboundfit.kratos`) is an independent, Android-only, strictly de-Googled fork of [RUNSTR](https://github.com/RUNSTR-LLC/RUNSTR) rebuilt for GrapheneOS, LineageOS, CalyxOS, and stock AOSP devices.

### Zero Google & Zero Proprietary Bloat
- **0 Google Play Services (`com.google.android.gms`)** — hard-excluded in Gradle (`configurations.all`) and verified against `releaseRuntimeClasspath`.
- **0 Firebase / FCM (`com.google.firebase`)** — all workout and social alerts use pure Android `NotificationCompat` channels.
- **0 Health Connect & 0 MediaPipe** — removed completely along with all iOS / Apple HealthKit code.
- **100% AOSP Hardware GNSS (`KratosLocationForegroundService` + [Roadstr](https://github.com/roadstrapp/roadstr-app) Cold-Start Engine)** — directly consumes `android.location.LocationManager` (`GPS_PROVIDER`) with non-blocking PSDS/XTRA + NTP time injection priming, API 31+ zero-batching `QUALITY_HIGH_ACCURACY` requests, parallel `getCurrentLocation` initial probes, multi-provider cached seeding, live `GnssStatus` satellite telemetry, and pre-workout GNSS warm-up with a 5-second stop grace window.
- **Lightweight Pure-2D Map & Route Recorder (Zero MapLibre)** — standard OpenStreetMap slippy tiles recolored dark on-device via `ColorMatrix` (no CARTO or proprietary map SDKs) with an offline topographic grid backdrop, interactive swipe-pan + one-tap recenter, WGS-84 Vincenty distance, [Roadstr](https://github.com/roadstrapp/roadstr-app)-derived directional arrow cursor, always-rendered vivid local route trail on workout completion, post-workout elevation profile chart, and automatic terrain classification (`flat`, `rolling`, `hilly`, `mountain`, `trail`, `paved`).
- **Focused Active Recording UX** — obsidian-violet interface with copyright-safe Corinthian helm branding and night-mode splashscreen, compact Hold-to-Start trigger, safe `END & SAVE` control, and pinned `TrackerControls` that automatically hide the `TRAIN` / `ARENA` bottom navigation bar while a session is active.
- **Hardware-Backed Encrypted On-Device Vault (`KratosCryptoModule`)** — every workout, crash-recovery checkpoint, per-account sign-out stash, and full GPS route track is stored locally encrypted at rest using **AndroidKeyStore AES-256-GCM** with random 12-byte nonces and key-bound AAD (adapted from Roadstr's encrypted storage architecture).

---

## 10 Outdoor Movement Sports

Every discipline has its own GPS filter thresholds, primary metric (pace vs. speed), elevation smoothing (5-sample moving average + 3 m hysteresis for **D+** and **D-**), split interval, MET calorie model, and NIP-101e (`kind: 1301`) tagging:

| Sport | Primary Metric | Split Interval | Race / Target Presets |
| :--- | :--- | :--- | :--- |
| **Running** | Pace (`min/km`) | 1 km | 5K, 10K, Half, Marathon |
| **Fondo / Marathon** | Pace (`min/km`) | 1 km | Half, 30K, Marathon, Ultra 50K |
| **Trail Running** | Pace + Elev D+/D- | 1 km | — |
| **Road Cycling** | Speed (`km/h`) + Max | 5 km | — |
| **Gravel** | Speed (`km/h`) + D+/D- | 5 km | — |
| **MTB** | Speed (`km/h`) + D+/D- | 5 km | — |
| **Hiking / Trekking** | Pace + Elev D+/D- | 1 km | — |
| **Walking** | Pace (`min/km`) | 1 km | — |
| **Nordic Skiing** | Pace / Speed + D+ | 1 km | — |
| **Ski Touring (Skialp)** | Pace + Elev D+/D- | 1 km | — |

---

## Warrior Badges & NIP-58 Achievements

Kratos includes a **41-badge progressive achievement system** spanning all 10 outdoor sports (4 cumulative distance tiers per sport: *Tier I Bronze Initiate → Tier II Iron Hoplite → Tier III Champion → Tier IV War-Titan*) plus the supreme **Tier V Pantheon Sovereign Titan** omni-sport mastery badge:

- **Offline-First & Hardware-Encrypted Ledger (`WarriorBadgeEngine` + `WarriorBadgeStorageService`)**: Evaluates deduplicated cumulative distance across local GPS workouts, SpellboundOS imports, and verified Nostr `kind: 1301` records with strict zero-loss persistence across sign-out stashes (`accountRunStash`) and NIP-44 encrypted backups/restores.
- **Strict NIP-58 Interoperability (`Nip58BadgeProtocol` + `KratosNip58Service`)**: Supports official issuer-signed Badge Definitions (`kind: 30009`), immutable Badge Awards (`kind: 8`), non-destructive Profile Badges (`kind: 10008` — preserving all existing badges from Roadstr, Damus, Primal, and other clients), and optional privacy-clean milestone showcase notes (`kind: 1`) with **zero GPS coordinates or route leakage**.
- **Anti-Doxxing & Security by Design**: Client builds never embed issuer private keys; remote badge images enforce HTTPS-only raster validation (rejecting SVG/SSRF); unlocked badges surface in the Profile strip, dedicated Warrior Badges gallery, and post-workout celebration modal.

*Special thanks to **Vaeringr** (`npub12ujuf2pf9qz66zvfrw0c2qx9jfyumxr28pn5575zry24z6aylqsqgnnume`) for inspiring the Warrior Badges feature.*

---

## Two-Way SpellboundOS & SpellboundFit Integration

Kratos is engineered to interoperate natively and offline-first with **SpellboundFit** (`dev.spellboundfit`) and **SpellboundOS**:

- **SpellboundOS WebAssembly Watch App & Direct BLE Telemetry Link (`watch-app/` + `KratosWatchLinkModule`)**:
  - Dedicated Google-free WebAssembly watch app (`API level 2`, **25 languages**) paired through SpellboundFit Companion (`content://dev.spellboundfit.watchlink`, caller-verified `KratosWatchTelemetryProvider`), streaming live distance, speed, calories, elapsed time, pace, `D+`, and heart rate with wrist **Pause/Resume**, **Lap**, and **Stop** controls.
- **Private On-Device Body Profile (`BodyProfileScreen` + `LocalBodyProfileService`)**:
  - Strictly local hardware-encrypted biometric profile (weight, height, age, sex — never sent to Nostr, backups, or BLE) powering BMI/BMR/TDEE/HR zones and personalized elevation-adjusted workout calories.
- **Live Watch Workout Control Card (`kratos_workout_watch_control`)**:
  - Posted as a non-ongoing notification with stable `(tag, id)` so SpellboundFit's `WatchNotificationListener` mirrors and updates it in-place on SpellboundOS without notification spam (while the silent ongoing GPS service notification on `kratos_tracking_active` stays phone-only).
  - Exposes 4 native Android `NotificationCompat.Action` buttons executed via `WatchNotificationListener.executeWatchAction()` back into `KratosWatchActionReceiver`:
    - **Pause / Resume** — live pause/resume from the wrist
    - **Lap** — marks a manual lap & sends instant lap feedback
    - **Stop** — ends and saves the workout cleanly
    - **Note** (`RemoteInput`) — voice-dictated or quick-reply note attached directly to the workout
- **Interactive Workout Summary (`kratos_workout_summary`)**:
  - Mirrors completed stats with **Publish Nostr** (`kind: 1301`), **Keep Local**, and **Add Note** watch actions.
- **Test Watch Link (`Settings → Fitness Tracking → Ping Watch`)**:
  - Sends an interactive `Confirm` / `Reply` test notification to verify the full round-trip loop with SpellboundOS.
- **Local-First Workout Import (`spellbound.runstr.workout.v1`)**:
  - Implements the offline `RunstrImportBridge` schema with RFC 4122 UUIDv4 validation, canonical SHA-256 checksum verification, duplicate-UUID ledger protection, and unsigned local NIP-101e draft import (never auto-publishes without user consent).

---

## Security Hardening & Nostr Sovereignty

- **External Signers Only (Zero `nsec`)**: Direct `nsec` paste, local key generation, and private key clipboard export are removed by design. Authenticate exclusively with **Amber (NIP-55, package-pinned to `com.greenart7c3.nostrsigner`)** or a **Remote Bunker (NIP-46 `bunker://` over validated public `wss://` relays)**. Legacy `nsec` material from older installs is automatically purged on startup while preserving encrypted local workouts.
- **100% Encrypted On-Device Storage (`KratosCryptoModule` + `EncryptedAsyncStorageBridge`)**: Every local workout, GPS route, crash-recovery checkpoint, sign-out stash, NIP-46 pairing payload, preference, and cache entry is encrypted at rest using **AndroidKeyStore AES-256-GCM** (random 12-byte IV, 128-bit auth tag, key-bound AAD, strict `0600`/`0700` owner-only permissions). Android cloud backup & Android 12+ device-to-device data extraction are explicitly blocked (`allowBackup="false"`, `backup_rules.xml`, `data_extraction_rules.xml`), and `FLAG_SECURE` prevents task-switcher thumbnails and screen capture of private routes.
- **Anti-Doxxing Pre-Publish Preview (`NostrPublishPreviewModal`)**: Route map sharing defaults to **OFF**. Every Nostr publish opens a mandatory preview displaying the exact public `kind: 1301` post — and when GPS route sharing (`kind: 33301` GeoJSON `Feature(LineString)`) is enabled, renders a live **2D map preview with an explicit location/doxxing warning** and inline one-tap strip toggle before signing.
- **Defense Against Relay Floods, SSRF, DoS & Forgery**:
  - `usesCleartextTraffic="false"` + `network_security_config.xml` (HTTPS/WSS only, system CAs only).
  - Strict anti-SSRF URL validation rejecting `http://`, `ws://`, loopback, RFC 1918, link-local (`169.254.x.x`), IPv6-mapped, and `.local`/`.internal` destinations.
  - Cryptographic Schnorr signature verification (`verifySignature`), hard event/tag/split bounds (`O(1)` split indexing), prototype-pollution-safe bounded JSON parsing (`safeJsonParse`), Trojan-Source bidi sanitization, sliding-window rate limiters, and production log scrubbing.
- **Weekly Nostr Arena Leaderboard** aggregated directly from verified public relay events.

---

## Building from Source

### Prerequisites
- Node.js 20+ and npm
- OpenJDK 21
- Android SDK (API 35, Build-Tools 35.0.0, NDK `26.1.10909125`)

### Release Signing Configuration

Release builds enforce a dedicated signing keystore (never falling back to `debug.keystore` and failing fast if credentials are missing). Gradle resolves signing configuration in the following order:

1. Gradle properties or environment variables: `KRATOS_UPLOAD_STORE_FILE`, `KRATOS_UPLOAD_STORE_PASSWORD`, `KRATOS_UPLOAD_KEY_ALIAS`, `KRATOS_UPLOAD_KEY_PASSWORD`
2. `android/keystore.properties` (gitignored)
3. `~/Documents/vscode/keystores/kratos/keystore.properties` (local default outside the repository)

Example `keystore.properties`:
```properties
storeFile=kratos-release.jks
storePassword=YOUR_STRONG_PASSWORD
keyAlias=kratos-release
keyPassword=YOUR_STRONG_PASSWORD
```

### Steps
```bash
npm install
npm run typecheck
npm test

# Verify zero Google Play Services / Firebase in release dependency graph
cd android
./gradlew app:dependencies --configuration releaseRuntimeClasspath | grep -Ei "gms|firebase" || echo "ZERO GMS/FIREBASE"

# Build signed standalone release APK (arm64-v8a)
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The signed APK is output to `android/app/build/outputs/apk/release/app-release.apk`.

---

## Support Kratos

Kratos is free, open-source, and has zero ads, tracking, or telemetry. If you enjoy using it, you can zap or donate via Lightning directly from **Settings → Donate via Lightning** (`lwb89@blink.sv`).

---

## Upstream Attribution & Credits

Kratos stands on the shoulders of two open-source, Nostr-native projects:

- **[RUNSTR](https://github.com/RUNSTR-LLC/RUNSTR)** by RUNSTR LLC (MIT License, forked from `main` @ `e15543d7`) — original React Native fitness tracker architecture, NIP-101e (`kind: 1301`) workout sync, Nostr relay pooling, and NIP-55 Amber signing foundations. Refactored in Kratos to drop iOS and all Google/Firebase/Health Connect dependencies, introduce a 10-sport pure-AOSP engine, add two-way SpellboundOS watch controls, and rebuild the brand and UI.
- **[Roadstr](https://github.com/roadstrapp/roadstr-app)** by Roadstr contributors (MIT License) — credited for the de-Googled Android tracking & security components ported and adapted into Kratos:
  - **Cold-start AOSP GNSS acceleration** (`AndroidLocationManagerSource.kt` / `NativeRoadTestLocationController.kt` → `KratosLocationForegroundService.kt` & `KratosLocationModule.kt`): daemon-thread PSDS/XTRA + NTP time injection, API 31+ zero-batching `LocationRequest.QUALITY_HIGH_ACCURACY`, parallel `getCurrentLocation()` initial fix probe, multi-provider `isBetterCachedFix()` seeding, and the 5-second GNSS warm-up stop grace window.
  - **WGS-84 Vincenty geodesic distance** (`NativeMapDistance.kt` → `src/utils/routeGeometry.ts`): ellipsoidal distance computation with Haversine antipodal fallback.
  - **2D directional navigation cursor geometry** (`NativeMapCursorOverlayView.kt` → `src/components/map/Kratos2DMap.tsx`): arrowhead cursor path and GPS accuracy ring.
  - **Hardware-backed AndroidKeyStore AES-256-GCM vault pattern** (`NativeRoadTestProtectedPreferences.kt` → `KratosCryptoModule.kt` & `EncryptedVaultService.ts`): versioned GCM envelope with random 12-byte nonces, 128-bit auth tags, and key-bound AAD.

- **Community Idea Credit**: Special thanks to **Vaeringr** (`npub12ujuf2pf9qz66zvfrw0c2qx9jfyumxr28pn5575zry24z6aylqsqgnnume`) for the original **Warrior Badges** idea.

## License

Licensed under the **[MIT License](LICENSE)** — preserving the copyright notices of RUNSTR LLC, Roadstr contributors, and Kratos (`Lwb89dev`).
