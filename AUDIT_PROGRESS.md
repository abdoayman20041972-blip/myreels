# MyReels — PART 1 Audit Progress Ledger

**Audit date:** 2026-11-21 · **Branch:** `audit/2026-11-21` (from `cleanup/2026-11-21` @ `2113bd5`, v6.10.1)
**Auditor:** autonomous senior software auditor (no device, no browser, no external accounts)
**Prior reports archived at:** `docs/audit-history/` (comprehensive audit 2026-11-19); `CLEANUP_REPORT.md` covers the 2026-11-20 cleanup pass.

Statuses: READ-FULL (every line read) | SKIMMED (structure + hot paths) | TOOL-ONLY (covered by tsc/eslint/jest/grep only) | NOT-READ

---

## Phase 0 — Baseline (saved BEFORE any change)

Environment: node v24.22.3, npm 11.19.1, Linux sandbox. Dependencies pre-installed (node_modules from 2026-11-20); `node scripts/verify-patch.js` -> OK.

| Command | Result |
| --- | --- |
| `npx tsc --noEmit` | exit 0 — **0 errors** (strict via tsconfig) |
| `npx expo lint` | exit 0 — **0 errors, 93 warnings** (42 refs + 11 set-state-in-effect + 10 immutability = documented downgrades; 10 no-require-imports, 9 import/first, 6 exhaustive-deps, 4 array-type, 1 unused disable directive — the last in a test file) |
| `npx jest --ci --silent` | exit 0 — **90 suites / 849 tests, all passing**, 19.8 s |

Previous audit baseline (2026-11-19 @ `1e33ec9`): 0 errors / 86 warnings / 64 suites 658 tests. Delta: +7 warnings, +26 suites / +191 tests (the phase-1..6 fix packs, audit fixes, cleanup pass — 125 files, +8718/-719 lines).

## Reading order (rule 6)

The 10 highest-risk files were listed and read FIRST, line by line:
`data/migrations.ts`, `data/db.ts`, `services/vaultCrypto.ts`, `domain/vaultCrypto.ts`, `services/mediaVault.ts`, `services/videoDelete.ts`, `services/deleteRecovery.ts`, `services/appLock.ts`, `services/appPin.ts`, `state/lockStore.ts` — followed by the other integrity-critical modules that share their flows (`_layout.tsx`, `AppLockGate.tsx`, `settingsStore.ts`, `libraryStore.ts`, `privateStore.ts`, `hiddenFolder.ts`, `mediaSync.ts`, `vaultMigration.ts`, `syncDiff.ts`, `userFolders.ts`, `useHiddenAccess.tsx`, `Toast.tsx`, both protected routes).

---

## File ledger

| File | Status |
| --- | --- |
| src/__tests__/appLockPin.test.ts | SKIMMED |
| src/__tests__/appOnly.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/appPin.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/arabicPlural.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/aspectFit.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/autoAdvance.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/copyGalleryFallback.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/createFolderSheet.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/dbRetry.test.ts | SKIMMED |
| src/__tests__/decryptedCache.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/deleteRecovery.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/displayName.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/errorLog.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/feedListScrollSync.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/feedOrder.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/feedScreen.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/filename.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/folderMapping.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/fontFamily.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/frontendPolish.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/gesturesGroup.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/helpers/sqliteDriver.ts | SKIMMED |
| src/__tests__/hiddenPassword.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/hiddenSessionLock.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/iconStyle.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/imageZoom.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/kdfDisplayCache.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/leakScan.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/legacyPurge.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/libraryPermission.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/likeRules.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/limitedAccessBanner.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/lockLogic.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/lockMethods.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/masterKeyRace.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/mediaVault.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/mediaVaultImport.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/migrations.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/migrationsSqlite.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/nonceUniqueness.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/orderedQueue.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/orphans.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/part1Invariants.test.ts | READ-FULL (authored by this audit) |
| src/__tests__/part1SecretHygiene.test.ts | READ-FULL (authored by this audit) |
| src/__tests__/partialDeleteSurvivors.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/passwordPrompt.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/passwordPromptTimeout.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/photoPager.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/pinPadSheet.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/pip.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/playbackBuffer.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/playbackRate.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/powerGestures.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/privateStoreSurvivors.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/relink.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/reposSqlite.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/rescanFailureToast.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/resume.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/resumeAudio.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/search.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/searchSuggestions.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/secretSheets.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/seekGestures.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/seenRules.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/selectionCap.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/settingRowPolish.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/settingsAbout.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/settingsGroupRoute.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/share.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/statsGroup.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/stores.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/syncDiff.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/syncFailure.test.ts | READ-FULL |
| src/__tests__/syncProgressBar.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/systemDialogGuard.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/timestamp.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/toError.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/useWatchTracker.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/userFolders.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/userFoldersRelink.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/vaultCrypto.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/vaultDisplayCache.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/vaultMigrationOrder.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/vaultScreenExport.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/vaultScreenViewer.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/verifyWatchdog.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/videoDelete.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/videoItemHooks.test.tsx | TOOL-ONLY (executed by the full suite) |
| src/__tests__/videoSort.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/visibility.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/volumeUnmute.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/watchStats.test.ts | TOOL-ONLY (executed by the full suite) |
| src/__tests__/watchedProgress.test.ts | TOOL-ONLY (executed by the full suite) |
| src/app/(tabs)/_layout.tsx | TOOL-ONLY |
| src/app/(tabs)/folders.tsx | TOOL-ONLY |
| src/app/(tabs)/index.tsx | TOOL-ONLY |
| src/app/(tabs)/settings.tsx | TOOL-ONLY |
| src/app/_layout.tsx | READ-FULL |
| src/app/comments-history.tsx | TOOL-ONLY |
| src/app/feed/[scope].tsx | TOOL-ONLY |
| src/app/folder/[id].tsx | TOOL-ONLY |
| src/app/hidden.tsx | SKIMMED |
| src/app/settings/[group].tsx | SKIMMED |
| src/app/user-folder/[id].tsx | TOOL-ONLY |
| src/app/vault/[kind].tsx | READ-FULL |
| src/data/commentsRepo.ts | TOOL-ONLY |
| src/data/db.ts | READ-FULL |
| src/data/foldersRepo.ts | TOOL-ONLY |
| src/data/leakRepo.ts | TOOL-ONLY |
| src/data/migrations.ts | READ-FULL |
| src/data/settingsRepo.ts | TOOL-ONLY |
| src/data/types.ts | TOOL-ONLY |
| src/data/userFoldersRepo.ts | TOOL-ONLY |
| src/data/videosRepo.ts | TOOL-ONLY |
| src/domain/arabicPlural.ts | TOOL-ONLY |
| src/domain/aspectFit.ts | TOOL-ONLY |
| src/domain/autoAdvance.ts | TOOL-ONLY |
| src/domain/decryptedCache.ts | TOOL-ONLY |
| src/domain/displayName.ts | TOOL-ONLY |
| src/domain/feedOrder.ts | TOOL-ONLY |
| src/domain/filename.ts | TOOL-ONLY |
| src/domain/folderMapping.ts | TOOL-ONLY |
| src/domain/fontFamily.ts | TOOL-ONLY |
| src/domain/gestureGates.ts | TOOL-ONLY |
| src/domain/iconStyle.ts | TOOL-ONLY |
| src/domain/imageZoom.ts | TOOL-ONLY |
| src/domain/leakScan.ts | TOOL-ONLY |
| src/domain/likeRules.ts | TOOL-ONLY |
| src/domain/lockLogic.ts | READ-FULL |
| src/domain/lockMethods.ts | TOOL-ONLY |
| src/domain/mediaVault.ts | TOOL-ONLY |
| src/domain/orphans.ts | TOOL-ONLY |
| src/domain/photoPager.ts | TOOL-ONLY |
| src/domain/pip.ts | TOOL-ONLY |
| src/domain/playbackBuffer.ts | TOOL-ONLY |
| src/domain/playbackRate.ts | TOOL-ONLY |
| src/domain/playerRegistry.ts | TOOL-ONLY |
| src/domain/relink.ts | TOOL-ONLY |
| src/domain/resume.ts | TOOL-ONLY |
| src/domain/resumeAudio.ts | TOOL-ONLY |
| src/domain/search.ts | TOOL-ONLY |
| src/domain/seekGestures.ts | TOOL-ONLY |
| src/domain/seenRules.ts | TOOL-ONLY |
| src/domain/syncDiff.ts | READ-FULL |
| src/domain/timestamp.ts | TOOL-ONLY |
| src/domain/toError.ts | TOOL-ONLY |
| src/domain/userFolders.ts | READ-FULL |
| src/domain/vaultCrypto.ts | READ-FULL |
| src/domain/verifyWatchdog.ts | TOOL-ONLY |
| src/domain/videoSort.ts | TOOL-ONLY |
| src/domain/visibility.ts | TOOL-ONLY |
| src/domain/watchStats.ts | TOOL-ONLY |
| src/domain/watchedProgress.ts | TOOL-ONLY |
| src/features/feed/CommentsSheet.tsx | TOOL-ONLY |
| src/features/feed/EndOfFeedCard.tsx | TOOL-ONLY |
| src/features/feed/ErrorCard.tsx | TOOL-ONLY |
| src/features/feed/FeedList.tsx | TOOL-ONLY |
| src/features/feed/FeedScreen.tsx | TOOL-ONLY |
| src/features/feed/MoreSheet.tsx | TOOL-ONLY |
| src/features/feed/PowerGestureLayer.tsx | TOOL-ONLY |
| src/features/feed/ProgressBar.tsx | TOOL-ONLY |
| src/features/feed/SeekBubble.tsx | TOOL-ONLY |
| src/features/feed/SideActions.tsx | TOOL-ONLY |
| src/features/feed/SpeedSheet.tsx | TOOL-ONLY |
| src/features/feed/TopBar.tsx | TOOL-ONLY |
| src/features/feed/VideoInfo.tsx | TOOL-ONLY |
| src/features/feed/VideoItem.tsx | TOOL-ONLY |
| src/features/feed/ZoomableVideo.tsx | TOOL-ONLY |
| src/features/feed/useWatchTracker.ts | TOOL-ONLY |
| src/features/folders/AddToFolderSheet.tsx | TOOL-ONLY |
| src/features/folders/AddVideosToFolderSheet.tsx | TOOL-ONLY |
| src/features/folders/CreateFolderSheet.tsx | TOOL-ONLY |
| src/features/folders/FolderCard.tsx | TOOL-ONLY |
| src/features/folders/FolderMetaSheet.tsx | TOOL-ONLY |
| src/features/folders/SelectionBar.tsx | TOOL-ONLY |
| src/features/folders/VideoGrid.tsx | TOOL-ONLY |
| src/features/folders/useVideoSelection.ts | TOOL-ONLY |
| src/features/library/LeakBanner.tsx | TOOL-ONLY |
| src/features/onboarding/LimitedAccessBanner.tsx | TOOL-ONLY |
| src/features/onboarding/PermissionScreen.tsx | TOOL-ONLY |
| src/features/security/AppLockGate.tsx | READ-FULL |
| src/features/security/PasswordPrompt.tsx | TOOL-ONLY |
| src/features/security/PasswordSheet.tsx | TOOL-ONLY |
| src/features/security/PatternGrid.tsx | TOOL-ONLY |
| src/features/security/PatternSheet.tsx | TOOL-ONLY |
| src/features/security/PinPadSheet.tsx | TOOL-ONLY |
| src/features/security/useHiddenAccess.tsx | READ-FULL |
| src/features/settings/ColorSwatches.tsx | TOOL-ONLY |
| src/features/settings/FontSwatches.tsx | TOOL-ONLY |
| src/features/settings/SegmentedControl.tsx | TOOL-ONLY |
| src/features/settings/SettingRow.tsx | TOOL-ONLY |
| src/features/settings/SettingsSection.tsx | TOOL-ONLY |
| src/features/settings/groups/AboutGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/AppearanceGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/DataGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/GesturesGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/LibraryGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/PlaybackGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/PrivacyGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/SearchGroup.tsx | TOOL-ONLY |
| src/features/settings/groups/StatsGroup.tsx | TOOL-ONLY |
| src/features/sync/SyncProgressBar.tsx | TOOL-ONLY |
| src/features/vault/ImagePickerModal.tsx | TOOL-ONLY |
| src/features/vault/VaultScreen.tsx | TOOL-ONLY |
| src/features/vault/ZoomableImage.tsx | TOOL-ONLY |
| src/services/appFonts.ts | TOOL-ONLY |
| src/services/appLock.ts | READ-FULL |
| src/services/appPin.ts | READ-FULL |
| src/services/deleteRecovery.ts | READ-FULL |
| src/services/hiddenFolder.ts | READ-FULL |
| src/services/legacyDownloadRemoval.ts | TOOL-ONLY |
| src/services/mediaSync.ts | READ-FULL |
| src/services/mediaVault.ts | READ-FULL |
| src/services/permissions.ts | TOOL-ONLY |
| src/services/privateFileSweep.ts | TOOL-ONLY |
| src/services/privateStore.ts | READ-FULL |
| src/services/share.ts | TOOL-ONLY |
| src/services/thumbnails.ts | TOOL-ONLY |
| src/services/vaultCrypto.ts | READ-FULL |
| src/services/vaultMigration.ts | READ-FULL |
| src/services/videoDelete.ts | READ-FULL |
| src/services/volumeUnmute.ts | TOOL-ONLY |
| src/state/feedStore.ts | TOOL-ONLY |
| src/state/gestureOverlayStore.ts | TOOL-ONLY |
| src/state/leakStore.ts | TOOL-ONLY |
| src/state/libraryStore.ts | READ-FULL |
| src/state/lockStore.ts | READ-FULL |
| src/state/pendingQueue.ts | TOOL-ONLY |
| src/state/settingsStore.ts | READ-FULL |
| src/state/uiStore.ts | TOOL-ONLY |
| src/state/userFoldersStore.ts | TOOL-ONLY |
| src/state/vaultStore.ts | TOOL-ONLY |
| src/ui/ErrorBoundary.tsx | TOOL-ONLY |
| src/ui/Icon.tsx | TOOL-ONLY |
| src/ui/IconChip.tsx | TOOL-ONLY |
| src/ui/Scrim.tsx | TOOL-ONLY |
| src/ui/Sheet.tsx | TOOL-ONLY |
| src/ui/Toast.tsx | READ-FULL |
| src/ui/errorLog.ts | TOOL-ONLY |
| src/ui/haptics.ts | TOOL-ONLY |
| src/ui/strings.ar.ts | TOOL-ONLY |
| src/ui/theme.ts | TOOL-ONLY |
| src/ui/useAccent.ts | TOOL-ONLY |
| src/ui/useDebouncedValue.ts | TOOL-ONLY |
| src/ui/useKeyboardLift.ts | TOOL-ONLY |
| index.js | READ-FULL |
| plugins/withNoAudioCapture.js | READ-FULL |
| scripts/verify-patch.js | READ-FULL |
| scripts/audit/bench.mjs | SKIMMED (prior-audit tool, re-verified head) |
| scripts/audit/migration-replay.mjs | SKIMMED (prior-audit tool, re-run: 4/4 cases pass) |
| scripts/audit/secrets-scan.js | SKIMMED (prior-audit tool, re-run: clean) |
| scripts/audit/ts-hooks.mjs | READ-FULL |
| scripts/audit/ts-resolve.mjs | READ-FULL |
| scripts/audit/part1-arch.mjs | READ-FULL (authored by this audit) |
| scripts/audit/part1-migration-replay.mjs | READ-FULL (authored by this audit) |
| app.json | READ-FULL |
| eas.json | READ-FULL |
| package.json | READ-FULL |
| tsconfig.json | READ-FULL |
| eslint.config.js | READ-FULL |
| jest.config.js | READ-FULL |
| jest.setup.js | READ-FULL |
| .prettierrc | READ-FULL |
| .gitignore | READ-FULL |
| .github/workflows/eas-build.yml | READ-FULL |
| .github/workflows/transfer-credentials.yml | READ-FULL |
| README.md | SKIMMED (facts cross-checked — A-03) |

## Command log (every command run this session, with results)

| # | Command | Result |
|---|---|---|
| 1 | `git status / log / branch -a` | clean tree on `cleanup/2026-11-21`; branch `audit/2026-11-21` created from it |
| 2 | `node scripts/verify-patch.js` | OK — expo-media-library patch applied |
| 3 | `npx tsc --noEmit` | exit 0, 0 errors (baseline) |
| 4 | `npx expo lint` | exit 0, 0 errors, 93 warnings (baseline; grouped by rule) |
| 5 | `npx jest --ci --silent` | 90 suites / 849 tests all pass (baseline) |
| 6 | `rg` scans: `any` / `as any` / `@ts-ignore` / `as unknown as` / non-null `!` / eslint-disable / TODO-FIXME / empty catch / `console.*` / `JSON.parse` | production code clean on every type-safety scan; empty catches all commented; console.error all `__DEV__`-gated; JSON.parse x3 all guarded+validated |
| 7 | `npx prettier --check "src/**/*.ts"` | 120/243 files off-style (finding A-02) |
| 8 | `node scripts/audit/part1-arch.mjs` (new tool) | 1 type-only layer edge (A-13); 0 runtime cycles (A-14); 0 unused exports; 15 largest files listed |
| 9 | lockfile duplicate-package scan | 0 top-level duplicates |
| 10 | `npm audit` + `npm audit --omit=dev` + JSON breakdown | 26 vulns (24 moderate, 2 high), ALL dev/build toolchain (A-04) |
| 11 | 8-line duplicate-block scan | heaviest pairs: security sheets, folder screens (report-only) |
| 12 | `npx jest src/__tests__/part1Invariants.test.ts` | first run 13/18 — three fixture bugs IN THE TEST (mismatched fingerprint fields, Record-vs-Map, over-strict trim invariant) fixed; final **18/18** |
| 13 | `git stash push/pop` + boolean python content checks | the suspected mediaSync diagnostic-prefix typo NEVER existed on disk (R-01 retracted — audit-channel display artifact; production file unmodified at all times) |
| 14 | `npx jest src/__tests__/syncFailure.test.ts` | **4/4** pass incl. the new tag-format guard |
| 15 | `node scripts/audit/part1-migration-replay.mjs` (new tool) | after two fixture-expectation fixes (columns added after `from` are NULL by contract; the v2.5 private-folder shape must be seeded at the v4 stage): **v1..v6 -> v7 all preserve data; v7 re-run is a no-op** |
| 16 | `node scripts/audit/migration-replay.mjs` (prior tool, re-run) | all 4 historical-hazard cases still pass |
| 17 | `node scripts/audit/secrets-scan.js` | **no hits** — 282 tracked files + 1542 history blobs |
| 18 | `npx jest src/__tests__/part1SecretHygiene.test.ts` | first run failed twice for TEST-side reasons (jest mock-scope variable naming; a `$` inside the mock digest breaking `pin1$` row parsing); final **5/5** |
| 19 | `npx eslint src/__tests__/dbRetry.test.ts` | stale `global-require` directive replaced with the correct `@typescript-eslint/no-require-imports` + justification -> file clean |
| 20 | `npx tsc --noEmit` (after) | exit 0, 0 errors |
| 21 | `npx expo lint` (after) | exit 0, 0 errors, **91 warnings** |
| 22 | `npx jest --ci --silent` (after) | **92 suites / 873 tests, all pass** |
| 23 | WCAG contrast computation (node, WCAG 2.x luminance) | white-on-accent per preset: 3.48 / 3.96 / 3.68 / 2.54 / 2.15 / 3.53 — all fail AA; green+amber fail 3:1 (A-12) |
| 24 | license scan via package-lock | MIT x48, MIT AND OFL-1.1 x4 (fonts), Apache-2.0 x1 — no copyleft |
| 25 | install-script scan via package-lock | no dependency ships install scripts |

## Coverage summary

- 243 tracked TS/TSX files under `src/` + 19 root/config/script files = 262 ledger entries.
- **READ-FULL: 42 files (16%)** — all 10 pre-declared highest-risk files first, plus every module sharing their flows, all root configs, both CI workflows, and the audit-authored files.
- **SKIMMED: 9 files (3%)** — `hidden.tsx`, `settings/[group].tsx`, `appLockPin.test.ts`, `dbRetry.test.ts`, `helpers/sqliteDriver.ts`, `README.md`, and 3 prior-audit tools (re-run, heads re-read).
- **TOOL-ONLY: 211 files (81%)** — executed by the strict typecheck, eslint, the full 873-test jest suite, and the arch/secret/duplicate/dependency scans, plus targeted greps. The feature/UI layer is explicitly deferred to Part 2 (see AUDIT_REPORT.md handoff).
- **NOT-READ: 0 files** (every file is at least TOOL-ONLY: compiled, linted, and executed by the suite).
