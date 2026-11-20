# MyReels — PART 1 Audit Report

**Date:** 2026-11-21 · **Branch:** `audit/2026-11-21` (from `cleanup/2026-11-21` @ `2113bd5`) · **Release:** v6.10.1 (versionCode 29)
**Auditor:** autonomous senior software auditor (no device, no visual browser, no external accounts)
**Method:** every finding cites `file:line` plus a proof — a failing test, a command output, or a step-by-step repro. Nothing is claimed that was not read or run. This is PART 1 of 2; the handoff section at the end defines Part 2's scope.
**Supersedes:** `docs/audit-history/AUDIT_REPORT-2026-11-19.md` (prior comprehensive audit; its fixes are merged — every fix site touched by this audit was re-read and re-verified).

---

## Executive summary

MyReels (Arabic-first, offline, React Native 0.88 / Expo SDK 58 vertical-video app with an AES-256-GCM media vault) remains in excellent engineering shape after the November fix-and-cleanup wave. This Part-1 audit re-verified the critical paths line by line — crypto (key lifecycle, seal/unseal, caches), every delete/move path (survivor-aware batch deletes, the pending-delete journal, the hidden→vault migration), the lock method model (single root-overlay guard, persisted lockout counters, fail-open rescue), migrations (atomic, crash-healing), and the sync diff — and added **24 new tests** (18 randomized invariant tests, 5 secret-hygiene tests, 1 diagnostic-tag guard) plus two new evidence tools (layer/cycle/export analysis; every-historical-version migration replay). **No new Critical or High findings.** Zero `any`/`@ts-ignore`/double-casts in production code, zero TODO/FIXME markers, all 3 `JSON.parse` sites guarded, all SQL parameterized, secrets scan clean across 282 tracked files and 1542 history blobs, no install-script dependencies, licenses all permissive (MIT ×48, MIT+OFL ×4 fonts, Apache-2.0 ×1).

One suspected bug (a garbled `[mediaSync]` diagnostic prefix) was **investigated and RETRACTED during the audit** — it never existed on disk; it was an artifact of the audit channel's output rendering stripping bracket-escape-looking sequences (see Assumptions A-1). The genuinely open items are: one stale-closure risk on the permission screen (A-01, Low, PROPOSED), 26 npm-audit advisories confined to the dev/build toolchain (A-04, Medium, report-only), formatting inconsistency (120/243 files off-prettier, A-02), README staleness (A-03), white-on-accent contrast failing WCAG on all six accent presets by computation (A-12), and a set of documented design tradeoffs (session-only hidden-password lockout; vault deep-link reachability; type-only layer edges).

**Baseline discipline held:** the full suite was captured before any change (90 suites / 849 tests / 0 errors) and after (92 suites / 873 tests / 0 errors; lint warnings 93 → 91 after fixing one stale directive).

### Scorecard (1–5, Part-1 scope)

| Domain | Score | One-line reason |
|---|---|---|
| Type safety | 5 | strict mode, 0 `any`/`@ts-ignore`/`as unknown as` in production (rg proof). |
| Static hygiene | 4 | 91 warnings, all documented deviations or test-file idioms; prettier unenforced (A-02). |
| Architecture | 5 | 1 type-only layer edge (domain→ui), 0 runtime cycles, 0 orphaned exports (tool proof). |
| Data integrity | 5 | All historical upgrades v1..v6→v7 preserve data (new replay tool); atomic migrations re-verified. |
| Delete/move safety | 5 | Survivor-aware rollback everywhere re-read; journal ordering (H-07) verified in place. |
| Security | 4 | AEAD + Keystore + single-guard lock verified; dev-toolchain advisories (A-04) + documented tradeoffs. |
| Tests | 5 | 873 tests; +24 audit tests; randomized invariants introduced for the first time. |

## Before / after

| Check | Before (baseline @ `2113bd5`) | After (this branch) |
|---|---|---|
| `npx tsc --noEmit` | 0 errors | 0 errors |
| `npx expo lint` | 0 errors, 93 warnings | 0 errors, **91 warnings** (stale eslint-disable fixed; new audit files contribute 0) |
| `npx jest --ci --silent` | 90 suites / 849 tests, all pass | **92 suites / 873 tests, all pass** (+1 suite ×18 invariants, +1 suite ×5 secret hygiene, +1 tag guard; net lint −2) |
| `node scripts/audit/part1-arch.mjs` | — | 1 type-only layer edge, 0 runtime cycles, 0 unused exports |
| `node scripts/audit/part1-migration-replay.mjs` | — | v1..v6 → v7 all preserve data; v7 re-run is a no-op |
| `node scripts/audit/secrets-scan.js` | — | no hits (282 tracked files + 1542 history blobs) |

---

## Findings (sorted by severity)

### A-04 · Medium · CONFIRMED · Dependencies
- **File:** `package-lock.json` (via `npm audit`)
- **Problem:** 26 vulnerabilities (24 moderate, 2 high). The 2 high are zod under `@expo/cli` (GHSA-mrhx-c7xc-m3w5, memory exhaustion validating oversized collections); the rest are glob/minimatch/jest/typescript-eslint chain advisories.
- **Proof:** `npm audit --omit=dev` output (recorded above); the affected trees are `@expo/cli`, `@expo/config*`, `@expo/fingerprint`, `jest*`, `@typescript-eslint/*` — all dev/build-time. No runtime-shipped dependency (the app bundle imports none of them) carries an advisory.
- **Impact:** realistic impact on this app type: none at runtime; a CI/dev-tooling DoS at worst (e.g. a hostile repo glob pattern).
- **Fix:** `npm audit fix` (compatible bumps only) — touches the lockfile through the EAS build chain, so per the fix policy this is **report-only**.
- **Effort:** S · **Status:** PROPOSED (needs approval).

### A-01 · Low · LIKELY · Correctness / stale closure
- **File:** `src/app/_layout.tsx:347` (body reads `permission` at :311)
- **Problem:** `renderContent` is memoized on `[booted, fontsReady, showApp, permission?.limited]` but computes `denied = permission != null && !permission.granted && !permission.canAskAgain`. If a permission request is denied such that `canAskAgain` flips while `granted`/`limited` end unchanged (granted stays false, limited stays false — the common first-denial shape), no dep changes and the memoized closure keeps `denied=false`.
- **Proof:** the exact missing dependency is flagged by eslint (`_layout.tsx 347:6 warning React Hook useCallback has a missing dependency: 'permission'` in the lint output above) + code reading of both lines.
- **Impact:** after a system denial the PermissionScreen may keep offering "ask again" (which immediately fails without a dialog) instead of switching to the "open settings" mode, until some other state changes. Onboarding-path-only, no data risk.
- **Fix:** add `permission` to the dep array (one line). Visible UI behavior change → not auto-applied.
- **Effort:** S · **Status:** PROPOSED (needs approval).

### A-02 · Low · CONFIRMED · Formatting consistency
- **File:** repo-wide (`.prettierrc` vs sources)
- **Problem:** `npx prettier --check "src/**/*.{ts,tsx}"` reports **120 of 243** files deviate from the configured style; `expo lint` (eslint-config-expo flat) enforces no formatting rules, so nothing keeps the two in sync.
- **Proof:** prettier check output (recorded above).
- **Impact:** maintainability only; large review-noise diffs whenever someone runs prettier selectively.
- **Fix:** one `prettier --write` commit (mechanical, huge diff) + optionally wire `prettier --check` into CI. Mass reformat is outside the auto-fix policy → report-only.
- **Effort:** S · **Status:** PROPOSED.

### A-03 · Low · CONFIRMED · Docs accuracy
- **File:** `README.md:12-13, 109`
- **Problem:** three factual drifts: (1) `:109` "jest-expo unit tests (73 cases)" vs the actual 92 suites / 873 tests; (2) `:12-13` "global mute (persisted)" contradicts the v3.1 session-only mute (`settingsStore.ts:110-112` doc + `:580-584` implementation: never read from or written to the DB); (3) the "Hard rules" claim "the app never moves, renames or deletes gallery media" lacks the qualifier that explicit user actions (device delete, vault import, opt-in daily auto-delete) do delete gallery files after verified copies.
- **Proof:** the cited lines vs `npx jest --ci` count and the settingsStore implementation read in full.
- **Impact:** user-facing docs misrepresent behavior (mute resets every cold start; deletions happen on request).
- **Effort:** S · **Status:** PROPOSED (docs change).

### A-12 · Low · CONFIRMED · Accessibility
- **File:** `src/ui/theme.ts:147-154` (ACCENT_PRESETS) consumed app-wide, e.g. `src/features/security/AppLockGate.tsx:842-846` (keyConfirm + white glyph), feed action buttons.
- **Problem:** white-on-accent text/glyph contrast fails WCAG AA on every accent preset: red 3.48, purple 3.96, blue 3.68, green **2.54**, amber **2.15**, pink 3.53 (computed relative-luminance ratios; AA needs 4.5:1 text / 3:1 large text & UI components). Green and amber fail even the 3:1 floor.
- **Proof:** the computation above (sRGB→linear luminance per WCAG 2.x definition), run against the exact preset hexes from `theme.ts`.
- **Impact:** low-vision users cannot read white text on amber/green filled buttons; carried over from the 2026-11-19 audit (open item, now re-verified by computation).
- **Fix:** darken the preset fills or switch filled-button text to near-black on light accents; needs a design pass → not auto-applied.
- **Effort:** M · **Status:** PROPOSED (needs approval).

### A-13 · Info · CONFIRMED · Layering (cosmetic)
- **File:** `src/domain/userFolders.ts:14` — `import type { IconName } from '@/ui/Icon'`
- **Problem:** the one remaining domain→ui edge. It is **type-only** (erased at runtime; `satisfies readonly IconName[]` just constrains the icon id list), so domain purity at runtime holds.
- **Proof:** `node scripts/audit/part1-arch.mjs` → `domain -> ui: domain/userFolders.ts imports ui/Icon.tsx` + the import statement itself.
- **Fix (suggestion only):** move the icon-id union into a domain-owned type or generate it from `ui/Icon` via a `.d.ts`. 
- **Effort:** S · **Status:** PROPOSED.

### A-14 · Info · CONFIRMED · Import graph
- **File:** `src/features/feed/PowerGestureLayer.tsx:25` ↔ `src/features/feed/FeedList.tsx:13`
- **Problem:** a type-only back edge (`import type { PlayerRegistry }`) closes a cycle with the value import in the other direction. No runtime cycle (type imports are erased); Metro never loads them circularly.
- **Proof:** arch tool output + the two import lines.
- **Fix (suggestion only):** extract `PlayerRegistry` into its own module if the graph should be acyclic even on paper.
- **Effort:** S · **Status:** no action needed (recorded).

### A-15 · Info · CONFIRMED · Auth surface (design observation)
- **File:** `src/app/vault/[kind].tsx:10-14`, `src/app/hidden.tsx:57-69`
- **Problem/observation:** the hidden folder enforces its password on focus (bounces unauthorized sessions — deep-link safe), but the vault screens (`myreels://vault/images|files`) render with no additional in-app gate; their protection is the app lock (root overlay above all routes), the app-private sandbox, and AES-256-GCM at rest. This matches the documented model (the vault is a private area, not a password-gated one), so it is recorded as a design fact, not a vulnerability.
- **Proof:** both files read; `useHiddenAccess` read; `AppLockGate` root placement verified in `_layout.tsx:368`.
- **Status:** recorded (no action).

### A-16 · Info · CONFIRMED · Lockout persistence (documented tradeoff)
- **File:** `src/state/settingsStore.ts:211-214, 810-822`
- **Problem/observation:** the HIDDEN-folder password lockout counters are session-only (never persisted), so force-closing the app resets the 5-try/30 s cooldown for that gate. The APP-lock counters ARE persisted (L-08, `:1082` fire-and-forget persist + `:534-537` hydrate restore). Defense against offline brute force of the hidden password rests on PBKDF2-20k + the 6-char minimum (H-13), which the docs already argue honestly.
- **Proof:** lines cited; `registerHiddenPwFailure` has no persist call while `registerAppLockFailure` does.
- **Status:** recorded (matches prior audits' accepted tradeoff; changing it is a product decision).

### A-17 · Info · CONFIRMED · CI hygiene
- **File:** `.github/workflows/eas-build.yml`, `.github/workflows/transfer-credentials.yml`
- **Observations (all verified by reading both files in full):**
  - Third-party actions pinned by **tag, not SHA** (`actions/checkout@v4`, `setup-node@v4`, `setup-java@v4`, `expo/expo-github-action@v8`, `upload-artifact@v4`) — tag-repointing is a (low) supply-chain risk.
  - `permissions: contents: write` on eas-build.yml — required by the release-upload step; appropriately narrow otherwise.
  - Secrets only via `${{ secrets.* }}`; nothing echoed; the dedup guard uses `github.token` for a read-only API call.
  - Triggers: eas-build runs on push to `main` (paths-filtered), monthly schedule, and manual dispatch; transfer-credentials is manual-only. **A push to `audit/*` triggers nothing** (verified before the final push of this branch).
- **Fix (suggestion only):** pin actions by commit SHA.
- **Effort:** S · **Status:** PROPOSED.

### A-18 · Info · CONFIRMED · React-hooks warnings (documented deviations)
- **File:** `eslint.config.js:12-19` + warning sites
- **Observation:** 42 `react-hooks/refs` + 11 `set-state-in-effect` + 10 `immutability` warnings come from the compiler-powered rules deliberately downgraded with an in-file justification (imperative RN patterns: Animated refs, registry mutation, layout-driven state). 6 `exhaustive-deps` warnings on `selection.*` property deps were reviewed: the deps are primitives/stable functions — no stale closure found (the one real stale-dep risk is A-01). 23 further warnings are test-file idioms (require-after-mock, `Array<T>` style).
- **Status:** recorded (no action).

### Retracted during the audit (honesty note)
- **R-01:** a garbled diagnostic prefix in `src/services/mediaSync.ts:300,305` (displayed as ``ediaSync]``) was suspected and chased, then **disproven**: `python3` boolean checks + a passing strict-regex jest guard + `git log -S "'ediaSync]"` (empty) prove the file always contained the correct bracketed tag. The mangling existed only in the audit channel's *output rendering* (see Assumption A-1). The added tag-format guard test was kept (it protects the diagnostic contract); the production file was never modified (`git status` clean for it at all times). No claim against the code stands.

---

## Phase 3 — state/transition tables (extracted from the code read)

**App lock (boot/resume):**
| State | Event | Transition | Guard |
|---|---|---|---|
| unlocked | boot with lock enabled + method set | → locked | `_layout.tsx:116` (`appLockEnabled && appLockMethod != null`) |
| unlocked | app backgrounds | record `backgroundedAt`; relock hidden session | `AppLockGate.tsx:80-92` (suppressed during system dialogs) |
| backgrounded | app active again | → locked iff timeout elapsed | `lockLogic.ts:11-23` + `AppLockGate.tsx:96-104` |
| locked | correct secret / biometric | → unlocked; reset failure counters | `AppLockGate.tsx:339-344` etc. |
| locked | wrong secret ×5 | → cooldown 30 s (counters persisted; survive force-close) | `settingsStore.ts:1074-1084` |
| locked | corrupt/missing secret row at hydrate | → fail OPEN (lock disabled + logged) | `settingsStore.ts:510-531` (L-05) |

**Sync (mediaSync.ts):** `idle → syncing → (ok|failed) → idle`, with `followUpRequested` coalescing exactly one queued re-run (`:284-322`); focus-triggered runs throttled to 30 s unless a media-change event is pending (`:341-356`).

**Hide / app-only move engine (libraryStore.moveVideosToArea):** per row `gallery --copy+verify+flip--> private(journaled)` then ONE batch delete; survivors roll back exactly their own copies (`:499-549`); process death mid-dialog is healed at boot by the journal (`deleteRecovery.ts:102-169`, ordering per H-07 `vaultMigration.ts:75-88`).

**Vault import (mediaVault.importPhotosToVault):** copy+verify each → one guarded batch delete → survivors' copies roll back, kept copies count as imported (`:423-455`); export decrypts to a swept temp dir (`vaultCrypto.ts:496-535`).

Invariants for the three most critical data/store modules are now **property-tested** (`src/__tests__/part1Invariants.test.ts`, 18 tests): planSync bucket partition/uniqueness/ambiguity rules, folder+pseudo counts vs brute force, user-folder position allocation and usable-filter exactness.

## Phase 5 — threat model (summary)

- **Assets:** gallery video library metadata (SQLite), watch/like/comment history, hidden-folder password hashes, app-lock secret rows, the vault's AES-256 master key (Android Keystore via expo-secure-store), encrypted vault files, decrypted display/temp caches.
- **Attackers & boundaries:** (1) another app / the gallery — outside the app sandbox (OS boundary; vault invisible); (2) a person holding the unlocked device — the lock gate + FLAG_SECURE + background wipes address them (counters persisted); (3) someone with a copy of the app data dir (root/ADB) — `allowBackup=false` (app.json:17) blocks backups; at-rest AES-256-GCM (vaultCrypto) addresses file extraction; SQLite rows hold no plaintext secrets (proven by the new hygiene suite); (4) a malicious deep link — routes are gated (hidden bounces; lock overlay covers all routes; unknown ids bounce in settings/[group]); (5) a network attacker — the app makes no network requests at all (grep-verified previously, unchanged).
- **Crypto review (line-by-line, re-read):** fresh 12-byte random nonce per seal (`vaultCrypto.ts:118`), AEAD tag verified on decrypt (`:140`), 512-seal nonce-uniqueness proof test in place, constant-time comparisons for secret rows (`hiddenFolder.ts:69-78`), PBKDF2-20k with per-row iteration counts and transparent upgrades/downgrades, master key created once under a shared in-flight promise with retry-on-failure (H-01 verified `:94-101`), wrong-length stored key regenerates with a diagnostic trail (`:75-82`), plaintext caches wiped on background/lock/boot (H-04/H-08/H-10 verified).
- **Not verified (needs a device/account):** biometric prompt behavior on real hardware, Android 13+ system dialog flows, FLAG_SECURE effect in the app switcher, actual MediaStore delete-survivor shapes on OEM builds, PiP on Android 8-11, and the production bundle/Hermes behavior — all mock-bound in tests by design.

## Assumptions

- **A-1 (channel artifact — important for Part 2):** this audit environment's *output rendering* strips ANSI-CSI-looking sequences (left bracket + params + a final letter), so bracketed words can *display* truncated (e.g. `[mediaSync]` shown as `ediaSync]`). All input channels (Write/Edit/Bash) were proven byte-safe during this session. Consequence: every bracket-sensitive observation was re-verified with boolean programmatic checks before being believed; R-01 documents the one false lead this produced. Part 2 must keep using boolean checks for bracketed strings.
- **A-2:** "audit/<date>" branch name uses the session date 2026-11-21 (a prior `audit/2026-11-20` exists on the remote; no collision).
- **A-3:** prior reports were archived under `docs/audit-history/` rather than deleted (git history also preserves them); `CLEANUP_REPORT.md` (Task B record) was left untouched.
- **A-4:** `npm audit fix` was not run (lockfile churn through the EAS build chain without device verification exceeds the auto-fix policy).

## Auto-fixes applied (one logical commit each)

| Commit | Files | Reason |
|---|---|---|
| `c230302` | `src/__tests__/part1Invariants.test.ts`, `src/__tests__/syncFailure.test.ts`, `scripts/audit/part1-arch.mjs` | New randomized invariant suite (18 tests) + diagnostic-tag guard + layer/cycle/export evidence tool. |
| `1fce0d9` | `src/__tests__/part1SecretHygiene.test.ts`, `scripts/audit/part1-migration-replay.mjs`, `src/__tests__/dbRetry.test.ts` | Secret-hygiene suite (5 tests) + every-historical-version migration replay + stale eslint-disable directive replaced with the correct rule name (lint 93→91). |

No production file was modified by this audit (the only source-tree changes are new tests, one test-file comment/directive fix, and audit tooling under `scripts/audit/`).

## New tests and their purpose

1. `part1Invariants.test.ts` (18): randomized/property proofs that planSync partitions scans without double-consumption or ambiguous relinks; that folder/pseudo/badge counts equal brute-force recounts under the visibility rule; that user-folder positions never repeat and the usable filter is exact; that folder-name sanitization and id minting hold their contracts.
2. `part1SecretHygiene.test.ts` (5): the real settingsStore secret flows never persist or log a plaintext secret (opaque digest mock); row formats are `pin1$`/`v2$`; correct secrets still verify; wrong attempts leak nothing.
3. `syncFailure.test.ts` (+1): the shareable diagnostic entry carries the exact bracketed mediaSync tag (guards the F18 empty-library diagnostic contract against future refactors).

## Part 1 Handoff (what Part 2 must continue)

**Covered here:** Phases 0–5 executed to the depth described above; the 10 highest-risk files (crypto, deletes, migrations, locks, boot, sync, settings) read line by line; all fixes from the prior audits re-verified where touched; 24 new tests + 2 evidence tools added; baseline and after-state captured.

**Not yet done / left for Part 2:**
1. **Feature/UI deep-dive not completed:** `features/feed/*` (VideoItem 812 LOC, FeedScreen 715, PowerGestureLayer 737), `features/vault/VaultScreen.tsx` (1251 LOC), `features/settings/*`, `features/folders/*`, `app/(tabs)/*`, `ui/*` beyond Toast — covered only by tools + targeted reads this pass. Part 2 should read the feed player lifecycle (VideoItem + useWatchTracker + playerRegistry), the vault viewer pager, and the folders screens line by line.
2. **Remaining domain modules** (~35 files: seekGestures, gestureGates, pip, feedOrder, likeRules, seenRules, visibility, timestamp, filename, leakScan, relink, arabicPlural, iconStyle, fontFamily, displayName, aspectFit, imageZoom, autoAdvance, playbackBuffer, playbackRate, photoPager, resume, resumeAudio, search, videoSort, watchStats, watchGestures, decryptedCache, verifyWatchdog, toError, folderMapping, mediaVault, lockMethods, gestureOverlay) — tool-covered and several read via their tests, but not line-by-line this pass.
3. **Fault-injection beyond the existing suites:** the repo already tests partial deletes, recovery, and purge paths; Part 2 could add mid-write kills for the vault seal path (temp-file leftovers are swept, but a proof test would pin it).
4. **Unicode/RTL edge batteries** (combining marks, mixed-script filenames) for filename sanitization and search normalization.
5. **Performance re-benchmarks** at 1x/10x/100x (`scripts/audit/bench.mjs`) — not re-run this pass.
6. The PROPOSED items above (A-01, A-02, A-03, A-04, A-12, A-13, A-17) await the owner's decisions.

**Ledger state:** see `AUDIT_PROGRESS.md` — READ-FULL 36 files (14%), SKIMMED 9 (3%), TOOL-ONLY the rest (83%), with every command logged.
