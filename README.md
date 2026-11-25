# My Reels

A personal, offline, read-only Android app that plays your phone gallery videos in a
TikTok-style vertical feed. Arabic UI, light theme (the player stays dark), portrait only.

**Hard rules baked into the design:** the app never moves, renames or deletes
gallery media on its own (hiding copies the file into the app sandbox first).
Explicit user actions CAN delete gallery files after a verified copy: delete
from device, vault import, and the in-app trash. No analytics.
All data stays on the device. The app works 100% offline — it performs no
network requests at all (the download feature was removed in v6.0).

## Features

- **Vertical video feed** from the device gallery (MediaStore videos), synced automatically
  (app start / foreground / gallery change listener / manual rescan).
- **Folders built automatically** from gallery albums (TikTok, WhatsApp Video, Camera…
  mapped to Arabic display names). One video belongs to exactly one folder.
  Unmatched videos go to **غير مصنف**.
- **Feed scopes**: general feed (mixed, seeded shuffle, unseen first) or a single-folder
  feed (unseen newest first, then seen).
- **Seen rule**: seen only after watching min(10 s, 80% of duration) of real playback
  (seeks/pauses never count). Under that it stays unseen and can reappear.
- **Like** (heart) — a flag; the liked view is the pseudo-folder **المعجب بها**.
  The video never moves or duplicates.
- **Comments** — plain-text personal notes per video in a TikTok-style bottom sheet
  (add / edit / delete, Arabic dates, 2000-char limit).
- **Share** — shares the actual video file through the Android share sheet
  (cache-copy fallback, the original is never touched).
- **Per-video playback speed** (0.5–2x, persisted per video), **global mute** (session-only by design).
- **Gestures**: single tap = play/pause, double tap = zoom toggle (2.5x at tap point),
  pinch 1x–4x, pan while zoomed with edge clamping, vertical swipe = next/previous.
- **Clean screen mode**, **fullscreen for landscape videos**, loop playback,
  keep-awake while playing.
- Capacity target: 1000 videos. Single user, no accounts, 100% local.

### v6.2 additions

- **Photo viewer crash fixed + instant loads** — the vault pager's gesture math
  ran on the UI thread and called imported plain functions, which
  react-native-worklets treats as a fatal "Remote Function" error in release
  builds: the app DIED on every swipe. The pan now runs on the JS thread
  (runOnJS, the same proven pattern as the feed gestures). Photos also decrypt
  to a small SCREEN-WIDTH display file (native downsample) instead of a
  multi-megabyte base64 string — opens are near-instant and the memory peak is
  one screen-sized bitmap. Neighbors prefetch sequentially (±1 first). The
  display cache is app-private and wiped on background, lock and boot.
- **Freeze-free app-lock PIN** — the 100k-round PBKDF2 used to block the JS
  thread for the whole verify (dead keypad, "the lock doesn't work"). It now
  runs on @noble's async-tick engine (yields every 10 ms) and the submit can
  never strand the screen in "verifying". All settings PIN flows (set / change
  / remove / verify-on-disable) live on the SAME custom keypad as the lock
  screen (new PinPadSheet) — no more system-keyboard prompt.
- **PiP on Android 8–11** — expo-video's auto-enter uses setAutoEnterEnabled
  (Android 12+ only). Below 12 the app now enters PiP itself when it
  backgrounds while the active video is playing.
- **Radical redesign** — a real structural pass, not colors: gradient hero +
  two-column dashboard tile grid in settings, tinted sub-page headers, new
  SettingRow (bigger tinted chips, live value badges), floating pill tab bar,
  glassy keypad + gradient lock chip, folder cards with tinted glow bands,
  layered surface ladder, 20dp radii, expo-linear-gradient brand ramp.

### v6.1 additions

- **Picture-in-Picture** — the playing video shrinks into a floating window when
  you leave the app (Android 8+; the app enters PiP itself below Android 12).
  toggle in التشغيل).
- **In-app rename** — «إعادة تسمية» in the video's «المزيد» sheet changes the
  DISPLAY name only (stored in the DB, survives rescans). Files on disk are
  never touched — gallery media stays exactly as the system sees it.
- **Watch stats** — «إحصائيات المشاهدة» (settings): rolling-week + all-time watch
  time, top folders and top videos, from an append-only watch_events table.
- **Deterministic photo pager** (private vault): one swipe = exactly the adjacent
  photo, never past the first/last, ±2 neighbors pre-decrypted for instant flips.
- **Smoother app-lock PIN**: auto-submit on the 4th digit, confirm button,
  per-key haptics, error shake + cooldown.
- **Premium rebrand**: gradient-R app icon (violet → app-pink → amber), per-section
  tinted settings (iOS-style), softer surfaces app-wide.

## Tech stack

- Expo SDK 58 (latest stable), React Native 0.88, TypeScript strict, expo-router,
  New Architecture.
- expo-video (NOT the deprecated expo-av), expo-media-library (legacy stable API,
  video-granular permission), expo-sqlite (WAL + FK, migrations by user_version),
  expo-sharing, expo-file-system, expo-video-thumbnails, expo-haptics, expo-keep-awake,
  zustand, @expo-google-fonts/cairo.
- Development build required (`npx expo run:android`) — **Expo Go is NOT supported**
  (media library access is limited there).

## Project setup

```bash
npm install
```

## Run (development build on a real device)

```bash
npm run android          # npx expo run:android — builds and installs a dev build
```

You need Android Studio / SDK + a connected device or emulator.

## Scripts

| Script | Command | What it does |
|---|---|---|
| typecheck | `npm run typecheck` | `tsc --noEmit` (strict, zero errors) |
| lint | `npm run lint` | `expo lint` (zero errors) |
| test | `npm test` | jest-expo unit tests (1000+ cases) |
| android | `npm run android` | development build |

## Release APK

The release APK is built with the EAS `preview` profile (`buildType: apk`):

```bash
# locally, logged into EAS
npx eas build --platform android --profile preview

# or just push to GitHub — the workflow .github/workflows/eas-build.yml
# queues an EAS build automatically (uses the EXPO_TOKEN repo secret)
```

The APK is a sideload-able internal build (`distribution: internal`).

## Architecture (one-direction: UI → state → services → data)

```
src/
  app/            expo-router routes (thin composition only)
    (tabs)/       الرئيسية (general feed) / المجلدات / الإعدادات
    folder/[id]   folder detail grid
    feed/[scope]  scoped feed (folder id or liked) + startVideoId
  domain/         PURE business rules (no React/Expo imports, unit-tested)
    seenRules / feedOrder / folderMapping / aspectFit / relink
  data/           SQLite: db, migrations, videos/folders/comments/settings repos
  services/       permissions / mediaSync / share / thumbnails (the error log is ui/errorLog)
  state/          zustand stores (write-through to DB)
    libraryStore / feedStore / uiStore / settingsStore
  features/       feed / folders / onboarding / ui components
  __tests__/      unit tests for domain + stores + migrations
```

DB is the source of truth; on launch all rows load into `libraryStore`; every
mutation is write-through (DB first, then store). The feed queue is a frozen
array of video ids; new sync arrivals are inserted at activeIndex+3.

## Privacy

Read-only video access (`READ_MEDIA_VIDEO`; the vault import also requests photo access. Blocked: write/audio/location).
Nothing ever leaves the device — no analytics, no telemetry, no network requests
at all.
