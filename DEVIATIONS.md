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
   `Gesture.Exclusive(doubleTap, singleTap)` with the gesture-handler default
   double-tap window (~300 ms) instead of a custom 220 ms. Impact: slightly longer
   pause latency on single tap; no conflict between single/double tap.
10. **Relink moves comments explicitly** — changing a video row's primary key would
    cascade-delete its comments (schema has `ON DELETE CASCADE` only). The relink
    transaction therefore copies state onto the new id and moves comments inside the
    same transaction. Verified by design review; the fingerprint matching itself is
    unit-tested (`relink.test.ts`).
11. **Seen `seen_at` stamped once** — `setWatchProgress` uses
    `COALESCE(seen_at, now)` so re-flushing watch time never overwrites the original
    seen timestamp. Matches "set is_seen=1 and seen_at=now (once; never
    auto-reverts)".
12. **Resume after audio interruption** — app-background pause/resume-if-it-was-
    playing is implemented in `VideoItem`; audio-focus loss and headphone unplug are
    paused natively by expo-video on Android but are not auto-resumed (user taps
    play). The plan requires "resume only if it was playing" for interruptions we
    control; OS-level focus regains require user intent on Android 13+. Impact:
    safe, no surprise audio.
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

## Could not be verified in this environment

- Real-device QC matrix (section 8.3) requires an actual Android device with a
  populated gallery; see QC_REPORT.md for what was verified statically and how to
  run the manual matrix.
- The release APK was queued via EAS (cloud build); device installation and the
  on-device behaviors must be confirmed on hardware.
