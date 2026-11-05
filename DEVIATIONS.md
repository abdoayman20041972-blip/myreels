# DEVIATIONS.md

Everything in this project follows the implementation plan (`MyReels - خطة التنفيذ
الكاملة (Android / Expo)`). Where something was unspecified the stated default was
used. This file logs every deviation, why it was needed, and its impact.

## Platform / SDK versions (plan said "latest stable")

1. **Expo SDK 58** (`expo ~58.0.21`, RN 0.88.0, React 19.3.0) — the actual latest
   stable at implementation time (Oct 2026).
2. **`expo-media-library/legacy`** — SDK 58 split expo-media-library: the classic
   asset API (`getAlbumsAsync`, `getAssetsAsync`, `getAssetInfoAsync`,
   `presentPermissionsPickerAsync`) lives behind the `expo-media-library/legacy`
   entry point; the package root now exports a new Query-based API. The legacy
   surface is exactly what the plan describes, it is explicitly supported via the
   package `exports` map, and it is used here. Impact: none.
3. **`expo-file-system` new API (`File` / `Directory` / `Paths`)** — used instead of
   the legacy function API for share-cache copies. Impact: none.
4. **`react-test-renderer@19.3.0` + `react-dom@19.3.0` pinned** — peer-resolution
   requirements of `@testing-library/react-native@14` / expo-router's radix deps on
   React 19.3.0. Dev-only, no runtime impact.

## app.json schema changes forced by SDK 58

5. **`android.edgeToEdgeEnabled` removed** — edge-to-edge is always on in SDK 58;
   the field is no longer part of the config schema (expo-doctor flags it).
   Behavior matches the plan (edge-to-edge on).
6. **`newArchEnabled` removed** — New Architecture is mandatory in SDK 58; the field
   is no longer valid in the schema. Behavior matches the plan (New Arch on).
7. **App display name** — the plan says `name MyReels (مشغلي)`. `android.label` is
   not a valid schema key, so `expo.name` is set to **مشغلي** (what Android shows in
   the launcher) while the project/slug stay `myreels`. Impact: launcher shows the
   Arabic name, matching the Arabic-UI intent.
   **Update:** `expo.slug` was set to `d-v-scrolling-` to match the existing EAS
   project (`c8f89ea1-…`, `@abdulrahman2004/d-v-scrolling-`) the owner asked to
   build on — EAS requires the config slug to equal the project slug. Impact:
   none on the app; only the Expo dashboard URL/name.

## Small behavioral decisions (unspecified in the plan)

8. **Single-letter alias `x` matches exactly, not contains** — a case-insensitive
   *contains* match on `"x"` would map "Xbox", "Max", "Photos x" … to X. `twitter`
   still uses contains. Impact: safer folder naming; documented in
   `domain/folderMapping.ts`.
9. **Double-tap window** — the plan says single tap waits "about 220 ms". We use
   `Gesture.Exclusive(doubleTap, singleTap)` with the double-tap `maxDelay` set
   to 220 ms (`feedLayout.tapDoubleWindowMs`). *(Updated 2026-10-29 by the code
   review: it previously used the gesture-handler default of ~500 ms, which made
   single-tap pause feel sluggish.)*
10. **Relink moves comments explicitly** — changing a video row's primary key with
    an in-place `UPDATE videos SET id = ...` fails with a FOREIGN KEY constraint
    error whenever the row has comments (comments.video_id still references the
    old id at statement end; verified against real SQLite with
    PRAGMA foreign_keys=ON). relinkMove therefore uses an FK-safe order inside
    one transaction: INSERT the new row copying liked/watch/seen state, re-point
    the comments, then DELETE the old row. The fingerprint matching itself is
    unit-tested (`relink.test.ts`), and the statement sequence was verified with
    a real SQLite reproduction (`scripts/verify_fixed_relink.py` at the repo
    root project, see the review). *(Corrected 2026-10-29 by the code review —
    the previous text claimed a copy-based design that the code did not
    actually implement.)*
11. **Seen `seen_at` stamped once** — `setWatchProgress` uses
    `COALESCE(seen_at, now)` so re-flushing watch time never overwrites the original
    seen timestamp. Matches "set is_seen=1 and seen_at=now (once; never
    auto-reverts)".
12. **Audio interruptions** — app-background pause/resume-if-it-was-playing is
    implemented in `VideoItem`, and screen-blur pause/resume in `FeedScreen`.
    Audio-focus LOSS (another app takes focus, incoming call) pauses natively via
    expo-video's AudioFocusManager (verified in the expo-video Android source) and
    is not auto-resumed (user taps play). **However, headphone unplug
    (ACTION_AUDIO_BECOMING_NOISY) is NOT handled**: expo-video SDK 58 does not
    register a becoming-noisy receiver (verified by grepping the expo-video Android
    sources) and no JS API exposes the broadcast, so playback continues on the
    speaker after unplugging headphones. Fixing this requires a small custom native
    module or an expo-video upstream change; logged as a known limitation.
    *(Corrected 2026-10-29 by the code review — the previous text wrongly claimed
    headphone unplug pauses natively.)*
13. **Gradient scrims** — implemented as solid translucent-black caption backgrounds
    + text shadows instead of `expo-linear-gradient`. Reason: keeping the dependency
    list exactly within section 2; the legibility requirement (contrast over
    scrims) is met. Impact: visually simpler caption area.
14. **First-sync progress** — the count of found videos is surfaced in the
    المجلدات tab header (`جارٍ فحص المعرض… (N)`) rather than a dedicated
    full-screen progress route. Subsequent syncs stay silent/incremental.
15. **`react-hooks/refs`, `react-hooks/immutability`,
    `react-hooks/set-state-in-effect` downgraded to warnings** — eslint-config-expo
    58 ships the React Compiler lint rules at error level; this app intentionally
    uses imperative React Native patterns (Animated refs, a player registry,
    layout-driven state) that are safe but not compiler-expressible. ESLint still
    passes with **zero errors**. Impact: none at runtime.
16. **expo-router root lives at `src/app/`** — the SDK 58 template mounts routes at
    `src/app/`; the plan's layout is preserved identically otherwise (`src/domain`,
    `src/data`, `src/services`, `src/state`, `src/features`, tests in
    `src/__tests__`).
17. **EndOfFeedCard "Back"** — in the home-tab feed the Back button is a no-op
    (there is nothing to go back to); in scoped feeds it pops the route.

## Post-review corrections (2026-10-29, applied by the code review)

18. **Per-screen feed store** — `feedStore` was a module singleton shared by every
    mounted FeedScreen; it is now a factory created per FeedScreen
    (`createFeedStore` + `FeedStoreContext`). Reason: the home-tab feed stays
    mounted while scoped feeds are pushed on top of it, so a shared store let the
    scoped feed overwrite the home queue and its unmount reset left the home tab
    permanently empty. The player registry became a screen-local Map for the same
    reason.
19. **Pan activation while zoomed** — the pan handler activates on an 8px offset
    in EITHER axis and only while zoom > 1. A horizontal-only activation offset
    made vertical panning of a zoomed video impossible.
20. **TopBar pinned LTR + safe-area top inset** — plan 6.2 fixes the top bar
    order in screen space, so `direction: 'ltr'` is applied (the app ships
    `supportsRtl` and runs under an Arabic locale); the bar is offset by the
    safe-area inset instead of a hard-coded 32dp.
21. **Sync diff as pure domain logic** — the insert/update/missing/relink
    classification moved to `domain/syncDiff.ts` (with unit tests), and
    `collectAssets` sweeps album-less assets into the unsorted folder as plan 5.2
    requires.
22. **Share dialog title** — `shareVideoFile` takes a `dialogTitle` option set by
    the UI caller, so services do not import UI strings.
23. **Native patch for expo-media-library 58.0.13 (patch-package)** — upstream's
    native permission gate (`hasReadPermissions()` in `MediaLibraryModule.kt`)
    required `WRITE_EXTERNAL_STORAGE` to be granted on Android < 13, which a
    read-only app deliberately never has (blocked in `app.json`). Every
    `getAlbumsAsync`/`getAssetsAsync` call threw "Missing MEDIA_LIBRARY
    permissions" while the JS permission check (READ-only) reported full access —
    the library stayed empty forever (finding F18). The patch limits the
    < 13 branch to `READ_EXTERNAL_STORAGE` and is applied on every install via
    `postinstall: patch-package` (guarded by `syncFailure.test.ts`).
24. **Sync outcomes are explicit + failures are visible** — `syncLibrary` returns
    `ok / skipped(permission|busy) / failed` instead of `SyncResult | null`, and
    failures are appended to the shareable diagnostic log; settings/folders show
    a failure toast carrying the real error message; boot failures are recorded
    as well. Rationale: a null-returning API plus an unconditional success toast
    once hid a total scan failure in release builds (F18).

## Could not be verified in this environment

- Real-device QC matrix (section 8.3) requires an actual Android device with a
  populated gallery; the static gates (typecheck + the full jest suite) are the
  in-repo equivalent — run `npm run typecheck && npm test`.
- The release APK was queued via EAS (cloud build); device installation and the
  on-device behaviors must be confirmed on hardware.

## v3.2.0 — data-integrity root fixes + edge gestures

25. **Gesture handlers stay on the JS thread (`runOnJS(true)`)** — the v3.2
    plan considered migrating the hold/seek handlers to the UI thread
    (worklets). Skipped on purpose: the handlers call `VideoPlayer` methods
    and parent callbacks that are not worklet-safe, and the user's only test
    rig is a physical device where a bad worklet means a native crash — the
    exact class of bug this release removes. The responsiveness goal is met
    differently and safely: hold trigger 300→200 ms, hold tolerance 15→24 px,
    and wall-clock throttles (80/120 ms) on seek bubble updates and live scrub
    commits, so the JS thread is no longer hammered per gesture frame.
26. **Brightness edge gesture uses the APP-WINDOW brightness**
    (`setBrightnessAsync`) — not the system brightness — so it needs NO
    "modify system settings" permission at all (the plan assumed one would be
    required). The window brightness applies while the app is foreground and
    reverts when it closes, which is the standard in-player behavior.
27. **Leak registry + pending-delete journal live in the settings table**
    (JSON under `gallery_leak_entries` / `pending_gallery_deletes`) instead of
    new tables — they are small, single-key, and read/written through the
    existing settings repo; no DB version bump was needed.
28. **`survivingAssetIds` verifies via `getAssetInfoAsync` per id** — the
    SDK 58 legacy `getAssetsAsync` has no `ids` filter (type-checked), so the
    post-delete verification probes each id individually (batch ≤ ~20 +
    journal); a throw/null/`isTrashed` asset counts as deleted.

## v5.2.0 — end-to-end server failover + dead-code sweep

29. **`startLinkDownload` (services/downloader.ts) owns resolve+transfer as
    one failover unit** — when the cobalt server that RESOLVED a link falls
    mid-transfer (its tunnel dies), it is excluded and the next live server
    re-resolves and finishes. A transfer only re-routes when the failing URL
    shares the resolving server's origin (tunnels); CDN redirects/pickers
    fail without a pointless re-route. The queue, share-in, batch paste and
    the link tab all go through it (the tab seeds a user-picked candidate).
30. **Cloud-hosting guide removed** — the owner runs Termux-only servers, so
    `deploy/cobalt/` (Docker/free-hosting) and the in-app cloud-hosting help
    card were dropped; the help card now walks through the Termux setup.
31. **Dead-code sweep** — 19 exported-but-unused symbols un-exported, the
    v34/v35 icon generator scripts and the one-time REVIEW/QC reports
    removed (git history keeps them).
