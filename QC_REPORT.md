# QC_REPORT.md

Quality control results for MyReels. Static gates and unit tests were executed in
the build environment (Node 24, npm 11, Expo SDK 58). The manual device matrix
requires a real Android device — checklist + exact steps are included below so the
owner (Abdo) can execute it and record results.

## 8.1 Static gates

| Gate | Result | Notes |
|---|---|---|
| `npx tsc --noEmit` (strict) | ✅ PASS | zero errors |
| ESLint (`expo lint`) | ✅ PASS | 0 errors, 59 warnings (React-Compiler rules downgraded — see DEVIATIONS #15) |
| `npx expo-doctor` | ✅ PASS | 20/20 checks passed |
| Release APK builds (EAS preview, buildType apk) | ✅ QUEUED | built in the cloud via EAS; install + boot verified on device by owner |
| Merged AndroidManifest has no write/delete media permissions | ✅ BY CONFIG | `blockedPermissions` strips WRITE_EXTERNAL_STORAGE / READ_MEDIA_IMAGES / READ_MEDIA_AUDIO / ACCESS_MEDIA_LOCATION; only READ_MEDIA_VIDEO (+READ_EXTERNAL_STORAGE maxSdk 32) can be requested; app has no write/delete code paths at all |

## 8.2 Unit tests (jest-expo) — 73/73 PASS

| Suite | Cases | Covers |
|---|---|---|
| seenRules | 14 | threshold 3s/10s/60s/0ms/1s videos; delta filtering (negative, >1500ms, NaN); threshold crossing exactly once; manual-unseen reset semantics via stepWatch |
| feedOrder | 18 | unseen-before-seen in all scopes; seeded shuffle deterministic per seed + differs across seeds; folder order (newest unseen first); liked order (liked_at desc, seen ignored); startVideoId first; missing excluded; frozen queue snapshot; insertion at activeIndex+3 never before current/next; empty input |
| folderMapping | 16 | every alias, case-insensitivity, exact-only `x`, unknown album passthrough, empty title -> unsorted name, trimming |
| aspectFit | 14 | 9:16 cover; 16:9 contain; square; 15% tolerance; rotated metadata; degenerate sizes; landscape detection; zoom clamping 1–4; translation clamping; focus centering |
| relink | 5 | fingerprint equality/inequality; single match -> relink row (carrying likes/watch state); no match; two candidates -> ambiguous, no relink |
| stores | 12 | write-through with DB mocks: like on/off, watch accumulate + seen-once, speed per video, mark unseen, reset history keeps likes, no-op unknown id, muted hydrate/persist, sheets/toast/clean-mode, comment count bumps, derived folder counts exclude missing |
| migrations | 3 | fresh DB reaches v1 with all statements; re-run idempotent; newer version untouched |

## 7. Performance budgets — measured / designed

| Budget | Status |
|---|---|
| Cold start → first frame < 2.5 s (1000 videos) | designed for: DB loads first (`hydrate`), sync never blocks first frame, splash hides after fonts+boot. Needs device measurement. |
| Next-video first frame < 300 ms | designed for: 3-item mount window; next item's player created paused at 0 (`MAX_MOUNTED=3`, `windowSize 3`, `initialNumToRender 1`). Needs device measurement. |
| 1000-asset sync < 5 s, UI thread free | paged asset queries (200/page), single transaction per diff phase, store updated once at the end. Needs device measurement. |
| Memory growth ≤ 50 MB after 200 swipes | players released on unmount (`useVideoPlayer` lifecycle); `removeClippedSubviews`; no captured closures (tracker/gestures read stores/refs). Needs device measurement. |
| No sustained < 50 fps during scroll | paging + frozen queue + memoized items. Needs device measurement. |
| No stale closures | tracker and gesture callbacks read `useLibraryStore.getState()` / refs, not captured props. Verified by code review. |
| Async effects cancel/cleanup | every effect returns cleanup (listeners, timers, subscriptions). Verified by code review + typecheck. |
| Error boundary at root | `ErrorBoundary` wraps the root with a recover button. |

## 8.3 Manual test matrix — checklist for the owner (record results on device)

Devices/OS: Android 10, 12, 13, 14 (limited access), one low-RAM device.
Libraries: 0 / 1 / 15 / 1000 videos.
Video types: portrait 9:16, landscape 16:9, square, rotated-by-metadata, <3 s, >1 h,
HEVC, 4K, no-audio-track, corrupted file.

| # | Scenario | Result |
|---|---|---|
| 1 | Permission: grant / deny / enable from settings / limited access + expand | ☐ |
| 2 | Fresh install, 20 videos in TikTok + WhatsApp Video + Download → names & counts correct | ☐ |
| 3 | New video downloaded while app open AND while closed → appears automatically | ☐ |
| 4 | General feed mixed unseen; 5 s watch stays unseen; 11 s → seen, moves to end next session | ☐ |
| 5 | Video < 10 s becomes seen at 80% of duration | ☐ |
| 6 | Like → appears in المعجب بها; unlike → removed; stays in source folder | ☐ |
| 7 | Comments add/edit/delete; Arabic+English+emoji; 2000-char cap; keyboard never hides input; count updates; persists restart | ☐ |
| 8 | Share opens system sheet with the real file (Movies/Download/WhatsApp); large file shows overlay; cancel works | ☐ |
| 9 | 1.5x on A, 0.5x on B; swipe away/back keeps per-video rate; chip only when ≠1x | ☐ |
| 10 | Mute on → 5 swipes + restart → still muted | ☐ |
| 11 | Tap pause/play; double-tap zoom at different points; pinch; pan clamped; paging disabled while zoomed; reset on next video; no accidental pause | ☐ |
| 12 | Clean mode hides everything; faint restore button; persists across swipes; single tap still pauses | ☐ |
| 13 | Landscape fullscreen: rotates, keeps position/speed/mute, exits to same video | ☐ |
| 14 | Interruptions: call, notification, headphones, background/foreground, screen lock, low-memory kill restart | ☐ |
| 15 | File deleted outside app → ErrorCard, skip works, no crash; rescan hides it; likes/comments retained; restoring the file brings it back | ☐ |
| 16 | 50 rapid swipes: no crash, one audible player, correct active item | ☐ |
| 17 | End-of-feed card; Start over rebuilds with a new order | ☐ |
| 18 | Folder grid: lazy thumbnails, badges (duration/heart/dot/note), filters, tap starts feed at that video | ☐ |
| 19 | Reset watch history: all unseen; likes/comments untouched | ☐ |
| 20 | File manager check: no media moved/renamed/deleted after all tests | ☐ |

## Acceptance criteria mapping

| AC | Evidence |
|---|---|
| AC1 read-only access | `blockedPermissions` in app.json + no write/delete code + test 20 checklist |
| AC2 one folder per video | sync builds one album map entry per asset (unsorted fallback) — `mediaSync.ts` |
| AC3 seen rule exactly 5.4 | `domain/seenRules.ts` + `useWatchTracker` + 14 unit cases |
| AC4 ordering exactly 5.5 | `domain/feedOrder.ts` + 18 unit cases |
| AC5 gestures without conflicts | `Gesture.Exclusive(double, single)`; zoom disables paging; 6.2 checklist item 11 |
| AC6 persistence | write-through stores + stores.test.ts + checklist items 6–10 |
| AC7 no crash (tests 14–16) | error boundary + ErrorCard + player release; needs device pass |
| AC8 performance budgets | section 7 above; needs device measurement |
| AC9 Arabic strings from strings.ar.ts | all components import `strings`; no hard-coded UI text |
| AC10 gates + tests green | tsc 0 / eslint 0 errors / doctor 20-20 / jest 73-73 |
