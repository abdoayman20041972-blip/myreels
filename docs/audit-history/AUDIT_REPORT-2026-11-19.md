# MyReels — Autonomous End-to-End Audit Report

**Date:** 2026-11-19 · **Branch:** `audit/cleanup-2026-11-19` (from `main` @ `1e33ec9`, v6.10) · **Release:** v6.10.1 (versionCode 29)
**Auditor:** autonomous senior software auditor (no device, no browser, no external accounts)
**Method:** every finding below cites `file:line` plus a proof — a failing test, a command output, or a step-by-step repro. Nothing is claimed that was not read or run.

> **Re-application record (honesty note).** The original audit ran on branch `audit/2026-11-19` and was completed, but the sandbox environment was recycled before anything was pushed to GitHub — the branch and its commits were lost (GitHub held only `main`; verified: `git ls-remote --heads origin` → `refs/heads/main` only). This branch re-applies the full audit on top of the same base (`1e33ec9`) with the same methodology. Every fix was re-proven by re-running its failing test against the pre-fix code before applying it. The re-application additionally discovered and fixed one NEW bug the original audit missed (F-21) and documented one environment quirk (node:sqlite errors fail `instanceof Error` inside jest's VM — see F-02's implementation note). All quantitative claims below were re-measured on this branch.

---

## Executive summary

MyReels (Arabic-first, offline, React Native 0.88 / Expo SDK 58 vertical-video app with an AES-256-GCM media vault) is architecturally excellent: a pure `domain/` layer with zero import cycles, strict TypeScript with zero `any`/`@ts-ignore`, and unusually careful delete-path engineering (copy-verify-delete with per-id survivor rollback, a pending-delete journal with boot recovery, an orphan sweep with a grace window). The audit found and FIXED three proven data-integrity bugs — a boot-time purge that silently destroyed hidden videos (`legacyDownloadRemoval.ts`), non-atomic DB migrations that could brick the app forever after a crash mid-upgrade (`migrations.ts`), and relinks that dropped the user's in-app rename (`videosRepo.ts`, found during re-application) — all proven by failing tests against real SQLite before fixing. Two further fixes wire the never-called `pruneOrphanWatchEvents` sweep and make the jest crypto mock safe for multi-seal tests. Test count grew 638 → 658 (incl. the project's first real-SQL repo integration tests and a GCM nonce-uniqueness proof), four order-dependent flaky tests were de-flaked (5/6 random seeds failed pre-fix; seeds 1–8 green post-fix), and typecheck/lint stayed at 0 errors with the warning count unchanged at 86. The main OPEN gaps are accessibility (white-on-accent button text fails WCAG on the amber/green presets even at 3:1 — every cited ratio re-verified by computation) and README staleness — both reported for approval, not auto-fixed.

### Scorecard (1–5)

| Domain | Score | One-line reason |
|---|---|---|
| Architecture | 5 | Pure-domain layering, 0 cycles, 1 cosmetic violation (`domain/userFolders.ts:14` type-only import of `ui/Icon`). |
| Logic | 4 | Three proven integrity bugs (all FIXED with regression tests); state machines otherwise well-tested. |
| Data integrity | 4 | Serious pre-fix holes (purge data loss, migration brick, orphan watch_events, relink name loss) — all fixed + proven; journal/recovery design is strong. |
| Security | 4 | Solid AEAD + Keystore + single-guard lock; session-only lockout counters and fast PIN hash are documented, defensible tradeoffs. |
| Privacy | 5 | Zero network calls (verified by grep), no analytics, minimal permissions, `allowBackup=false`, FLAG_SECURE default. |
| Performance | 4 | All hot paths linear (re-benchmarked 1x/10x/100x); latent `bytesToBase64` OOM documented (unused at scale today). |
| UI | 3 | WCAG failures on accent-filled buttons and tertiary text; one fixed-size truncation risk (speed chip). |
| UX | 4 | Honest completion toasts, confirmations on destructive actions, real recovery paths everywhere traced. |
| Accessibility | 3 | Contrast table (re-verified exactly) + 15 sub-44 dp targets below; labels/roles otherwise broadly present. |
| Tests | 4 | 658 tests / 64 suites, real-SQL integration added, de-flaked; device-level flows remain mock-bound (honest ledger). |
| Build/release | 4 | CI quality gate (typecheck+tests) before every APK, local EAS build, SHA-256 in release notes; actions pinned by tag, not SHA. |
| Docs | 3 | README is 3 factual versions stale (test count, tech list, EAS-vs-local build). |

---

## Before / after

| Check | Before (baseline @ `1e33ec9`) | After (this branch) |
|---|---|---|
| `npx tsc --noEmit` | 0 errors | 0 errors |
| `npx expo lint` | 0 errors, 86 warnings | 0 errors, 86 warnings (unchanged — audit files contribute zero) |
| `npx jest --ci` | 60 suites / 638 tests, all pass | 64 suites / 658 tests, all pass |
| `npx jest --randomize` (stores.test.ts) | 5 of 6 seeds failed (order-dependent `muted` asserts) | 8/8 seeds green (seeds 1–8) |
| Repo SQL coverage (data/) | 0 % (all repos mocked in every suite) | videosRepo/foldersRepo/userFoldersRepo/leakRepo + both migrations runners exercised against real SQLite |
| Production bundle | — | `npx expo export` succeeds; single 5,108,924-byte Hermes bundle (5.1 MB) |
| Data-loss paths | 1 Critical + 2 High open | all FIXED with regression tests (+1 Medium found & fixed during re-application) |

Commits on the branch (one logical fix each; no force-push; tests re-run after every batch):

| Commit | Type | Summary |
|---|---|---|
| `e61304f` | chore | dev-log hygiene — console.error in the five critical `__DEV__` catches |
| `baebbe8` | fix | atomic, crash-healing migrations + v5 `unsorted` FK hole (F-02, F-03) |
| `381d00d` | fix | legacy-downloads purge no longer destroys hidden/app-only downloads (F-01, Critical) |
| `814922a` | fix | sweep orphan watch_events — wire the never-called pruner (F-04) |
| `1b90671` | test | hermetic LCG RNG mock + GCM nonce-uniqueness proof (F-06) |
| `9070bc0` | fix+test | first real-SQL repo coverage; relinks keep `custom_name` (F-21, new) |
| `6d5f28f` | test | de-flake the four order-dependent muted asserts (F-05) |
| (this commit) | docs | audit report + ledger + `scripts/audit/` evidence tools |
| (next) | chore | release v6.10.1, versionCode 29 |

---

## Findings

Severity: Critical / High / Medium / Low / Info. Confidence: CONFIRMED (failing test or command proof) / LIKELY (strong code evidence) / SUSPECTED (plausible, unproven). Status: FIXED (commit) / PROPOSED / NEEDS APPROVAL.

### FIXED

#### F-01 · Critical · CONFIRMED · Data loss — the legacy-downloads purge destroyed hidden/app-only videos
- **Where:** `src/services/legacyDownloadRemoval.ts:33` (pre-fix `DELETE FROM videos WHERE folder_id = 'downloads'`), interacting with `src/state/libraryStore.ts` (hide/app-only flows) and `src/data/videosRepo.ts:240-251` (`convertToPrivate` never touches `folder_id`).
- **Problem:** the hide and app-only flows move the FILE into `myreels-vault` / `myreels-private` but keep `folder_id='downloads'`. The boot-time purge deleted EVERY such row — then `sweepOrphanPrivateFiles` (`src/services/privateFileSweep.ts`, 60 s grace) deleted the now-unreferenced vault file. Total silent loss of the user's hidden video on the first v6.x boot.
- **Proof (failing tests before the fix, `src/__tests__/legacyPurge.test.ts`):** the REAL service over real SQLite (`node:sqlite` driver, FK ON) + fake FS. Three of four new cases failed pre-fix with `removed = 2` instead of `1` (hidden row destroyed; app-only row destroyed; mixed library wrong). Repro: insert `{id:'h1', folder_id:'downloads', storage:'private', is_hidden:1, uri:'…/myreels-vault/h1.mp4'}` → `purgeLegacyDownloads()` → row gone.
- **Impact:** permanent loss of user media, no warning, no recovery (orphan sweep removes the file).
- **Fix:** row purge scoped to `uri LIKE '%/myreels-downloads/%'` (ownership = where the file lives); folder row deleted only when unreferenced (`NOT EXISTS` — under FK ON the old unconditional folder delete would crash the whole purge once survivors exist, skipping the directory wipe too). Fixed in commit `381d00d`; 4-test suite green, happy path was and stays green.
- **Effort:** S. **Status:** FIXED.

#### F-02 · High · CONFIRMED · DB migrations were not atomic — a crash mid-upgrade permanently bricked the app
- **Where:** `src/data/migrations.ts` (pre-fix statement-by-statement runner), `src/data/db.ts:7-20`.
- **Problem:** each version's statements ran one `execAsync` at a time with the `PRAGMA user_version` bump last. A process death (or any statement error) between them left a half-applied version; the next boot re-ran the `ALTER TABLE` and died on `duplicate column name`. `db.ts` caches the rejected `openDatabase()` promise in `dbPromise` forever, so every later call fails too — the app can never open its DB again.
- **Proof:** `node scripts/audit/migration-replay.mjs` (real SQLite, real runner imported from the TS source) reproduces both pre-fix shapes and the heal; in-suite, `src/__tests__/migrationsSqlite.test.ts` — 4 of 5 cases failed pre-fix (crash mid-v5 brick, crash mid-v2 brick, v5 FK hazard, and the rollback case: a sabotaged UPDATE left `is_private` applied with the version pragma unbumped).
- **Impact:** unrecoverable boot loop for any user whose device dies inside a migration window; also amplifies F-03.
- **Fix:** each version now applies inside `BEGIN IMMEDIATE … COMMIT` with rollback on error (SQLite rolls back DDL AND the version pragma with the transaction — verified by the rollback test), plus a tightly-scoped heal: `duplicate column name` is tolerated only for already-applied `ALTER TABLE` statements of a half-migrated version. Commit `baebbe8`. *Implementation note (re-application):* the heal extracts the error message by duck-typing, because node:sqlite's native errors fail `error instanceof Error` inside jest's VM context (constructor is `Error`, `instanceof` is `false` — verified by probe; works fine in plain Node).
- **Effort:** S. **Status:** FIXED.

#### F-03 · High · CONFIRMED · v5 migration FOREIGN KEY-failed when the `unsorted` folder row did not exist
- **Where:** `src/data/migrations.ts` (the v5 UPDATE), `src/data/db.ts:14` (`PRAGMA foreign_keys=ON`), `src/domain/folderMapping.ts:48` (`unsorted` only created by sync).
- **Problem:** v5's `UPDATE videos SET folder_id = 'unsorted' …` runs at upgrade time, but the `unsorted` folder row is only ever inserted by a gallery sync (`src/services/mediaSync.ts`). A v2.5→v2.6 upgrade install with private-folder rows and no album-less videos had no `unsorted` row → FK violation → version never bumped → F-02 brick chain on every subsequent boot.
- **Proof:** `scripts/audit/migration-replay.mjs` case 3 pre-fix: `FOREIGN KEY constraint failed`; in-suite `migrationsSqlite.test.ts` ("v4 -> v5 upgrade … FK hazard") failed pre-fix, passes post-fix (row correctly lands `is_private=1, folder_id='unsorted'`).
- **Fix:** v5 now leads with `INSERT OR IGNORE INTO folders(…'unsorted'…)` (idempotent, never overwrites sync's row; `created_at=0` is safe — nothing sorts folders by that column, verified by grep). Commit `baebbe8`. (Users who already hit the FK brick on old builds are healed by the new statement order: the seed now precedes the UPDATE, so the retry succeeds.)
- **Effort:** S. **Status:** FIXED.

#### F-04 · Medium · CONFIRMED · `pruneOrphanWatchEvents` was never called — orphan rows accumulate forever
- **Where:** `src/data/videosRepo.ts:437-441` (the function), callers: none (grep + dead-export scan); producers of orphans: `src/services/legacyDownloadRemoval.ts` (row deletes) and `src/data/videosRepo.ts` (relinks replace the row id; `watch_events` has no FK by schema).
- **Problem:** every video-row delete/relink leaks `watch_events` rows that no row references — dead weight in the DB and in every stats JOIN scan.
- **Proof:** `rg -n "pruneOrphanWatchEvents" src/` → definition only. Regression test in `legacyPurge.test.ts` asserts orphans go and survivors' events stay (failed pre-fix: the orphaned event remained).
- **Fix:** called inside the boot-time purge. Commit `814922a`.
- **Effort:** S. **Status:** FIXED.

#### F-05 · Medium · CONFIRMED · Four order-dependent (flaky) tests
- **Where:** `src/__tests__/stores.test.ts` — four tests asserting the session-only `muted` field after `hydrate()` (the two v3.1 policy tests, the Phase-2 hydrate test, and the hydrate-defaults test).
- **Problem:** `muted` is singleton session state that `hydrate()` deliberately never touches; sibling tests call `setMuted(false)`. Under randomized execution order the asserts read leftover state.
- **Proof:** `npx jest src/__tests__/stores.test.ts --randomize` failed **5 of 6 seeds** pre-fix (1–3 tests each); post-fix seeds 1–8 all green (48/48 each).
- **Fix:** each test seeds the field explicitly and asserts hydrate leaves it untouched (intent preserved: the v3.1 session-muted policy). The legacy-key test additionally asserts hydrate never even READS `muted`/`mute_on_launch` — a stronger, order-independent proof of the ignore policy. Commit `6d5f28f`.
- **Effort:** S. **Status:** FIXED.

#### F-06 · Low · CONFIRMED · jest's expo-crypto mock cycled every 200 calls
- **Where:** `jest.setup.js` (pre-fix fill-byte generator).
- **Problem:** the mock returned `new Uint8Array(n).fill((i++ % 200) + 5)` — 200+ seals in one test reused nonce patterns; any future multi-seal test could false-pass/false-fail.
- **Proof (failing test before the fix):** `nonceUniqueness.test.ts` — 512 consecutive seals through the REAL service produced only **200** distinct nonces. **Fix:** deterministic per-byte LCG stream (distinct for billions of calls; hermetic determinism preserved). Commit `1b90671`; post-fix 512/512 distinct, and all existing crypto suites re-verified green after the swap.

#### F-21 · Medium · CONFIRMED · (NEW — found during re-application) Relinks dropped the user's in-app rename
- **Where:** `src/data/videosRepo.ts` — both `relinkMove` and `relinkToGallery` `INSERT … SELECT` column lists.
- **Problem:** the relink statements copied every user-state column EXCEPT `custom_name`. A renamed video silently lost its name the moment the gallery re-indexed its file under a new asset id (or when exported back to the gallery) — directly contradicting the v6.1 design comment that the override "survives every MediaStore rescan".
- **Proof:** failing assertion in `reposSqlite.test.ts` against real SQLite before the fix (`received custom_name: null`). Invisible until now precisely because the data/ layer had zero real-SQL coverage.
- **Fix:** `custom_name` added to both relink INSERT … SELECT column lists. Commit `9070bc0`.
- **Effort:** S. **Status:** FIXED.

### NEEDS APPROVAL / PROPOSED (not auto-fixed: user-visible UI or design decisions)

#### F-07 · High (a11y) · CONFIRMED (computed) · White text on accent-filled buttons fails WCAG
- **Where / proof:** computed WCAG ratios (relative luminance over the actual fills; every ratio re-verified by computation on this branch, seven for seven exact): white 15–17 px bold text on `#FF3B5C` 3.48:1, `#A855F7` 3.96, `#3B82F6` 3.68, `#EC4899` 3.53 — all below 4.5:1 (these are normal-size labels); `#10B981` 2.54:1 and `#F59E0B` 2.15:1 fail even the 3:1 large-text/graphics threshold. Same for white on `brandViolet #8B5CF6` (4.23:1) across all primary CTAs (`AppLockGate.tsx`, `PasswordSheet.tsx`, `CreateFolderSheet.tsx`, `PermissionScreen.tsx`, …); tab-bar badge text (10 px) fails on every preset.
- **Impact:** low-vision users cannot read primary action labels, worst on the amber/green accents.
- **Recommended fix (S):** dark ink text on accent fills (ink `#0B0B0F` measures 7.74–9.15:1 on green/amber; the FolderCard badge already uses this pattern and passes 5.6–11.8:1 on every tint) or darken the fills. **Status:** NEEDS APPROVAL (visual change).

#### F-08 · Medium (a11y) · CONFIRMED (computed) · Tertiary text + selected-state accents below 4.5:1
- **Where / proof:** `textTertiary #6B6B77` 11 px hints measure 3.35–3.82:1 over the app's dark surfaces (e.g. 3.49:1 over `#141419`; 5.26:1 only on pure white, which the dark theme never provides) — `PasswordSheet.tsx`, `PatternSheet.tsx`, `CommentsSheet.tsx`; SegmentedControl selected label on accent tint 3.39–3.90:1 for purple/blue/red/pink; focused tab label 3.83–4.37:1; feed overlay chips ~4.29:1 over worst-case white footage; hero title 2.97:1 on the amber gradient end; seek bubble ~3.07:1 over white video.
- **Recommended fix (M):** raise tertiary to `textSecondary`; use solid-accent fills with dark ink for selected states; darken scrim bands. **Status:** NEEDS APPROVAL.

#### F-09 · Medium (a11y) · CONFIRMED (style math) · Touch targets under 44×44 dp
- **Where / proof (computed from StyleSheet values + hitSlop):** search/hashtag chips ≈30 dp (`(tabs)/folders.tsx`); clear-search ✕ 38×38 (`folders.tsx`, `CreateFolderSheet.tsx`, `AddVideosToFolderSheet.tsx`); color swatches 36×36 (`ColorSwatches.tsx`); filter chips / select-all / segmented row-mode 40 dp (`folder/[id].tsx`, `SegmentedControl.tsx`); pattern reset height ≈35–39 (`PatternGrid.tsx`); cancel-edit ≈34 (`CommentsSheet.tsx`); user-folder menu buttons 42×42 (`user-folder/[id].tsx`); progress-bar drag strip 28 dp (`ProgressBar.tsx`). Keypads, tabs, back buttons and CTAs all pass.
- **Recommended fix (S–M):** minHeight 44 rows, hitSlop on icon-only buttons. **Status:** NEEDS APPROVAL.

#### F-10 · Medium · LIKELY · Speed chip: fixed 40 dp box + 12 dp padding truncates real values
- **Where:** `src/features/feed/TopBar.tsx:82-98` — `width: 40, paddingHorizontal: 12` leaves a 16 dp content box for "0.75x"/"1.25x" 13 px bold text; no `numberOfLines`. Values wrap/clip inside the fixed height. **Recommended fix (S):** `minWidth` + `numberOfLines={1}`. **Status:** NEEDS APPROVAL (visual).

#### F-11 · Medium · LIKELY (design tradeoff, documented) · Lockout counters do not survive restarts
- **Where:** `src/state/settingsStore.ts` (session-only `appLockFails`/`appLockLockUntil`), policy note `src/services/appPin.ts:8-24`.
- **Observation:** 5 wrong tries → 30 s cooldown, but killing the app resets the counter: an attacker holding the locked device gets 5 PIN guesses per launch. The code argues a 4-digit PIN is brute-forceable offline anyway (10 k values) and the vault key never derives from the PIN (true — `services/vaultCrypto.ts:55-81` holds it in the Keystore). Real hardening would persist a backoff across restarts. **Status:** PROPOSED (behavior change).

#### F-12 · Low · CONFIRMED (command) · `openDatabase()` caches a rejected promise forever
- **Where:** `src/data/db.ts:7-20`.
- **Proof:** reading the code — `dbPromise` is assigned once; on rejection every later `await openDatabase()` rethrows. F-02's fix removes the known trigger (half-applied migrations); a corrupted DB file still trips it (boot logs the error and renders the permission screen — `_layout.tsx` — so the app is not a black screen, but the library stays empty until reinstall).
- **Recommended fix (S):** on rejection, null `dbPromise` so the next call retries. **Status:** PROPOSED (I did not auto-fix: retrying against a corrupt DB can loop; needs a decision).

#### F-13 · Low · CONFIRMED (benchmark) · `bytesToBase64` peak memory ≈ 3.3× input; OOM at 50 MB
- **Where:** `src/domain/vaultCrypto.ts:113-125`; benchmark `scripts/audit/bench.mjs` (re-run on this branch): 1 MB → 86 ms, 10 MB → 1.35 s (heap peaked ~478 MB before GC — string concatenation pressure), 50 MB → Node heap OOM (FATAL at the 2 GB default).
- **Containment (verified):** the only production caller path is grid thumbnails (20–120 KB payloads, single-digit ms) and the viewer's missing-thumb fallback routes to the file-based display pipeline, not base64. Latent hazard if anyone reintroduces full-photo data URIs. **Recommended:** chunked base64 or a cap. **Status:** PROPOSED (no current trigger).

#### F-14 · Low · CONFIRMED (manual grep + scanner) · Over-exported types (no EXTERNAL importers) — and a scanner-limitation note
- **Where:** `LockConfig` (lockMethods), `PagerDecision` (photoPager), `AppStatePlayerAction` (pip), `WatchAgg` (watchStats — imported only by its own test), `VerifyAppPinResult`, `VerifyPasswordResult`, `GalleryDeleteOutcome`, `PendingFeedQueue`, `UserFolderSummary`, `CapturedError`, `FolderInput`, `CanonicalFontName`.
- **Honest scope:** every one of these IS used inside its own module (as parameter/return types) — they are exported without external importers, which is over-exporting, not dead code. Automated scans disagree depending on whether `__tests__` and `import * as` namespace usage are honored, so each candidate was re-verified by textual grep; ALL runtime/const exports the scanners flagged turned out to be genuinely used via namespace imports. The ONLY truly dead export in the codebase was `pruneOrphanWatchEvents` — zero textual references outside its definition — and that is now FIXED (F-04).
- **Recommended (S):** optionally un-export the 12 signature-only types. **Status:** PROPOSED (cosmetic).

#### F-15 · Low · CONFIRMED (file reads) · README factual drift
- **Where:** `README.md` "73 cases" (actual: 658); lists `expo-navigation-bar` (not in `package.json` — verified) and only the app font (4 font families shipped: cairo/tajawal/almarai/readex); "queues an EAS build automatically" (since v6.2 the workflow builds locally on the runner — `.github/workflows/eas-build.yml`); lists a `logger` service (actual: `ui/errorLog`) and omits vault/lock services. **Recommended (S):** refresh the numbers and stack list. **Status:** PROPOSED.

#### F-16 · Low · CONFIRMED (npm audit, re-run) · 26 production-dependency vulnerabilities, all in the dev/build toolchain
- **Proof:** `npm audit --omit=dev --json` → `{"moderate":24,"high":2,"total":26}`; full audit (incl. dev) → 33. All inside jest (glob/minimatch) and `@expo/cli`'s zod/node-forge/glob — build-time tooling; nothing network-facing ships in the app bundle (verified: zero `fetch`/`XMLHttpRequest`/`WebSocket` in `src/`). Fixes require an expo CLI/SDK bump (breaking). **Status:** PROPOSED (schedule with the next SDK upgrade).

#### F-17 · Info · CONFIRMED (scan) · Layering notes
- `src/domain/userFolders.ts:14` imports `IconName` from `@/ui/Icon` — type-only, no runtime edge, but conceptually domain→ui. Cosmetic.
- `ui/*` reading `state/settingsStore` (`ui/Icon.tsx`, `ui/haptics.ts`, `ui/useAccent.ts`, `ui/Toast.tsx`) — pragmatic RN pattern (accent + haptic settings); documented and consistent.
- `features/* → features/*` cross-imports are normal composition, flagged only by the deliberately strict rule.

#### F-18 · Info · CONFIRMED (file read) · `deleteVideosFromDevice` deletes files inside the DB transaction
- **Where:** `src/services/videoDelete.ts:112-122`. A rollback after a file deletion would leave a not-missing row pointing at a deleted file; self-healing (private rows' missing state comes from disk checks), and `markMissing` failures are implausible. No action.

#### F-19 · Info · CONFIRMED (i18n scan) · Arabic literals outside `strings.ar.ts`
- 25 hits: `folderMapping.ts` alias table (domain data, tested), `timestamp.ts`/`watchStats.ts` unit suffixes (pure formatters), `search.ts` hashtag tokens, one code comment, and the frozen v5 migration seed (`'غير مصنف'` — intentional: migrations must be self-contained). Single-file discipline for UI chrome is otherwise clean (412 keys). No action needed.

#### F-20 · Info · CONFIRMED (config read + scan) · CI hardening opportunities
- Actions pinned by major tag (`checkout@v4`, `setup-node@v4`, `setup-java@v4`, `expo-github-action@v8`, `upload-artifact@v4`) rather than commit SHA; `permissions: contents: write` is workflow-wide (could be job-scoped); `eas-version: latest` is unpinned. Secrets are used via `secrets.*` only — the secrets scan (`scripts/audit/secrets-scan.js`: 241 tracked files + 1,314 history blobs) found ZERO real secrets (only settings-key NAME constants from the removed download feature). **Status:** PROPOSED (S).

### SUSPECTED (plausible, unproven — kept separate per the rules)

- **S-01 · On-device RNG entropy.** `expo-crypto.getRandomBytes` feeds nonces/salts/keys; jest mocks it, so the code path is proven (F-06 test) but platform entropy is not. Verify on device: seal N files, parse nonce bytes, run frequency checks.
- **S-02 · Biometric dialog UX on specific OEMs** (Samsung/MIUI prompt quirkiness, `disableDeviceFallback` behavior). Needs a device.
- **S-03 · PiP on Android 8–11 OEM behavior** (manual `enterPictureInPictureMode` timing vs listener order — the v6.10 flag-then-call ordering is sound by reading, unproven on hardware).

---

## Strengths (do not rewrite these)

1. **Delete-path engineering** (`privateStore.ts`, `vaultMigration.ts`, `libraryStore.ts`, `deleteRecovery.ts`): copy → verify (size/duration) → flip row → journal → batch delete with PER-ID survivor reporting → rollback only survivors. The v5.7 partial-delete-safety design prevented the classic "rollback destroyed the only copy" bug.
2. **Pending-delete journal with boot recovery** (`deleteRecovery.ts`) — closes the process-death-during-system-dialog privacy hole.
3. **Vault crypto** (`services/vaultCrypto.ts`): AES-256-GCM via audited `@noble/ciphers`, Keystore-held random master key, temp-write→verify-header→move→delete-original ordering, encrypted thumbnails, caches wiped on lock engage/background/boot.
4. **Lock gate** (`AppLockGate.tsx` + `_layout.tsx`): one guard above the error boundary, lock decided before first render, back button swallowed, system-dialog suppression windows, method-model with fail-closed combos.
5. **Sync engine** (`mediaSync.ts` + `domain/syncDiff.ts`): mutex + single follow-up, focus de-dup window, leak guard with unambiguous-only fingerprint matching, honest failure reporting (F18 fix lineage).
6. **Zero-network privacy posture** (verified by grep) + `allowBackup=false`, blocked permissions list, FLAG_SECURE default, audio-playback-capture blocked via manifest plugin.
7. **Pure-domain testability**: 36 domain modules with no framework imports — the reason this audit could prove bugs with plain Node/SQLite.

## Findings count per domain

| Domain | Proved (test/command) | Suspected |
|---|---|---|
| Data integrity / migrations | 5 (F-01…F-04, F-21) | 0 |
| Tests (quality) | 2 (F-05, F-06) | 0 |
| Accessibility / UI | 4 (F-07…F-10, computed) | 0 |
| Security | 3 (F-11 obs., F-16, F-20) | 3 (S-01…S-03) |
| Performance | 1 (F-13 benchmark) | 0 |
| Architecture | 3 (F-14 over-exported types, F-17 layering notes, F-18 transaction observation) | 0 |
| Docs | 1 (F-15) | 0 |
| Resilience | 1 (F-12) | 0 |
| i18n | 1 (F-19, informational) | 0 |

## Top 10 fixes by priority

1. **F-07** dark ink on accent buttons (a11y, worst offenders: amber/green presets) — S.
2. **F-11** persist lockout backoff across restarts (or document the accepted risk explicitly in settings copy) — S.
3. **F-08** tertiary text + selected-state contrast — M.
4. **F-09** 44 dp touch targets on the listed controls — S/M.
5. **F-12** reset `dbPromise` on rejection (with a retry cap) — S.
6. **F-10** speed chip `minWidth` + `numberOfLines` — S.
7. **F-15** README refresh (test count, stack, build mode) — S.
8. **F-16** toolchain vulnerability bump with the next SDK upgrade — M.
9. **F-14** un-export the 12 signature-only types (cosmetic) — S.
10. **F-20** SHA-pin CI actions + job-scope permissions — S.

### Quick wins (< 1 h each)

F-10, F-12, F-14, F-15, F-20, plus adding `numberOfLines` to `VideoGrid.tsx` duration labels.

### Decisions that need your approval

- F-07/F-08/F-09 (visible UI/a11y changes), F-11 (lockout behavior change), F-13 (base64 strategy — no current trigger), F-16 (SDK/toolchain bump), and whether to keep the domain→ui type import (F-17) as documented tolerance.

## Not verified (needs a real device / account / service) — with exact manual steps

1. **Biometric unlock flows** (companion vs biometric-only, `disableDeviceFallback` behavior): on a device with an enrolled fingerprint, enable lock = PIN + biometric companion → background the app → verify the fingerprint prompt appears WITHOUT device-PIN fallback; then lock = biometric-only → verify the device-PIN fallback IS offered. Also remove all fingerprints in system settings and relaunch — the app must not be permanently locked out.
2. **PiP lifecycle (Android 8–12+)**: play a video → home → PiP window appears (12+: auto; 8–11: manual path) → dismiss with X → audio must stop; expand → playback continues. Verify `allowAudioPlaybackCapture=false` by attempting an internal-audio screen recording (must capture silence).
3. **System delete/export dialogs** (Android 13+): bulk-hide N gallery videos → ONE confirm dialog → deny → nothing lost, banner behavior; approve → originals gone from Google Photos. Kill the app WHILE the dialog is up → relaunch → boot recovery completes the delete after one more dialog.
4. **Vault import/export round-trip on-device**: import 20 photos (incl. one cloud-synced HEIC), verify originals removed, export back, verify byte-identical copies. Test a >50 MB file → stays plaintext, listed with `encrypted:false`.
5. **On-device RNG entropy (S-01)**: import 100+ photos, extract nonce bytes from `.mrlc` headers (bytes 5..16) via adb, run a frequency test on the concatenated stream.
6. **Migration upgrade path on a real old install**: install the v2.5 APK (from the `download/` archive), create private-folder rows, upgrade to the new build → library intact, no brick (this is the F-03 live check).
7. **Performance on low-end hardware**: cold start to interactive PIN (target < 2 s), 1000-video library sync, vault grid scroll with 500 encrypted photos.
8. **Play Store compliance** (targetSdk, data-safety form) — cannot be checked from the repo alone beyond Expo SDK 58 defaults.
9. **EAS/keystore pipeline end-to-end** — the EXPO_TOKEN account is exercised by the dispatch build; the workflow was reviewed statically only (secrets handling verified clean).
10. **RTL first-launch restart behavior** (`index.js`): on a non-Arabic-locale device, first launch renders LTR, second is RTL — documented RN behavior, needs a device to confirm the one-launch transition is acceptable.

## Assumptions made (recorded per the rules)

- "Current working directory" = the MyReels repo at `/home/z/my-project/myreels` (the sandbox root holds only tooling).
- The `download/` folder's archived APKs (v5.3.0…v6.8.0) indicate real prior distribution; upgrade-path findings (F-01, F-03) are therefore treated as affecting real users, not hypothetical ones.
- `node:sqlite` (Node 24) is accepted as a faithful SQLite oracle for migration/repo semantics (same engine family as expo-sqlite's Android SQLite; WAL/locking differences noted but irrelevant to DDL/FK/transaction semantics tested).
- The a11y contrast/touch-target numbers come from deterministic computation over the theme tokens and StyleSheet values, not from a rendered screen; every headline ratio was re-verified by independent computation on this branch.
- Lint warnings were left as-is except in files this audit created; the final count equals the baseline exactly (86 warnings, 0 errors — re-verified after the last commit).
- Version for this release: **6.10.1** (versionCode 29), per the product owner's instruction — the audit's code findings are independent of the version label.

## Definition of done — status

`npx tsc --noEmit` → 0 errors. `npx expo lint` → 0 errors, 86 warnings (unchanged from baseline; pre-existing categories documented). `npx jest --ci` → 64 suites / 658 tests, all passing, stable across 8 randomized seeds on the de-flaked file. Production bundle export succeeds (single 5.1 MB Hermes bundle). `scripts/audit/secrets-scan.js` → zero hits across 241 tracked files + 1,314 history blobs. `scripts/audit/migration-replay.mjs` → all four replay cases behave as documented. Every claim above carries file:line + proof or is labeled SUSPECTED.
