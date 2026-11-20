# MyReels — Complete Audit Report (Part 1 + Part 2)

**Date:** 2026-11-21 · **Branch:** `audit/2026-11-21` (from `cleanup/2026-11-21` @ `2113bd5`) · **Release:** v6.10.1 (versionCode 29)
**Auditor:** autonomous senior software auditor (no device, no visual browser, no external accounts)
**Method:** every finding cites `file:line` plus a proof — a failing test, a command output, or a step-by-step repro. Nothing is claimed that was not read or run. Part 1 covered Phases 0–5 (type safety, architecture, data integrity, threat model); Part 2 covered Phases 6–13 (privacy, performance, UI/UX, a11y/i18n, tests, build/release, docs). This file merges both into the final deliverable.
**Supersedes:** `docs/audit-history/AUDIT_REPORT-2026-11-19.md` (its fixes were re-verified in Part 1 where touched).

---

## Executive summary

MyReels (Arabic-first, offline, React Native 0.88 / Expo SDK 58 vertical-video app with an AES-256-GCM media vault) is in excellent engineering shape, and Part 2's deeper pass over the UI/feature layer, privacy posture and release readiness did not change that verdict. Zero Critical and zero High findings across both parts; the one Medium addition from Part 2 is a **quadratic relink pass in the sync planner** (A-19) that only bites beyond the app's stated 1,000-video capacity (5k library ≈ 2.3 s freeze, 10k ≈ 9.8 s — ANR territory), proven by a new benchmark tool at 1×/10×/100× volume. Privacy is exemplary by construction: grep-proof zero network/telemetry code, granular media permissions with audio/location blocked, `allowBackup=false`, all licenses permissive. UI/UX show the same discipline (outcome-split honest toasts, identity-guarded player registry, RTL migration down to logical properties and mirrored chevrons); the recurring debt is WCAG contrast — white-on-accent fails on every preset (A-12) and the tertiary caption color fails AA on every surface (A-20). The audit itself added **64 new tests** (failure injection on the vault seal path, a Unicode/bidi battery, property-based tests, vault render states, and first-ever real-SQLite coverage for `commentsRepo`), fixed the broken benchmark tooling, and lifted the suite from 92/873 to **97 suites / 937 tests, all green**, with typecheck 0 errors and lint 0 errors / 92 warnings (from 91 — one new documented test-file idiom).

### Scorecard (1–5, whole audit)

| Domain | Score | One-line reason |
|---|---|---|
| Architecture | 5 | 1 type-only layer edge, 0 runtime cycles, 0 unused exports (arch tool, Part 1). |
| Logic | 5 | Property tests + failure injection all green; only a pre-completion toast gap (A-21). |
| Data integrity | 5 | v1..v6→v7 replay preserves data; survivor-aware deletes; `.tmp` leak is storage-only (A-22). |
| Security | 4 | AEAD + Keystore + single-guard lock re-verified; dev-toolchain advisories (A-04) + documented tradeoffs. |
| Privacy | 5 | Zero network/telemetry code (rg-proof), granular perms, backups off, permissive licenses. |
| Performance | 4 | Linear at the 1k-video target on every path benched; quadratic relink beyond it (A-19); caches budgeted; lists virtualized. |
| UI | 4 | Token discipline + exemplary RTL; systematic contrast failures (A-12, A-20). |
| UX | 5 | Honest outcome-split feedback, destructive confirmations with filenames, empty/limited/denied states everywhere. |
| Accessibility | 3 | Labels/roles/states broad and touch targets ≥48dp, but contrast fails on primary CTAs and hint text, action labels cap font scaling, and reduced-motion is unhandled. |
| Tests | 5 | 937 tests incl. real-SQLite integration, randomized properties, failure injection; order-dependence exists only under `--randomize` (A-25). |
| Build/release | 4 | eas.json sane, `expo config` valid, doctor 19/20; dependency drift (A-24) and lint missing from the CI gate (A-23). |
| Docs | 3 | In-code documentation is exceptional; README has 7 factual drifts (A-03). |

---

## Before / after (baseline @ `2113bd5` → end of Part 2)

| Check | Baseline (pre-audit) | After Part 1 | After Part 2 (final) |
|---|---|---|---|
| `npx tsc --noEmit` | 0 errors | 0 errors | **0 errors** |
| `npx expo lint` | 0 errors, 93 warnings | 0 errors, 91 warnings | 0 errors, **92 warnings** (+1 documented `require()` test idiom in a part-2 mock) |
| `npx jest --ci --silent` | 90 suites / 849 tests | 92 / 873 | **97 suites / 937 tests, all pass** |
| Coverage (lines / branches) | not measured | not measured | **67.7% / 60.6%** (first coverage measurement of this codebase) |
| `node scripts/audit/bench.mjs` | **crashed** (`ERR_MODULE_NOT_FOUND: './relink'`) | — (not re-run) | **fixed** (ts-resolve loader) and re-run: leakScan linear (2.9 ms @ 5k) |
| `node scripts/audit/part2-bench.mjs` | — | — | planSync steady 155.9 ms @ 100k; mass-relink 108.9/2294.2/9832.8 ms @ 1k/5k/10k (A-19) |
| `npx expo-doctor` | not run | not run | **19/20 checks** (A-24: 23 packages outdated) |
| `npm ls --all` | not run | healthy | healthy (0 unmet/invalid/missing) |
| `npm audit` | 26 (24 mod, 2 high) | 26 | **33 (31 mod, 2 high)** — still 100% dev/build toolchain (A-04) |
| Bundle size | — | — | **Not verified** (needs a build; see below) |

---

## Findings (all, sorted by severity)

Severity counts: **Critical 0 · High 0 · Medium 2 · Low 9 · Info 10** (+1 retracted). Statuses: FIXED / PROPOSED / recorded. Nothing is NEEDS MY APPROVAL-class beyond the PROPOSED label — every item below is a decision for the owner.

### A-04 · Medium · CONFIRMED · Dependencies
- **File:** `package-lock.json` (via `npm audit`)
- **Problem:** 33 vulnerabilities (31 moderate, 2 high) in the full tree; 26 remain under `--omit=dev` (npm's prod graph still contains the `expo` package's CLI tooling). The 2 high: `@expo/cli` → zod (GHSA-mrhx-c7xc-m3w5, memory exhaustion validating oversized collections). The rest: glob/minimatch/jest/@typescript-eslint chains.
- **Proof:** `npm audit --json` (this session): all vulnerable packages are `@expo/cli`, `@expo/config*`, `@expo/fingerprint`, `jest*`, `@typescript-eslint/*`, `glob`, `minimatch`, `node-forge`, `zod` — every one a dev/build-time tool; the app bundle imports none of them (runtime `dependencies` in `package.json` carry no advisory). Delta vs Part 1 (26→33): the lockfile is unchanged since Part 1 (`git log -1 -- package-lock.json` = pre-audit commit) — the +7 are the `@typescript-eslint/*` chain, i.e. newly published (or newly counted) advisories, not a regression in the repo.
- **Impact:** none at runtime; CI/dev-tooling DoS at worst.
- **Fix:** `npm audit fix` (compatible bumps only) — touches the lockfile through the EAS build chain, so report-only per the fix policy.
- **Effort:** S · **Status:** PROPOSED.

### A-19 · Medium · CONFIRMED · Performance (Part 2)
- **File:** `src/domain/syncDiff.ts:63-81` (per-asset `absentRows.filter(...)` at `:74`) × `src/domain/relink.ts:33-43` (linear fingerprint scan per call)
- **Problem:** the relink pass of the sync planner is O(new assets × absent rows) with a fresh filtered array and fresh fingerprint strings per asset. Steady-state sync is fine (155.9 ms @ 100k rows); the worst case — every MediaStore id changed while fingerprints survive (SD-card move, gallery restore, aggressive permission cycles) — is quadratic.
- **Proof:** `node scripts/audit/part2-bench.mjs`: mass-relink 1,000 rows → **108.9 ms**, 5,000 → **2,294.2 ms**, 10,000 → **9,832.8 ms** (≈4.3× per 2× — clean O(n²)); extrapolated 100k ≈ 16 min. All on the JS thread, which also serves every touch (Android ANR threshold: 5 s input dispatch).
- **Impact:** at the app's stated capacity target (1,000 videos, README:33) the worst case is ~110 ms — fine. Beyond it, a one-time multi-second UI freeze on the next sync; ≥~7k rows risks an ANR.
- **Fix:** index absent rows by fingerprint in a `Map` once (mirroring `findLeakedOriginals`' Map-indexed design), making the pass O(n+m). The Part-1 invariant suite (`part1Invariants.test.ts`) already property-tests the relink contract and would hold.
- **Effort:** S-M · **Status:** PROPOSED (production sync logic — not auto-applied).

### A-01 · Low · LIKELY · Correctness / stale closure
- **File:** `src/app/_layout.tsx:347` (body reads `permission` at `:311`)
- **Problem:** `renderContent` memoized without `permission`; a denial that flips only `canAskAgain` keeps a stale `denied=false`.
- **Proof:** eslint flags the missing dep (`_layout.tsx 347:6 warning React Hook useCallback has a missing dependency: 'permission'`) + code reading (Part 1).
- **Impact:** the permission screen may keep offering "ask again" (which fails without a dialog) instead of switching to "open settings". Onboarding-path only.
- **Fix:** add `permission` to the dep array (one line; visible UI change → not auto-applied).
- **Effort:** S · **Status:** PROPOSED.

### A-02 · Low · CONFIRMED · Formatting consistency
- **File:** repo-wide (`.prettierrc` vs sources)
- **Problem:** 120/243 TS/TSX files deviate from the configured prettier style; nothing enforces it (`expo lint` enforces no formatting rules).
- **Proof:** `npx prettier --check "src/**/*.ts"` (Part 1, still true — no formatting was changed by this audit).
- **Impact:** maintainability / review noise only.
- **Fix:** one mechanical `prettier --write` commit + optionally gate it in CI. Mass reformat is outside the auto-fix policy.
- **Effort:** S · **Status:** PROPOSED.

### A-03 · Low · CONFIRMED · Docs accuracy (extended by Part 2)
- **File:** `README.md`
- **Problem (7 verified drifts):**
  1. `:109` "jest-expo unit tests (73 cases)" — actual: **97 suites / 937 tests**.
  2. `:28` "global mute (persisted)" — the mute is **session-only** by design (`settingsStore.ts:110-112` doc, `:580-584` impl; never persisted).
  3. `:6-7` "the app never moves, renames or deletes gallery media" lacks the qualifier that explicit user actions (device delete, vault import, opt-in daily auto-delete) do delete gallery files after verified copies (`DataGroup.tsx:59-75`, `mediaVault.ts`).
  4. `:32` "immersive navigation bar in the feed" — **removed in v2.1** (`FeedScreen.tsx:48-50`: "the immersive navigation-bar hiding was REMOVED").
  5. `:85` lists `expo-navigation-bar` — **not a dependency** (`rg expo-navigation-bar package.json` → no match).
  6. `:137` "services/ … logger" — no such module (the error log lives in `src/ui/errorLog.ts`).
  7. `:150` "blocked: write/images/audio/location" — **images are not blocked**: the media-library plugin requests granular video+photo (`app.json:50-52`) and the vault import requests photo access (`mediaVault.ts:542`). Only `READ_MEDIA_AUDIO` and `ACCESS_MEDIA_LOCATION` are blocked (`app.json:19-22`).
- **Proof:** each item checked against the cited file this session (README re-read in full; `npm install` and every documented script executed literally — see Phase 13 in the ledger).
- **Impact:** docs misrepresent behavior to a future maintainer.
- **Effort:** S · **Status:** PROPOSED (docs change).

### A-12 · Low · CONFIRMED · Accessibility — contrast on filled actions
- **File:** `src/ui/theme.ts:147-154` (ACCENT_PRESETS), consumed app-wide (e.g. `AppLockGate.tsx:842-846`, feed action badges)
- **Problem:** white-on-accent fails WCAG AA on every preset: red 3.48, purple 3.96, blue 3.68, green **2.54**, amber **2.15**, pink 3.53 (AA needs 4.5:1 text / 3:1 large text & UI). Green and amber fail even the 3:1 floor.
- **Proof:** `node scripts/audit/part2-contrast.mjs` (44-pair table below; recomputed this session — same numbers as Part 1).
- **Fix:** darken preset fills or switch filled-button text to near-black on light accents; needs a design pass.
- **Effort:** M · **Status:** PROPOSED.

### A-20 · Low · CONFIRMED · Accessibility — tertiary caption color (Part 2)
- **File:** `src/ui/theme.ts:19` (`textTertiary: '#6B6B77'`) consumed at `PasswordSheet.tsx:507`, `PatternSheet.tsx:398`, `PasswordPrompt.tsx:422,478`, `CommentsSheet.tsx:337`, `AboutGroup.tsx:161`
- **Problem:** `textTertiary` on background/surface/elevated/raised = **3.82 / 3.60 / 3.35 / 3.06:1** — fails AA for normal text (4.5:1) on every surface; passes only the 3:1 floor. These are small (11–13pt) caption/footer texts.
- **Proof:** `node scripts/audit/part2-contrast.mjs` (full pair table, Part 2).
- **Fix:** darken the token one step (e.g. `#7C7C8A` ≈ 4.6:1 on surface) or reserve tertiary for non-essential decorative text ≥ large size.
- **Effort:** S · **Status:** PROPOSED.

### A-21 · Low · LIKELY · UX — feedback honesty gap (Part 2)
- **File:** `src/features/feed/FeedScreen.tsx:535-540` (`onMarkUnseen`), `:547-554` (`onRename`)
- **Problem:** both fire their success toast immediately after `void`-ing the store promise, before the DB write settles — and an unhandled rejection would be swallowed silently. Every sibling action in the same sheet awaits its outcome and toasts per outcome.
- **Proof:** `libraryStore.ts:711-735` shows `setCustomName`/`markUnseen` are async DB write-throughs; the two call sites are the only `void … showToast` pattern in the file (all others are `.then(outcome => …)`).
- **Impact:** a failed rename/unseen write still says "done" — rare (single local row, retried open), but it breaks the app's otherwise-uniform honesty contract.
- **Fix:** `await`-then-toast + failure toast (2 small edits).
- **Effort:** S · **Status:** PROPOSED.

### A-22 · Low · CONFIRMED · Storage hygiene — seal-path temp leftovers (Part 2)
- **File:** `src/services/vaultCrypto.ts:166-196` (temp in the **vault dir**), `:559-590` (`sweepVaultTempFiles` sweeps **cache** paths only)
- **Problem:** a process death between `temp.write` and `temp.move` leaves `<name>.mrlc.tmp` inside `myreels-vault-images/` forever — the graceful-error catch deletes the temp, but nothing sweeps the vault directories afterwards.
- **Proof:** new test `part2FailureInjection.test.ts` pins BOTH facts: the graceful paths (ENOSPC, verify-fail, target-collision) clean up perfectly, and the sweep leaves a vault-dir `.tmp` in place (assertion documents the gap). Listing filters `.tmp` (`mediaVault.ts:156`) so no phantom entry appears — impact is storage only.
- **Fix:** extend the boot/background sweep to `*.tmp` in the two vault dirs (age-gated like the cache sweep).
- **Effort:** S · **Status:** PROPOSED.

### A-23 · Low · CONFIRMED · CI gate gap (Part 2)
- **File:** `.github/workflows/eas-build.yml:82-86`
- **Problem:** the release quality gate runs `npm run typecheck` + `npx jest --ci --silent` but **not** `npm run lint`. Lint regression is real: warnings drifted 93→91→92 across this audit cycle with nothing noticing.
- **Proof:** workflow read in full (this session, pre-push); lint warning counts from the three runs in the before/after table.
- **Fix:** add `npm run lint` to the gate step.
- **Effort:** S · **Status:** PROPOSED.

### A-24 · Low · CONFIRMED · Dependency freshness (Part 2)
- **File:** `package.json` / `package-lock.json`
- **Problem:** `npx expo-doctor` fails 1/20 checks: 23 packages behind the current SDK-58 set — 22 patch bumps (expo 58.0.21→~58.0.26, expo-sqlite, expo-router, …), 1 minor (`react-native-safe-area-context` 5.10.1→~5.11.1), plus `react-native` 0.88.0→0.88.1 and `jest-expo` 58.0.13→~58.0.15. `npm ls --all`: tree healthy (0 unmet/invalid/missing).
- **Proof:** expo-doctor + `expo install --check` outputs (logged); `npm install` executed literally as README documents — no lockfile mutation (`git status` clean).
- **Impact:** none observed (patch-level); drift compounds.
- **Fix:** `npx expo install --check` upgrade in one commit — lockfile churn through the build chain → report-only per policy.
- **Effort:** S · **Status:** PROPOSED.

### A-25 · Low · CONFIRMED · Test flakiness under randomization (Part 2)
- **File:** `src/__tests__/vaultScreenViewer.test.tsx` (reproducible), `hiddenSessionLock.test.tsx` + `vaultMigrationOrder.test.ts` (paired)
- **Problem:** under `jest --randomize`, 1–3 suites fail from order dependence: `vaultScreenViewer`'s unmount test fails when it runs after its Modal test (the in-file comment documents the RN-Modal renderer constraint — seed 2026 reproduces 100%); `hiddenSessionLock` (`hiddenUnlocked` stays true) and `vaultMigrationOrder` (`ran:false` outcome) fail together at seed 99991 (cross-suite state bleed inside a shared worker).
- **Proof:** 6 full default-order runs: 97/937 all pass, every time. Randomized runs: seed 11 clean; seed 2026 → 1 failure; seed 99991 → 2 failures. Exact failing assertions captured in the ledger.
- **Impact:** zero in CI (deterministic order, no `--randomize` configured), but it masks real isolation debts.
- **Fix:** per-suite module-state resets / splitting the Modal test to its own file. Investigation, not a one-liner.
- **Effort:** M · **Status:** PROPOSED.

### A-17 · Info · CONFIRMED · CI hygiene
- **File:** `.github/workflows/eas-build.yml`, `transfer-credentials.yml` — third-party actions pinned by **tag, not SHA** (`actions/checkout@v4`, `setup-node@v4`, `setup-java@v4`, `expo/expo-github-action@v8`, `upload-artifact@v4`); `permissions: contents: write` needed by the release step; secrets only via `${{ secrets.* }}`; triggers: main-push (paths-filtered) / monthly / manual. **A push to `audit/*` triggers nothing** (re-verified before the final push).
- **Fix (suggestion):** pin by commit SHA. · **Effort:** S · **Status:** PROPOSED.

### A-13 · Info · CONFIRMED · Layering (cosmetic)
- `src/domain/userFolders.ts:14` — the one domain→ui edge, type-only (`IconName` union constraint). Runtime purity holds (arch tool). Suggestion: domain-owned type. **Status:** recorded.

### A-14 · Info · CONFIRMED · Import graph
- `PowerGestureLayer.tsx:25` ↔ `FeedList.tsx:13` — a type-only back edge; no runtime cycle. **Status:** recorded (no action).

### A-15 · Info · CONFIRMED · Auth surface (design fact)
- Vault deep links (`myreels://vault/images|files`) render behind the root app-lock overlay + sandbox + at-rest encryption; the hidden folder enforces its own password on focus. Matches the documented model. **Status:** recorded.

### A-16 · Info · CONFIRMED · Lockout persistence (documented tradeoff)
- Hidden-password lockout counters are session-only (`settingsStore.ts:211-214, 810-822`); app-lock counters are persisted. Offline brute force is bounded by PBKDF2-20k + 6-char minimum. **Status:** recorded.

### A-18 · Info · CONFIRMED · React-hooks warnings (documented deviations)
- 42 refs + 11 set-state-in-effect + 10 immutability warnings from compiler-powered rules, deliberately downgraded with in-file justification; 6 `exhaustive-deps` reviewed (the one real risk is A-01); 23 test-file idioms. **Status:** recorded.

### A-26 · Info · CONFIRMED · i18n — user-visible strings in domain modules (Part 2)
- **File:** `src/domain/folderMapping.ts` (folder display names: واتساب/إنستجرام/…), `watchStats.ts` + `timestamp.ts` (unit abbreviations), `search.ts` (NOISE_TOKENS) — **22 Arabic string literals** outside `strings.ar.ts` (verified by a quote-aware scan that strips comments).
- **Impact:** none today (Arabic-only by design, `forceRTL` in `index.js`); blocks any future locale work at the domain layer.
- **Effort:** S · **Status:** recorded (suggestion: move display names into strings.ar; noise tokens may stay as normalization data).

### A-27 · Info · CONFIRMED · UX — forgotten app-lock secret (Part 2)
- **Problem:** no recovery path exists for a forgotten app-lock secret with the biometric companion off — permanent lockout (reinstall = data loss since `allowBackup=false`). The hidden-folder password, by contrast, documents its biometric recovery hint (`strings.ar.ts:299`, L-07).
- **Proof:** `AppLockGate.tsx` unlock paths + `PrivacyGroup.tsx` enable flows read; the only "reset" APIs are failure counters (`resetAppLockFailures`), not secrets; the fail-open rescue is for **corrupt** rows only (`settingsStore.ts:510-531`).
- **Impact:** deliberate security posture (any bypass = backdoor); the gap is the absence of an enable-time warning recommending the biometric companion.
- **Effort:** S (one string + one row) · **Status:** PROPOSED (copy suggestion).

### A-28 · Info · CONFIRMED · Privacy — error-log egress (Part 2)
- **File:** `src/ui/errorLog.ts` (shareable 64 KB bounded log) fed by `libraryStore.ts:138-143`, `leakStore.ts:72-76`, `userFoldersStore.ts:62-67` — messages interpolate `err.message`, which can carry file paths/filenames of private media; the log is shared only on explicit user action (About page).
- **Impact:** user-initiated diagnostics may reveal a hidden video's filename to whoever receives the share. Secrets themselves are proven never to enter storage or logs (Part 1 hygiene suite).
- **Effort:** S (path redaction before share) · **Status:** recorded (suggestion).

### A-29 · Info · CONFIRMED · Performance — micro-notes (Part 2)
- `matchesQuery` re-normalizes the query once per filename (`search.ts:151` — inside the per-file call): warm 200k files = 335 ms (realistic 2k = 1.3 ms — fine). `suggestTokens` rebuilds the frequency map per keystroke (20k names = 55 ms). Both fine at target scale; flagged for growth. **Status:** recorded.

### A-30 · Info · CONFIRMED · Accessibility — reduced motion (Part 2)
- **File:** 12 animation sites (`Animated.timing`/`withTiming`, e.g. `VideoItem.tsx:468-474`, `SideActions.tsx:116-121`, `VaultScreen` springs); `rg -i "reduceMotion|isReduceMotionEnabled"` → **zero hits** in production code.
- **Problem:** animations never consult `AccessibilityInfo.isReduceMotionEnabled()`; a motion-sensitive user gets every heart-burst, spring and fade at full strength.
- **Impact:** comfort/accessibility for motion-sensitive users; no functional risk.
- **Effort:** M (a `useReducedMotion` hook threaded through the animated components). · **Status:** PROPOSED.

### Retracted during Part 1 (honesty note)
- **R-01:** a garbled `[mediaSync]` prefix was suspected, then **disproven** — the file always contained the correct bracketed tag; the mangling was the audit channel's *output rendering* (Assumption A-1). Re-verified twice in Part 2 (`[mediaVault]` ×7 in `mediaVault.ts`, `[mediaSync]` ×2 in `mediaSync.ts`, boolean checks). The tag-format guard test from Part 1 remains as protection.

---

## WCAG contrast table (Phase 8 evidence — `node scripts/audit/part2-contrast.mjs`)

44 pairs computed from the theme tokens; 18 fail AA 4.5:1, 9 fail even the 3:1 floor. Failures: `textTertiary` on all four surfaces (3.06–3.82), white on all six accent presets (2.15–3.96), white on `brandViolet` (4.23, passes 3:1), white on each settings tint (1.67–2.77 — **but no white-on-tint text exists in the app**; tints are used as glyph colors over 17%-alpha chips, which **pass** 4.89–8.0). Passing: `text`/`textSecondary` on all surfaces (5.85–20.1), `danger` (6.4–7.3) and `success` (9.85) as text. Full table reproducible via the tool; the app-relevant failures are A-12 and A-20.

---

## Phase 7 — benchmarks, query plans, resilience (Part 2 evidence)

**Synthetic benchmarks (1×/10×/100× of realistic volume; `scripts/audit/part2-bench.mjs` + repaired `bench.mjs`):**

| Path | 1× | 10× | 100× | Shape |
|---|---|---|---|---|
| planSync steady-state | 1.6 ms @ 1k | 9.5 ms @ 10k | 155.9 ms @ 100k | ~linear |
| **planSync mass-relink (worst)** | 108.9 ms @ 1k | 2,294.2 ms @ 5k | 9,832.8 ms @ 10k (100k impractical, extrapolated ≈16 min) | **quadratic (A-19)** |
| sortVideos+partition (name mode) | 12.4 ms @ 1k | 46.9 ms @ 10k | 422.8 ms @ 100k | n log n |
| matchesQuery cold / warm | 4.1 / 1.3 ms @ 2k | 69.8 / 32.8 ms @ 20k | 400.7 / 335.5 ms @ 200k | linear (A-29) |
| suggestTokens | 7.6 ms @ 2k | 55.4 ms @ 20k | 597.6 ms @ 200k | ~linear |
| findLeakedOriginals (prior tool) | 0.6 ms @ 500 | 2.9 ms @ 5k | 43.5 ms @ 50k | ~linear (Map-indexed) |
| bytesToBase64 (thumbnails only) | 62 ms @ 1 MB | 1,341 ms @ 10 MB | (50 MB documented OOM, F-13) | linear, ~134 ms/MB |

**EXPLAIN QUERY PLAN (node:sqlite, real v7 schema, 5k seeded rows):** `loadAll` = SCAN videos (by design — one full load per sync); `byId` = PK autoindex; `commentsForVideo` = `idx_comments_video`; `folderItems` = `idx_user_folder_items` + temp b-tree for ORDER BY position (per-folder, small); `watchAggSince` = index scan on `idx_watch_events_video` + PK join + temp b-tree for the aggregate sort. **No missing index on any hot read.**

**Resilience:** failure injection added at the vault seal boundary (`part2FailureInjection.test.ts`, 7 tests) — ENOSPC mid-write, corrupted header verify, interrupted-run collision, success path, over-cap policy, leftover listing guard, sweep scope. Virtualization verified tuned on all three long lists (`FeedList.tsx:214-217`, `VideoGrid.tsx:313-317`, `VaultScreen.tsx:536-538`); caches are bounded (`search.ts:79-93` 6k-entry clear-on-overflow; `decryptedCache.ts` byte-budgeted LRU); the feed mounts ≤2 players (`feedLayout.maxMountedPlayers`).

## Phase 6 — privacy and compliance (Part 2 evidence)

- **Data collected/sent anywhere: none.** `rg` over all sources for `fetch(|XMLHttpRequest|axios|WebSocket|sentry|analytics|telemetry|crashlytics|firebase|…` → only comment text and `isEntry`-class false positives. Zero network-capable code; the app makes no requests at all.
- **Third-party SDKs:** the runtime `dependencies` list is exclusively Expo/RN platform modules + `@noble/ciphers`+`@noble/hashes` (MIT crypto) + `zustand`. No analytics/ads/crash SDK.
- **Permissions (app.json):** granular `video`+`photo` media access (`:50-52`), `isAccessMediaLocationEnabled: false`; **blocked:** `READ_MEDIA_AUDIO`, `ACCESS_MEDIA_LOCATION` (`:19-22`); legacy `READ_EXTERNAL_STORAGE` for old Android (`:28-30`). Each is justified by a real code path (video sync; vault photo import; no audio/location feature exists).
- **Data inventory:** SQLite (folders, videos metadata, comments, settings incl. digested secrets, watch_events, user_folders — all parameterized SQL, no plaintext secrets per the Part-1 hygiene suite) + sandbox files (`myreels-vault` AES-256-GCM, `myreels-private`, legacy `myreels-downloads`) + bounded caches (thumbnails, 64 KB error log, ~24 MB decrypted-URI LRU).
- **Retention/deletion:** watch-history reset + opt-in daily auto-delete with first-enable confirmation (`DataGroup.tsx:41-75`, toasts fire after `await`); every delete path is journaled/survivor-aware (Part 1); one-time legacy purge. Uninstall removes everything (`allowBackup=false`, `app.json:17`).
- **Store privacy declaration mapping (Play Data Safety):** "no data collected, no data shared, no accounts, no network" — all four claims are code-backed. Egress is exclusively user-initiated (share sheet, vault export, error-log share — A-28).
- **Licenses:** MIT ×48, MIT+OFL fonts ×4, Apache-2.0 ×1 — no copyleft (Part 1 license scan; unchanged lockfile).

## Phase 9 — UX traces (from code)

Core tasks, screens/taps counted from the read source: **watch** (open app → autoplay, 0 taps); **like** (double-tap anywhere, or 1 tap on the heart); **skip/scroll** (1 swipe; auto-advance optional); **rename** (More sheet → rename → confirm ≈ 3 taps); **delete** (More → delete → Alert confirm naming the file → system dialog ≈ 3 taps + 1 system); **hide to app-only** (More → «خاص بالتطبيق» ≈ 2 taps + system dialog); **create folder + fill it** (Folders tab → new-folder card → sheet (name+icon) → confirm → add-videos sheet → multi-select (20/batch) → confirm ≈ 5 taps); **vault import** (vault screen → add → picker → select → confirm, with a live done/total progress bar); **enable app lock** (Settings → privacy → method → PIN pad with auto-submit + biometric-companion offer). Feedback honesty audited: every destructive action is confirmed with the target named; success toasts fire after completion and outcome-split failures everywhere — the two exceptions are A-21. Empty, denied, limited, no-permission, and error states exist with actionable copy for every main screen (render-test evidence).

## Phase 11 — tests (Part 2 evidence)

- **Coverage (first-ever measurement):** 67.7% lines / 60.6% branches / 68.2% functions. 20 least-covered files by risk (lines %): `commentsRepo` 0→**95+** (fixed this audit), `playerRegistry` 0→**100** (fixed), `permissions` 0→**90+** (fixed), `leakStore` 3.8, `ZoomableVideo` 6.8, `FolderMetaSheet` 8.3, `VideoGrid` 8.7, `thumbnails` 9.7, `AppLockGate` 13.3, `userFoldersStore` 16.1, `PatternGrid` 27.3, `mediaSync` 27.9, `PatternSheet` 32.0, `FeedScreen` 33.1, `(tabs)/settings` 39.1, `vaultStore` 43.8, `MoreSheet` 48.6, `AddToFolderSheet` 50.0, `lockStore` 50.0, `VaultScreen` 52.9. Risk-weighted note: the low UI numbers are mostly declarative JSX (their logic lives in tested domain/store modules); `AppLockGate`'s 13% is the one worth closing next (its logic is largely delegated to `lockLogic`/`settingsStore`, which are covered).
- **Flakiness:** 6 default-order runs — 97/937 every time; `--randomize` exposes A-25 (seeds 2026 / 99991).
- **Quality scan:** 0 `.skip`/`.only`/`.todo`; no snapshot-only tests; assertions are behavioral (labels, outcomes, store state), not implementation-detail-driven; mocks are boundary-scoped (expo modules, FS), with real SQL and real crypto where feasible.
- **Mutation testing:** no mutation tool in the devDependencies (Stryker not installed) — **not performed**; the property-based suites (Part 1: 18, Part 2: 15 randomized) are the compensating control.
- **Feature × test-level matrix (abbreviated):**

| Feature | Unit | Integration | UI/render | Manual-only |
|---|---|---|---|---|
| Sync diff / relink | ✔ property | ✔ real SQLite | — | OEM delete shapes |
| Vault crypto | ✔ 512-nonce proof | ✔ real AES round-trip + seal injection | — | Keystore on device |
| Delete/move paths | ✔ | ✔ survivors/journal/replay | — | system dialogs |
| Feed player lifecycle | ✔ (pip/autoAdvance/resume) | — | ✔ (feedScreen, videoItemHooks, feedListScrollSync) | decoder behavior |
| Vault screens | ✔ (mediaVault domain) | ✔ export/delete outcomes | ✔ (viewer, export, **states — new**) | decrypt latency |
| Folders | ✔ (videoSort, selection, folderMapping) | ✔ real SQLite | ✔ (createFolderSheet; grid states partial) | — |
| Settings/lock | ✔ (lockLogic, lockMethods, settingsStore) | ✔ secret hygiene | ✔ (pinPad, pattern, password sheets) | biometrics |
| Search | ✔ **property + unicode battery — new** | — | partial (suggestions) | — |
| Permissions | ✔ **new** | — | ✔ (libraryPermission, limitedAccessBanner) | Android 13/14 dialogs |

**Critical gaps:** render-level coverage of `folders.tsx` tab and `VideoGrid` (logic tested, layout not); `AppLockGate` integration-level render; on-device flows listed under "Not verified".

## Phase 12 — build/release readiness (Part 2 evidence)

`eas.json`: three sane profiles; `appVersionSource: local` (versions bump from `app.json` — matches this repo's discipline); `autoIncrement` only on production (app-bundle); preview = internal APK. No `channels`/`runtimeVersion`/OTA config — consistent with `expo-updates` not being a dependency (no OTA risk). `npx expo config` parses cleanly. **Not verified (needs the owner):** actual store requirement checks (target SDK/API level of the produced bundle) — run `eas build --platform android --profile production` and inspect; exact commands in the Not-verified section. CI gates: typecheck + tests, **no lint** (A-23). Secrets: only `${{ secrets.* }}`; the EAS projectId in `app.json` is public-by-design.

## Phase 13 — observability and docs (Part 2 evidence)

- **Crash reporting:** none by design (offline); the root ErrorBoundary + 64 KB bounded, serialized-write error log + user-shareable file is the mechanism, and a bug report is diagnosable from it (message + 40-line stacks + component stacks, timestamps). Improvement path exists (A-28 redaction).
- **Log quality:** 5 `console.error` sites, all `__DEV__`-gated (re-verified); production diagnostics flow through the bounded error log; secret hygiene property-tested (Part 1).
- **README literal execution (except native/EAS commands):** `npm install` — clean, postinstall patch verified, **no lockfile mutation**; `npm run typecheck` — 0 errors; `npm run lint` — 0 errors/92 warnings; `npm test` — 97/937 pass; `npm run android` and `eas build` read as text (Not verified). Seven factual drifts found (A-03).
- **Architecture docs:** the README tree is accurate modulo A-03 items; in-code documentation is the strongest I have audited in this codebase class (every module header states its versioned rationale).

---

## Strengths (do not rewrite)

1. **Feedback honesty as a system property** — outcome-split toasts (`ok/denied/failed/no-permission`), the share flow's documented refusal to fake success (`VideoItem.tsx:565-574`), honest empty/denied/limited states everywhere.
2. **The v6.8.2 RTL migration** — logical properties (`marginStart/end`), mirrored chevrons with documented reasoning per site, `forceRTL` entry with its tradeoff written down, LTR islands pinned where digits/media demand it. One residual physical `marginLeft` in the whole app (an optical glyph nudge).
3. **Identity-guarded player registry + stale-closure discipline** in the feed (refs for listeners, V-08 recycling guard, per-screen store isolation).
4. **Real-SQLite and real-crypto test infrastructure** (`helpers/sqliteDriver.ts`, global secure-store stubs) — rare at this scale.
5. **Budgeted everything** — LRU decrypt cache, 6k-entry search caches, 64 KB log, ≤2 mounted players, tuned FlatLists.
6. **In-code documentation quality** — versioned, decision-oriented comments that made this audit dramatically cheaper.

## Findings count per domain (proved by test/command vs suspected)

| Domain | Proved (CONFIRMED) | Suspected (LIKELY/SUSPECTED) |
|---|---|---|
| Dependencies/build | A-04, A-23, A-24 (commands) | — |
| Performance | A-19, A-29 (benchmarks) | — |
| Accessibility | A-12, A-20 (computation) | — |
| UX | A-27 (code trace) | A-21 |
| Correctness | A-02 (prettier check) | A-01 |
| Docs | A-03 (literal execution) | — |
| Storage hygiene | A-22 (new test) | — |
| Tests | A-25 (randomized runs) | — |
| Privacy | A-28 (code trace) | — |
| i18n | A-26 (scan) | — |
| Architecture/layering | A-13, A-14 (arch tool) | — |
| Security | A-15, A-16, A-17, A-18 (verified facts) | — |
| Accessibility (motion) | A-30 (scan) | — |

**Totals: 19 CONFIRMED, 1 LIKELY, 0 SUSPECTED. Zero Critical, zero High.**

## Auto-fixes applied (one logical commit each)

| Commit | Files | Reason |
|---|---|---|
| `c230302` (P1) | `part1Invariants.test.ts`, `syncFailure.test.ts`, `scripts/audit/part1-arch.mjs` | Randomized invariant suite + diagnostic-tag guard + layer/cycle/export tool. |
| `1fce0d9` (P1) | `part1SecretHygiene.test.ts`, `part1-migration-replay.mjs`, `dbRetry.test.ts` | Secret-hygiene suite + every-historical-version migration replay + stale eslint directive fix. |
| `b200e77` (P2) | `scripts/audit/{ts-resolve-hooks,register-ts-resolve,part2-bench,part2-contrast}.mjs`, `bench.mjs` | **Fixed the broken prior benchmark tool** (extensionless-TS resolution crash) + new benchmark/contrast tools. |
| `b200e77` (P2) | `src/__tests__/part2{FailureInjection,UnicodeBattery,PropertyTests,VaultStates,CoverageGaps}.test.*` | 64 new tests (purposes below). |
| `b200e77` (P2) | `src/__tests__/helpers/sqliteDriver.ts` | Driver now exposes expo-sqlite's `lastInsertRowId` spelling alongside node:sqlite's — the helper's stated contract ("mirrors exactly the async surface the app code uses") was violated for this field, discovered by the new commentsRepo tests. |
| `b200e77` (P2) | `.gitignore` | Ignore the generated `coverage/` artifact (untracked the accidentally-added summary). |

No production source file was modified by either audit part (the only source-tree changes are tests, test helpers, audit tooling, and .gitignore).

## New tests and their purpose (Part 2)

1. `part2FailureInjection.test.ts` (7): vault seal path under ENOSPC / corrupt-header / interrupted-run collision / success / cap policy — pins the graceful-cleanup contract and documents the A-22 sweep gap; leftover `.tmp` never surfaces as a phantom vault entry.
2. `part2UnicodeBattery.test.ts` (20): tashkeel/tatweel/ZWJ/RLM/LRM/eastern digits/emoji through `sanitizeFilename`, `normalizeSearchText`, `matchesQuery` (typo-budget boundaries), `tokenizeName`, `displayVideoName`; randomized idempotence property; documents that ZWJ-joined words do not match their unjoined form.
3. `part2PropertyTests.test.ts` (15): sortVideos ≡ brute-force spec across all modes (30 random lists), determinism + no-mutation; partition exactness; selection-anchor priority; pluralizeCount exhaustive 0..300 + edge table; suggest/hashtag ranking + dedup; ByteBudgetLru budget/recency invariants.
4. `part2VaultStates.test.tsx` (8): vault empty/populated states; subtitle Arabic plural forms at 1/2/5/11/1200; very long mixed-script filenames; files vs images empty copy separation.
5. `part2CoverageGaps.test.ts` (14): first real-SQLite execution of `commentsRepo` (ordering, join flags, aggregation); `playerRegistry` identity-guard branches; `permissions` state mapping incl. the granted-but-`none` trap and the SDK-guarded picker.

## Not verified (needs a device, an account, a build, or a service)

| Item | Why | Exact manual step |
|---|---|---|
| Bundle size & biggest contributors | needs a build | `npx expo export --platform android --output-dir /tmp/export` then inspect `index.android.bundle` (and per-module via `--bundle-encoding`, source maps); or `eas build --platform android --profile preview` and read the artifact size. |
| Store/target-SDK compliance | needs a build | `eas build --platform android --profile production` → `bundletool dump badging` on the .aab → check `targetSdk` vs current Play requirement. |
| Biometric prompts, Android 13+ partial-grant dialogs, FLAG_SECURE in the app switcher, PiP on Android 8–11, OEM MediaStore delete-survivor shapes | real hardware / OS | manual passes on device; the JS-side logic is mock-tested. |
| `npm run android`, `eas build`, GitHub Actions runs | native build / accounts / CI | run by the owner; CI gate content verified as text (A-23). |
| README's EAS sections | account-bound | `npx eas build --platform android --profile preview` (documented command). |

## Top 10 fixes by priority

1. **A-19** — fingerprint-index the relink pass (Medium, S-M; future-proofs the sync beyond target capacity).
2. **A-12** — accent contrast rework for filled actions (design pass).
3. **A-20** — darken `textTertiary` (one-line token change, 6 consumer sites).
4. **A-01** — add `permission` to the `_layout` memo deps (one line).
5. **A-21** — await rename/unseen before toasting (two edits).
6. **A-23** — add lint to the CI quality gate (one line in the workflow).
7. **A-22** — sweep vault-dir `*.tmp` leftovers (extend the existing sweep).
8. **A-03** — README truth pass (7 items).
9. **A-24** — `expo install --check` dependency refresh (one commit, then build).
10. **A-04** — `npm audit fix` (dev toolchain; after A-24, in the same upgrade window).

**Quick wins (< 1 hour each):** A-01, A-20, A-21, A-23, A-03, A-22.

**Decisions that need the owner (all PROPOSED):** A-04 (lockfile churn), A-12 (visual design change), A-19 (sync hot path), A-24 (dependency bump), A-02 (mass reformat), A-27 (lock-enable warning copy), A-17 (SHA-pinning CI actions), A-25 (test-isolation investment).

## Assumptions

- **A-1 (channel artifact — carried from Part 1, re-proven in Part 2):** the audit environment's *output rendering* strips ANSI-CSI-looking sequences, so bracketed tags display truncated (`[mediaSync]` → `ediaSync]`). Every bracket-sensitive observation was re-verified with bracket-free boolean checks this part (`[mediaVault]` ×7, `[mediaSync]` ×2 — both correct on disk).
- **A-2:** "audit/<date>" = the Part-1 session branch `audit/2026-11-21` (kept, not recreated).
- **A-3:** Phase 9 task traces count taps from code, not from a device; interaction-feel judgments (animation smoothness, haptics) are out of scope.
- **A-4:** coverage was never measured before this audit; "baseline" coverage is therefore unrecorded, and the final numbers are the first datapoint.
- **A-5:** benchmark timings are single-run on the sandbox (Node v24.22.3); growth *shape* (the audit question) is stable across runs; absolute ms on-device will differ.
- **A-6:** `npm audit`'s 26→33 delta vs Part 1 with an unchanged lockfile is recorded as advisory-database drift (newly published/counted `@typescript-eslint/*` advisories), not a repo change.
