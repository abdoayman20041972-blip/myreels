# My Reels

A personal, offline, read-only Android app that plays your phone gallery videos in a
TikTok-style vertical feed. Arabic UI, dark theme, portrait only.

**Hard rules baked into the design:** the app never moves, renames or deletes
gallery media (hiding copies the file into the app sandbox first). No analytics.
All data stays on the device. The only network use is what the user explicitly
triggers: downloading by link, or browsing/searching GitHub.

## Features

- **Vertical video feed** from the device gallery (MediaStore videos), synced automatically
  (app start / foreground / gallery change listener / manual rescan).
- **Folders built automatically** from gallery albums (TikTok, WhatsApp Video, Download,
  Camera… mapped to Arabic display names). One video belongs to exactly one folder.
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
- **Per-video playback speed** (0.5–2x, persisted per video), **global mute** (persisted).
- **Gestures**: single tap = play/pause, double tap = zoom toggle (2.5x at tap point),
  pinch 1x–4x, pan while zoomed with edge clamping, vertical swipe = next/previous.
- **Clean screen mode**, **fullscreen for landscape videos**, loop playback,
  keep-awake while playing, immersive navigation bar in the feed.
- **Download center (v5.0)** — settings → تنزيل برابط, three tabs:
  - **رابط**: paste any direct video / page / m3u8 link; large range-capable files
    download through a **parallel multi-connection engine** (up to 6 Range
    requests, live speed readout, automatic single-connection fallback).
  - **GitHub**: search repositories, browse their video files (git tree + release
    assets) and download them straight into the app (public unauthenticated API,
    rate limits phrased in Arabic).
  - **الخوادم**: an ordered list of self-hosted **cobalt** servers (up to 5) with
    automatic failover — the on-phone Termux instance (`127.0.0.1:9000`) plus
    any backups can coexist. Social links (TikTok/Instagram/X/YouTube…) are
    resolved by the servers; everything else is parsed locally first. If the
    resolving server falls mid-transfer, the next live server re-resolves and
    finishes the download (v5.2).
    The persistent-Termux setup guide lives in [`deploy/termux/`](deploy/termux/).
  - Finished downloads land in the **app-private sandbox** (folder «التنزيلات»)
    and never touch the phone gallery.
- Capacity target: 1000 videos. Single user, no accounts, 100% local.

## Tech stack

- Expo SDK 58 (latest stable), React Native 0.88, TypeScript strict, expo-router,
  New Architecture.
- expo-video (NOT the deprecated expo-av), expo-media-library (legacy stable API,
  video-granular permission), expo-sqlite (WAL + FK, migrations by user_version),
  expo-sharing, expo-file-system, expo-video-thumbnails, expo-haptics, expo-keep-awake,
  expo-navigation-bar, zustand, @expo-google-fonts/cairo.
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
| test | `npm test` | jest-expo unit tests (73 cases) |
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
  services/       permissions / mediaSync / share / thumbnails / logger
  state/          zustand stores (write-through to DB)
    libraryStore / feedStore / uiStore / settingsStore
  features/       feed / folders / onboarding / ui components
  __tests__/      unit tests for domain + stores + migrations
```

DB is the source of truth; on launch all rows load into `libraryStore`; every
mutation is write-through (DB first, then store). The feed queue is a frozen
array of video ids; new sync arrivals are inserted at activeIndex+3.

## Privacy

Read-only video access (`READ_MEDIA_VIDEO`, blocked: write/images/audio/location).
Nothing ever leaves the device on its own — no analytics, no telemetry. The only
outbound requests are the ones the user starts themselves: link resolution and
downloads (including the user's own cobalt servers), and GitHub search/browse.
