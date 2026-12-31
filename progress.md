# Kratos — De-Googled AOSP Multi-Sport Fitness Tracker (Fork di RUNSTR)

**Identità:** `Kratos` (`dev.spellboundfit.kratos`, v0.3.0)  
**Base upstream:** `https://github.com/RUNSTR-LLC/RUNSTR.git` (`main` @ `e15543d7`, MIT License preservata in `LICENSE`)  
**Componenti portati / adattati da:** [Roadstr](https://github.com/roadstrapp/roadstr-app) (`roadstrapp/roadstr-app`, MIT License)  
**Ultimo aggiornamento:** 2026-12-31

---

## 1. De-Googling Senza Compromessi & Drop iOS — COMPLETATO

- [x] **Drop completo iOS / Apple**
  - Rimossa fisicamente la directory `ios/`.
  - Rimossi `expo-apple-authentication`, `@yzlin/expo-healthkit`, `expo-symbols`, `src/services/fitness/healthKitService.ts`, `src/services/activity/WorkoutSessionBridge.ts`.
- [x] **Rimozione completa Health Connect**
  - Rimossi `react-native-health-connect`, `expo-health-connect`, `plugins/withHealthConnect.js`, `src/services/fitness/healthConnectService.ts`, `com.google.android.apps.healthdata`, `HealthConnectPermissionDelegate` e permessi `android.permission.health.*`.
- [x] **Rimozione Google Play Services, Firebase (FCM), MediaPipe & residui morti**
  - Rimossi `expo-location`, `expo-task-manager`, `expo-notifications`, `expo-background-fetch`, `react-native-mediapipe`, `android/app/src/main/assets/pose_landmarker_lite.task`, `patches/react-native-mediapipe+0.6.0.patch`, `expo-speech-recognition`, `expo-android-pedometer`, `plugins/withKspVersion.js`, `expo-camera`, `react-native-vision-camera`, `react-native-worklets-core`, `expo-auth-session`, `expo-web-browser`, `expo-sensors`, `expo-media-library`, `@anthropic-ai/sdk`.
  - Rimossi tutti i `<meta-data>` Firebase dal manifest.
  - Aggiunto blocco hard Gradle in `android/app/build.gradle`:
    ```groovy
    configurations.all {
        exclude group: 'com.google.android.gms'
        exclude group: 'com.google.firebase'
    }
    ```
- [x] **Rebranding Android**
  - Package & namespace spostati da `com.anonymous.runstr.project` a `dev.spellboundfit.kratos` (`MainApplication.kt`, `MainActivity.kt`, `app.json`, `android/app/build.gradle`, `android/settings.gradle`, `strings.xml`, `zapstore.yaml`).

---

## 2. Moduli Nativi AOSP & Integrazione SpellboundOS / SpellboundFit — COMPLETATO

- [x] **GPS 100% AOSP (`android/app/src/main/java/dev/spellboundfit/kratos/`)**
  - `KratosLocationForegroundService.kt`: usa esclusivamente `android.location.LocationManager` (`GPS_PROVIDER`, fallback AOSP `FUSED_PROVIDER` API 31+ / `NETWORK_PROVIDER`), `PARTIAL_WAKE_LOCK`, buffering thread-safe `KratosLocationBus` quando JS è in background, notifica foreground `setOngoing(true)` silenziosa su canale `kratos_tracking_active` (ignorata da SpellboundFit `WatchNotificationListener` per evitare spam sull'orologio).
  - `KratosLocationModule.kt` + `src/services/native/AospLocationService.ts`: bridge React Native completo che sostituisce `expo-location` e `expo-task-manager`.
- [x] **Notifiche native AOSP per SpellboundFit → SpellboundOS**
  - `KratosNotificationModule.kt` + `src/services/native/SpellboundNotificationService.ts`: zero FCM, canali nativi `NotificationCompat`:
    - `kratos_workout_milestones` (non-ongoing → inoltrata da `WatchNotificationListener` a SpellboundOS a ogni split/lap).
    - `kratos_workout_summary` (non-ongoing → inoltrata a fine allenamento con distanza, tempo, passo/velocità e D+).
    - `kratos_nostr_alerts` (non-ongoing → formattata per `NostrClientRegistry` / SpellboundFx su zap/like/commenti).
  - Rilevamento automatico di `dev.spellboundfit` (dichiarato in `<queries>` nel manifest) e toggle dedicato in Impostazioni.
- [x] **Import locale-first da SpellboundOS (`src/services/fitness/SpellboundImportService.ts`)**
  - Implementa il contratto `spellbound.runstr.workout.v1` di `RunstrImportBridge.java` (validazione schema, UUIDv4 RFC 4122, checksum SHA-256 canonico, ledger anti-duplicati, salvataggio locale `source: 'spellboundos'` senza auto-pubblicazione Nostr).
  - Supporta anche bozze locali NIP-101e (`kind: 1301`, `local_draft_only: true`) importabili da Settings → SpellboundOS.

---

## 3. Motore Multi-Sport di Movimento — COMPLETATO

- [x] **Catalogo centrale (`src/config/activities.ts`) — 10 sport di movimento**
  - `running` (Corsa, preset 5K/10K/Mezza/Maratona)
  - `marathon` (Fondo / Maratona, preset Mezza/30K/Maratona/Ultra 50K)
  - `trail_running` (Trail Running)
  - `cycling` (Ciclismo su strada — split 5 km)
  - `gravel` (Gravel — split 5 km)
  - `mtb` (MTB — split 5 km)
  - `hiking` (Hiking / Trekking)
  - `walking` (Camminata)
  - `nordic_skiing` (Sci di fondo)
  - `ski_touring` (Scialpinismo / Skialp)
- [x] **Tracking & Metriche avanzate**
  - Filtro GPS per-sport in `SimpleRunTrackerTask.ts` + `SimpleRunTracker.ts`.
  - Smoothing altimetrico (media mobile 5 campioni + isteresi 3m) con tracciamento sia **D+ (`elevationGain`)** che **D- (`elevationLoss`)**.
  - Tracciamento **velocità istantanea**, **velocità media** e **velocità massima** (`km/h` / `mph`).
  - Split multi-sport configurabili (1 km corsa/trail/hiking/sci, 5 km ciclismo/gravel/MTB) con notifica discreta verso SpellboundOS.
  - Generalizzazione pubblicazione Nostr **Kind 1301** (`run1301.ts`, `client: Kratos`, `avg_speed`, `max_speed`, `elevation_gain`, `elevation_loss`) e riconoscimento completo in `activityInference.ts` / `parse1301.ts`.
- [x] **UI Multi-Sport**
  - Selettore sport + preset gara in `RunningTrackerScreen.tsx` con metriche secondarie adattive per disciplina.
  - `WorkoutSummaryModal.tsx`, `EnhancedWorkoutCard.tsx`, `WorkoutDetailModal.tsx`, `UnifiedWorkoutsTab.tsx` (con filtri per sport), `StatsCard.tsx`, `NostrLeaderboardService.ts`, `FitnessTrackingSection.tsx`.

---

## 4. Integrazioni da Roadstr, Mappa Pure-2D, Vault Criptato & Pubblicazione Nostr Privacy-First — COMPLETATO

- [x] **Start a freddo GNSS AOSP (portato da [Roadstr](https://github.com/roadstrapp/roadstr-app): `AndroidLocationManagerSource.kt` / `NativeRoadTestLocationController.kt`)**
  - `KratosGnssAssistance` in `KratosLocationForegroundService.kt`: iniezione asincrona PSDS/XTRA e tempo NTP su thread daemon con cooldown, `LocationRequest.QUALITY_HIGH_ACCURACY` a latenza zero (API 31+) e probe parallelo `getCurrentLocation` (API 30+).
  - `KratosLocationModule.kt`: `startWarmup()` / `stopWarmup()` con grace period di 5s, seeding multi-provider `isBetterCachedFix()`, stato satelliti in tempo reale (`GnssStatus.Callback`).
- [x] **Mappa Pure-2D senza MapLibre & Misuratore Distanza (portati da Roadstr: `NativeMapDistance.kt`, `NativeMapCursorOverlayView.kt`)**
  - `src/utils/routeGeometry.ts`: distanza geodesica WGS-84 Vincenty, proiezione Web Mercator, semplificazione RDP, encoding polyline & geohash, statistiche altimetriche e inferenza terreno (`flat`, `rolling`, `hilly`, `mountain`, `trail`, `paved`).
  - `src/components/map/Kratos2DMap.tsx` + `ElevationProfileChart.tsx`: tile raster 2D dark con fallback automatico OSM e griglia topografica offline, polyline viola Nostr, cursore direzionale di Roadstr, barra scala dinamica e controlli zoom `+/-`.
- [x] **Vault Criptato su Dispositivo (adattato da Roadstr: `NativeRoadTestProtectedPreferences.kt`)**
  - `KratosCryptoModule.kt` + `EncryptedVaultService.ts`: cifratura hardware-backed **AndroidKeyStore AES-256-GCM** (nonce casuale 12 byte, tag 128-bit, AAD legato alla chiave, I/O atomico thread-safe) applicata a cronologia allenamenti, tracce GPS, checkpoint di crash recovery (`WorkoutRecovery.ts`) e stash per-account al sign-out (`accountRunStash.ts`).
- [x] **Pubblicazione Nostr Opt-In (`kind: 1301` + `kind: 33301`)**
  - Toggle esplicito **"Include Route Map on Nostr"** in `WorkoutSummaryModal.tsx`: se attivo pubblica `kind: 1301` con `polyline`/`g`/`bounds` + evento mappa `kind: 33301` (GeoJSON `Feature(LineString)`); se disattivo rimuove ogni coordinata e pubblica solo distanza e statistiche.
- [x] **Audit di debug & verifica su dispositivo**
  - Risolti bug di propagazione rotta in Cronologia (`localToWorkout`), unità del passo (`WorkoutSummaryModal`, `WorkoutDetailModal`, `saveSpellboundWorkout`), persistenza terreno modificato, protezione dimensione backup NIP-44 (`BackupService`), sincronizzazione I/O vault e isolamento cifrato per sign-out / delete account.

---

## 5. Warrior Badges (NIP-58) & Interoperabilità RUNSTR ↔ Kratos (v0.2.0)

- [x] **Motore Warrior Badges & Sicurezza NIP-58** (*idea suggerita da Vaeringr `npub12ujuf2pf9qz66zvfrw0c2qx9jfyumxr28pn5575zry24z6aylqsqgnnume`*)
  - Catalogo centrale da **41 badge progressivi** (`src/config/warriorBadges.ts` + `src/config/warriorBadgeAssets.ts`): 4 tier per ognuno dei 10 sport + Pantheon Sovereign Titan (Tier V).
  - Motore offline-first (`WarriorBadgeEngine.ts`), ledger cifrato nel vault AES-256-GCM (`WarriorBadgeStorageService.ts`), persistenza zero-loss in `accountRunStash.ts`, `BackupService.ts`, `RestoreService.ts`, `Nostr1301ImportService.ts`.
  - Protocollo NIP-58 hardened (`Nip58BadgeProtocol.ts`, `KratosNip58Service.ts`): `kind: 30009` / `8` / `10008` non-distruttivo, zero chiavi issuer nel client, validazione HTTPS raster-only, condivisione `kind: 1` anti-doxxing senza coordinate GPS.
  - UI completa: `WarriorBadgesScreen.tsx`, `WarriorBadgesStrip.tsx`, `BadgeDetailModal.tsx`, `BadgeUnlockModal.tsx`, `WarriorBadgeArtwork.tsx` integrati in `App.tsx`, `ProfileScreen.tsx` e `WorkoutSummaryModal.tsx`.
- [x] **9 Fix di Interoperabilità Bidirezionale RUNSTR ↔ Kratos**
  - Tag `#t Running` / `#t Cycling` cross-sport (`run1301.ts`), parsing imperiale `min/mi` + `mph` + decimali con virgola + split fuori ordine (`parse1301.ts`), classificazione leaderboard corsa (`isRunningWorkout.ts`, `NostrLeaderboardService.ts`), protezione split troncati (`bestEfforts.ts`), dedup alias sport (`workoutDedup.ts`, `LocalWorkoutStorageService.ts`, `Nostr1301ImportService.ts`, `RestoreService.ts`), merge non-distruttivo `kind: 0` (`NostrProfilePublisher.ts`, `profileValidation.ts`).
- [x] **41/41 artwork Warrior Badges completati, verificati visivamente e registrati** in `assets/images/badges/` e `src/config/warriorBadgeAssets.ts` (tutti i 10 sport T1–T4 + Pantheon Tier V).
- [x] **SpellboundOS Watch App (`watch-app/`) & Direct Live Telemetry Link** (`KratosWatchLinkModule.kt`, `KratosWatchTelemetryProvider.kt`, `SpellboundWatchLinkService.ts`): app WebAssembly API 2 in 25 lingue con streaming in tempo reale di distanza, velocità media/istantanea, calorie, tempo, passo, D+, HR e comandi da polso tramite SpellboundFit.
- [x] **Private On-Device Body Profile (`BodyProfileScreen.tsx`, `LocalBodyProfileService.ts`, `bodyProfileMetrics.ts`)**: profilo biometrico cifrato solo su dispositivo (AndroidKeyStore AES-256-GCM, mai sincronizzato su Nostr/backup/BLE) per BMI, BMR, TDEE, zone FC e stima personalizzata delle calorie.
- [x] **Rimozione post-pubblicazione mappa (NIP-09) & Amber Profile Retry**: `removeRouteMap.ts` (`kind: 33301` tombstone + `kind: 5` deletion + repost `kind: 1301` pulito), backup NIP-44 senza tracce non pubblicate e retry automatico del profilo `kind: 0` dopo login Amber.

- [x] **Hotfix v0.2.1 — Arena Leaderboard, Import Data & Profile Sync**: rimosso `#t RUNSTR` dalla query Arena (`LEADERBOARD_RUNNING_TAGS` solo running), query parallela `authors: [myHex]`, guardia EOSE su relay vuoti; fix NIP-55 `nostrsigner:<payload>` + `pubKey`/`pubkey` per `nip44_encrypt`/`nip44_decrypt` in `AmberNDKSigner.ts`, fetch relay con timeout in `RestoreService.ts`, `waitForMinimumConnection` in `Nostr1301ImportService.ts`, fallback `Import Published Runs` in `ImportDataModal.tsx`; `retryProfileLoad` anche al cold-start/Bunker e propagazione immediata in `NavigationDataContext`; copy onesto *"Request route map removal"* su NIP-09.
- [x] **v0.2.2 — Relay personalizzati**: Impostazioni → Nostr → "Your relays" (max 10, in aggiunta ai default), solo `wss://` (nessun `ws://`, nemmeno in LAN), validazione URL anti-SSRF ripetuta su input/caricamento/pool e verifica firma su ogni evento dai relay utente.
- [x] **v0.3.0 — Consegna ai relay, split per distanza, app watch 1.1.0**: un allenamento preso solo da alcuni relay viene riproposto agli altri (`relayRebroadcast.ts`, solo eventi già firmati e già pubblici, max 30 voci / 7 giorni / 40 tentativi) e l'app dice quanti relay lo hanno; split e `avg_pace` del `kind: 1301` corretti per gli sport con split ogni 5 km; cifratura di AsyncStorage installata prima del caricamento dell'app (`installEncryptedStorage.ts`); app watch con passo medio per gli sport a piedi e `spellbound.h` nella sua cartella, come chiede lo store.

---

## 6. Verifica & Build (v0.1.0, v0.2.0, v0.2.1)

- `npx tsc --noEmit`: 0 errori.
- Jest suite Kratos (`routeGeometry`, `activities`, `kratosMultiSport1301`, `DistanceFreezeTest`): tutti verdi.
- Verifica dipendenze Gradle (`releaseRuntimeClasspath`): **0** artefatti `com.google.android.gms` / `com.google.firebase`.
- APK release standalone (`arm64-v8a`) compilato e testato su dispositivo fisico via ADB.
