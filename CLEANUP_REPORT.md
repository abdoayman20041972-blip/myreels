# Cleanup Report — `cleanup/2026-11-21`

**Date:** 2026-11-21 · **Base:** `main` @ `5f07e8e` · **Scope:** behavior-preserving cleanup only (no logic, schema, migration, or crypto changes).

---

## 1. Baseline vs. Final

| Check | Baseline (main @ 5f07e8e) | Final (branch HEAD) | Verdict |
|---|---|---|---|
| `npx tsc --noEmit` (strict, TS 6.0.3) | 0 errors | 0 errors | no regression |
| `npm run lint` (eslint 9 + eslint-config-expo) | 0 errors, **95 warnings** | 0 errors, **93 warnings** | −2 (the only 2 `no-unused-vars` findings, fixed); remaining 93 are pre-existing, deliberately downgraded React-Compiler rules (42 `refs`, 11 `set-state-in-effect`, 10 `immutability`, 10 `no-require-imports`, 9 `import/first`, 6 `exhaustive-deps`, 4 `array-type`) — untouched by design |
| `npx jest --ci` | 89 suites / **844 tests** pass | 90 suites / **849 tests** pass | +1 suite, +5 tests (new `toError.test.ts`), zero regressions |
| `npx expo-doctor` | not run at baseline; at final: **19/20 checks pass** | same | the 1 failed check is the Expo-SDK dependency-drift check (23 packages have newer patch/minor versions, e.g. `expo` 58.0.21 installed vs ~58.0.26 expected). **Pre-existing on main** — this branch does not touch `package.json` / lockfile (verified: `git diff main --stat` touches only `src/**`). Fixing versions is a dependency change, out of cleanup scope; see §9 |
| `npx expo config --type public` | — | exit 0, resolves `name 'My Reels'`, `slug 'my-reels-'`, `version '6.10.1'` | OK |
| Dead-code tools (report-only) | ts-prune: 23 lines · depcheck: see §5 · knip: **crashed** | ts-prune: 15 lines (all justified, see below) · depcheck: identical | knip 5.x fails in this sandbox with `RangeError: Array buffer allocation failed` inside `oxc-parser` (environment memory limit, not a project issue). Coverage substituted with ts-prune + depcheck + a custom import-graph scan |

ts-prune final remainder, each verified as intentional: 12 `default`-export flags on `src/app/**` routes (expo-router file convention — protected), `HOLD_MIN_DURATION_MS` / `TAP_MAX_DURATION_MS` (read by `powerGestures.test.tsx` as timing-contract observation points), and `userFolders.ts:34` (ts-prune misparse of `as const satisfies readonly IconName[]`; the actual export `USER_FOLDER_ICONS` is used).

## 2. Deleted code (per change, with evidence)

**No files were deleted.** A full import-graph scan (script: `cleanup_refscan.js`, outside the repo) over all 241 `src/**/*.{ts,tsx}` production files found **zero orphan modules and zero test-only modules** — every production file is reachable from `src/app/**` routes or `index.js`. Previous dead-code sweeps in the project history (e.g. v5.2 "dead-code sweep") already removed the retired downloads stack (`services/downloader.ts`, `hlsDownload.ts`, `net.ts`, `domain/cobalt.ts`, `hls.ts`, `videoUrl.ts` no longer exist).

Dead **exports** removed in commit `4f39bc6`:

| Symbol | Evidence of being unreferenced |
|---|---|
| `videosRepo.insertPrivateVideo` + its `PrivateInsert` type | ts-prune flag; repo-wide grep: only 3 `jest.mock` factory entries listed it, **zero production callers** (the link-downloads feature was removed in v6.0 — see the `purgeLegacyDownloads` note in `src/app/_layout.tsx`); not present in `app.json`/`eas.json`/`tsconfig` (no `metro.config.js`/`babel.config.js` exist); no dynamic `import()`/`require()` references. The 3 mock entries were removed with the function |
| `privateStore.moveIntoPrivate` | ts-prune flag; grep across the entire repo (incl. tests, configs, strings): definition only, zero references |
| `useAccent.ts` re-export of `ACCENT_PRESETS` | ts-prune flag; all importers of `@/ui/useAccent` pull `useAccent`/`withAlpha` only (real consumers import `ACCENT_PRESETS` from `@/ui/theme` directly). `withAlpha` re-export kept — used by `src/app/(tabs)/_layout.tsx` |
| `appFonts` re-exports `FONT_FAMILY_IDS` / `FontFamilyId` | ts-prune flags; consumers (incl. `fontFamily.test.ts`) import from `domain/fontFamily` directly |
| `mediaSync` `export type { VideoRow }` | ts-prune flag; no file imports `VideoRow` from mediaSync; the type import itself was only for the re-export and was dropped too |
| `SpeedSheet.SPEED_OPTIONS`, `errorLog.ShareErrorLogResult` | un-exported (symbols kept, used in-module) to shrink the public surface |

## 3. Major cleanups by phase

| Phase | Result |
|---|---|
| **1 — unused imports/vars** | 2 unused imports removed (`Image` in `settingsAbout.test.tsx`, `Text` in `videoItemHooks.test.tsx`); 3 unused mock params underscored (`hex`→`_hex` ×2, `uri`→`_uri`) keeping arity/signatures. Evidence: ESLint `no-unused-vars` (the only 2 in baseline) + a `tsc --noUnusedLocals --noUnusedParameters` probe (5 findings total, **all in tests — production code was already clean**). Import-order rule NOT enabled — see §6 |
| **2 — dead code** | 6 dead exports removed (table above); **0** commented-out legacy-code blocks found in `src/` (verified by review of comment blocks; existing comments are explanatory/decision docs and were kept); 0 dead files |
| **3 — debug artifacts** | **0 changes needed**: `console.log/debug/info/warn` count in `src/` = **0**; the 5 `console.error` calls (boot, thumbnails, share, mediaSync, ErrorBoundary) are all inside catch blocks, all `__DEV__`-guarded, and log only error objects + an opaque asset id — never diary content, keys, PINs or tokens. `console.*` in `scripts/` is legitimate CLI output of dev tooling (`verify-patch.js` is the postinstall gate). No `debugger` statements, no debug flags, no test banners. *Transparency note:* an intermediate shell output displayed `'ediaSync] failed'`, suggesting a typo in `mediaSync.ts`; direct file read proved the source is correct (`'[mediaSync] failed'`) — a display artifact, no edit was made |
| **4 — DRY** | 1 utility extracted: `src/domain/toError.ts` replacing **16 inline copies** of `error instanceof Error ? error : new Error(String(error))` across 14 files (+ `mediaSync`'s private identical helper now imports the shared one). Other repetition candidates examined and rejected: `bytesToHex` ×4 (crypto files — see §6), duration/date formatters (`formatClock` vs `formatWatchDuration` vs `formatDateArabic` vs `VaultScreen.formatDate` — semantically distinct outputs, merging would change behavior). No nested-conditional simplifications: none found that were provably identical and test-coverable |
| **5 — TypeScript hygiene** | **0 `any` to replace**: regex scan for `: any`, `as any`, `<any>`, `any[]` over `src/` (prod + tests) finds zero occurrences (only the English word "any" in two comments); strict `tsc` is clean. No `@ts-ignore`/`@ts-expect-error` added (none exist) |
| **6 — naming/structure** | 0 fixes needed: components PascalCase, hooks `useX`, routes kebab-case (expo-router URL convention), tests camelCase `.test.ts(x)` (jest convention), stores export `useXStore` from `*Store.ts` consistently. Proposals in §7 |

## 4. New or changed tests

| Test | Purpose |
|---|---|
| `src/__tests__/toError.test.ts` (new, 5 tests) | Locks the extracted utility: same-reference passthrough for `Error`, subclass preservation (`TypeError`), wrapping semantics for string/object/number/null/undefined, and an **equivalence table** asserting `toError(x)` matches the legacy inline expression (message + constructor) for 8 input kinds — proving the 16 substitutions are behavior-identical |
| 3 mock-factory edits (`orderedQueue`, `stores`, `appOnly` tests) | Removed the `insertPrivateVideo` mock entries alongside the deleted function (mock surface kept in sync with the real module; no assertions touched — the tests were and remain green) |
| Phase-1 param renames in 3 test files | Cosmetic only (`_hex`/`_uri`), no assertion changes |

No test was edited to make it pass; no test was weakened.

## 5. Unused dependencies (LISTED ONLY — not removed, per rules)

| Package | depcheck says | Reality check performed |
|---|---|---|
| `expo-build-properties` (dep) | unused | **False positive** — referenced as a config plugin in `app.json` `expo.plugins` (android `buildArchs`). Must stay |
| `react-test-renderer` (devDep) | unused | Genuinely unreferenced: no import in `src/`, and `@testing-library/react-native@14.1.0` peers on the new `test-renderer@^1.0.0` package (auto-installed at 1.3.1), not on `react-test-renderer`. Leftover from an older RTL major. Safe to remove **in a separate PR** after re-running the suite |
| `prettier` (devDep) | unused | No automated invocation found (eslint flat config has no prettier integration; `.prettierrc` exists for manual `npx prettier` runs). Keep if the team formats manually; otherwise removable in a separate PR |

## 6. Left untouched (deliberate)

1. **`'import/order': 'off'` in `eslint.config.js`** — the requested import-order rule was NOT configured. Reason: the project explicitly disabled it at the foundation commit (`8a0201b`, "M1"). An empirical probe with the exact requested grouping (React/RN → Expo/external → `@/` internal → relative, alphabetized) reports **459 violations across 114 of 241 files** — enabling + `eslint --fix` would mechanically rewrite imports in half the codebase, contradicting a documented project decision and disproportionate to a "safe cleanup" branch. The probe config used: groups `[['builtin','external'],'internal',['parent','sibling','index']]`, `pathGroups` placing `react`/`react-dom`/`react-native` first, `settings['import/internal-regex']: '^@/'`, `newlines-between: never`, `alphabetize asc`. Adopt it in a dedicated PR if desired.
2. **`src/services/vaultCrypto.ts:197`** — keeps its inline error-normalization ternary instead of using the new `toError()` (identical semantics), because the file is a security/crypto implementation and the hard constraints forbid touching crypto files. One-line follow-up for a future non-cleanup PR.
3. **The 93 remaining lint warnings** — pre-existing, deliberately downgraded React-Compiler rules documented in `eslint.config.js` (plus `no-require-imports`/`import/first` in tests, which are the intentional `jest.resetModules()` re-require and mock-then-import patterns; converting them would change test semantics).
4. **`bytesToHex` duplication** (4 copies in `appPin.ts` / `hiddenFolder.ts` + a loop variant in `vaultCrypto.ts`) — all in auth/crypto files; deliberate isolation between secret domains; not merged per the crypto constraint.
5. **`DEVIATIONS.md` reference in `eslint.config.js` comment** — the file was deleted in the project's own history (last touched at `03fe970`); the comment is stale but editing eslint config comments is out of scope for code cleanup; noted here instead.
6. **Dependency version drift** (23 packages, §1) — fixing requires `package.json`/lockfile changes; out of scope. **`test-renderer` peer auto-installation** also means the lockfile carries it without a direct dep entry — untouched.
7. **`scripts/` and `.github/`** — protected; untouched. All root files (`index.js`, `plugins/withNoAudioCapture.js`, `patches/`, audit docs) referenced or protected — untouched.
8. **Formatters not merged** (`formatClock`, `formatWatchDuration`, `formatDateArabic`, `VaultScreen.formatDate`) — different output shapes/orderings/fallbacks; merging would change rendered strings (behavior).

## 7. Suggested moves (PROPOSALS ONLY — nothing was moved)

1. `src/ui/errorLog.ts` → `src/services/errorLog.ts`. It is a diagnostics module (expo-file-system + expo-sharing, zero UI) living in `ui/`. Import impact: ~20 files across `state/`, `services/`, `app/`, `features/` (one-line path change each). Do it in a dedicated mechanical PR with grep-verified import updates.
2. `scripts/make_icon_v36.py`, `scripts/make_icon_v60.py` → `scripts/icons/` subfolder. Zero imports affected (standalone generators); purely organizational.
3. Observation (no action): `domain/X` + `services/X` same-name pairs (`mediaVault`, `vaultCrypto`) are a consistent, intentional pattern (pure logic vs FS/native side effects). Fine as is; if it ever confuses contributors, a `*Fs`/`*Logic` suffix could disambiguate — low value.

## 8. Reverted batches

**None.** All three batches passed typecheck + lint + affected/full tests on the first run and were committed: `1b6383c` (unused imports/vars), `4f39bc6` (dead exports), `0f2ceb6` (toError extraction).

## 9. Not verified (needs device / EAS / account — run these yourself)

1. **On-device smoke test** (no emulator/device available here): install the current APK build pipeline result and check: cold boot with app-lock engaged, RTL layout after `index.js` forceRTL, reels playback + gestures, vault encrypt/decrypt round-trip, share sheet. Commands: `npx expo start` + a device, or push to `main` which triggers the existing `eas-build.yml` (local APK build on the GitHub runner).
2. **Native build** (forbidden in this pass): the project's own command is `eas build --platform android --profile preview --local --non-interactive --output dist/MyReels-v<version>.apk` (as wired in `.github/workflows/eas-build.yml`). Nothing in this branch should affect it — `git diff main --stat` is `src/**`-only — but only a build proves it.
3. **Dependency alignment** (deliberately not run — it modifies `package.json`): `npx expo install --check` currently lists 23 patch/minor mismatches (`expo` ~58.0.26, `expo-router` ~58.0.32, `react-native` 0.88.1, `react-native-safe-area-context` ~5.11.1, …). If you accept the drift fix, run `npx expo install --fix`, then `npm run typecheck && npx jest`.
4. **Optional dependency removals** from §5 (`react-test-renderer`, maybe `prettier`) — separate PR + full suite run.

## 10. CI / push record

- Read as text before pushing: `.github/workflows/eas-build.yml` (triggers: `push` to **`main`** only, monthly schedule, manual dispatch) and `.github/workflows/transfer-credentials.yml` (manual `workflow_dispatch` only; references `.github/scripts/transfer_keystore.py`, also read). **A push to `cleanup/2026-11-21` triggers no workflow** — no build, no EAS, no deploy. No other CI config exists (`.gitlab-ci*`, `Jenkinsfile`, `azure-pipelines*`, `bitrise*`: none tracked).
- Branch: `cleanup/2026-11-21` · Commits: `1b6383c`, `4f39bc6`, `0f2ceb6` + this report · Net diff: 27 files, +98/−93, all under `src/`.
- Secrets: none committed; no user data, keys, PINs or tokens were read or logged during this pass.
