# Kratos / RUNSTR Watch App for SpellboundOS

A lightweight, Google-free WebAssembly watch app (`API level 2`) for SpellboundOS that connects to **Kratos** (`dev.spellboundfit.kratos`) and **RUNSTR** through the encrypted **SpellboundFit** companion link.

## Features

- **Primary live metrics at a glance**:
  - **Distance** (`km` / `mi`)
  - **Average speed** (`km/h` / `mph`)
  - **Calories burned** (`kcal`) — computed on-phone using Kratos's local-only biometric profile
  - **Elapsed time**, sport badge, source badge (`KRATOS` / `RUNSTR`), and live heart rate
- **Page 2 — Details & Wrist Controls** (swipe up/down, turn crown, or tap bottom bar):
  - Live pace, current speed, elevation gain (`D+`)
  - **Pause / Resume**, **Lap**, and **Stop** (with two-tap confirmation)
- **25 Languages** (follows SpellboundOS language live): all 22 EU official languages except Irish and Maltese (`bg, cs, da, de, el, en, es, et, fi, fr, hr, hu, it, lt, lv, nl, pl, pt, ro, sk, sl, sv`), plus Russian (`ru`), Chinese (`zh`), and Japanese (`ja`).
- **Privacy & battery**:
  - Zero Google dependencies, zero network calls, zero GPS coordinates or body-profile data sent to the watch
  - Redraws only when new telemetry or touch input arrives (no continuous animation loop)
  - Stores only the last viewed page index (`page`, 4 bytes) in private watch KV storage

## Build & Verify

```sh
chmod +x build.sh
./build.sh
```

Outputs `build/kratos-watch.wasm` and runs `spellbound apps check` against both the compiled WebAssembly module and the source directory.
