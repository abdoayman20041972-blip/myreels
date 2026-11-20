# MyReels — PART 1 Audit Progress Ledger

**Audit date:** 2026-11-21 · **Branch:** `audit/2026-11-21` (from `cleanup/2026-11-21` @ `2113bd5`, v6.10.1)
**Auditor:** autonomous senior software auditor (no device, no browser, no external accounts)
**Prior reports archived at:** `docs/audit-history/` (comprehensive audit 2026-11-19; `CLEANUP_REPORT.md` covers the 2026-11-20 cleanup pass)

Statuses: READ-FULL (every line read) | SKIMMED (structure + hot paths) | TOOL-ONLY (covered by tsc/eslint/jest/grep only) | NOT-READ

---

## Phase 0 — Baseline (saved BEFORE any change)

Environment: node v24.22.3, npm 11.19.1, Linux sandbox. Dependencies pre-installed (`node_modules` from 2026-11-20, `npm ls` clean); `node scripts/verify-patch.js` → OK (expo-media-library patch applied).

| Command | Result |
| --- | --- |
| `npx tsc --noEmit` | exit 0 — **0 errors** (strict mode on via tsconfig `strict: true`) |
| `npx expo lint` | exit 0 — **0 errors, 93 warnings** (42 react-hooks/refs, 11 set-state-in-effect, 10 immutability — all deliberately downgraded in `eslint.config.js:17-19` with documented justification; 10 no-require-imports, 9 import/first, 6 exhaustive-deps, 4 array-type, 1 unused eslint-disable directive) |
| `npx jest --ci --silent` | exit 0 — **90 suites / 849 tests, all passing**, 19.8 s |

Previous audit's baseline (2026-11-19, @ `1e33ec9`): 0 errors / 86 warnings / 64 suites 658 tests. Delta since: +7 warnings, +26 suites / +191 tests (phase-1..6 fix packs, audit fixes, cleanup pass — 125 files changed, +8718/−719 lines).

## Command log

Appended after every phase; exit codes included. See "Command log" section at the bottom.

---

## File ledger (243 tracked TS/TSX files under `src/` + root configs)

Legend: statuses updated as reading progresses. `+` suffix = also modified/verified by tests.

| File | Status |
| --- | --- |
| src/__tests__/appLockPin.test.ts | TOOL-ONLY |
| src/__tests__/appOnly.test.ts | TOOL-ONLY |
| src/__tests__/appPin.test.ts | TOOL-ONLY |
| src/__tests__/arabicPlural.test.ts | TOOL-ONLY |
| src/__tests__/aspectFit.test.ts | TOOL-ONLY |
| src/__tests__/autoAdvance.test.ts | TOOL-ONLY |
| src/__tests__/copyGalleryFallback.test.ts | TOOL-ONLY |
| src/__tests__/createFolderSheet.test.tsx | TOOL-ONLY |
| src/__tests__/dbRetry.test.ts | TOOL-ONLY |
| src/__tests__/decryptedCache.test.ts | TOOL-ONLY |
| src/__tests__/deleteRecovery.test.ts | TOOL-ONLY |
| src/__tests__/displayName.test.ts | TOOL-ONLY |
| src/__tests__/errorLog.test.ts | TOOL-ONLY |
| src/__tests__/feedListScrollSync.test.tsx | TOOL-ONLY |
| src/__tests__/feedOrder.test.ts | TOOL-ONLY |
| src/__tests__/feedScreen.test.tsx | TOOL-ONLY |
| src/__tests__/filename.test.ts | TOOL-ONLY |
| src/__tests__/folderMapping.test.ts | TOOL-ONLY |
| src/__tests__/fontFamily.test.ts | TOOL-ONLY |
| src/__tests__/frontendPolish.test.tsx | TOOL-ONLY |
| src/__tests__/gesturesGroup.test.tsx | TOOL-ONLY |
| src/__tests__/helpers/sqliteDriver.ts | TOOL-ONLY |
| src/__tests__/hiddenPassword.test.ts | TOOL-ONLY |
| src/__tests__/hiddenSessionLock.test.tsx | TOOL-ONLY |
| src/__tests__/iconStyle.test.ts | TOOL-ONLY |
| src/__tests__/imageZoom.test.ts | TOOL-ONLY |
| src/__tests__/kdfDisplayCache.test.ts | TOOL-ONLY |
| src/__tests__/leakScan.test.ts | TOOL-ONLY |
| src/__tests__/legacyPurge.test.ts | TOOL-ONLY |
| src/__tests__/libraryPermission.test.tsx | TOOL-ONLY |
| src/__tests__/likeRules.test.ts | TOOL-ONLY |
| src/__tests__/limitedAccessBanner.test.tsx | TOOL-ONLY |
| src/__tests__/lockLogic.test.ts | TOOL-ONLY |
| src/__tests__/lockMethods.test.ts | TOOL-ONLY |
| src/__tests__/masterKeyRace.test.ts | TOOL-ONLY |
| src/__tests__/mediaVault.test.ts | TOOL-ONLY |
| src/__tests__/mediaVaultImport.test.ts | TOOL-ONLY |
| src/__tests__/migrations.test.ts | TOOL-ONLY |
| src/__tests__/migrationsSqlite.test.ts | TOOL-ONLY |
| src/__tests__/nonceUniqueness.test.ts | TOOL-ONLY |
| src/__tests__/orderedQueue.test.ts | TOOL-ONLY |
| src/__tests__/orphans.test.ts | TOOL-ONLY |
| src/__tests__/partialDeleteSurvivors.test.ts | TOOL-ONLY |
| src/__tests__/passwordPrompt.test.tsx | TOOL-ONLY |
| src/__tests__/passwordPromptTimeout.test.tsx | TOOL-ONLY |
| src/__tests__/photoPager.test.ts | TOOL-ONLY |
| src/__tests__/pinPadSheet.test.tsx | TOOL-ONLY |
| src/__tests__/pip.test.ts | TOOL-ONLY |
| src/__tests__/playbackBuffer.test.ts | TOOL-ONLY |
| src/__tests__/playbackRate.test.ts | TOOL-ONLY |
| src/__tests__/powerGestures.test.tsx | TOOL-ONLY |
| src/__tests__/privateStoreSurvivors.test.ts | TOOL-ONLY |
| src/__tests__/relink.test.ts | TOOL-ONLY |
| src/__tests__/reposSqlite.test.ts | TOOL-ONLY |
| src/__tests__/rescanFailureToast.test.tsx | TOOL-ONLY |
| src/__tests__/resume.test.ts | TOOL-ONLY |
| src/__tests__/resumeAudio.test.ts | TOOL-ONLY |
| src/__tests__/search.test.ts | TOOL-ONLY |
| src/__tests__/searchSuggestions.test.ts | TOOL-ONLY |
| src/__tests__/secretSheets.test.tsx | TOOL-ONLY |
| src/__tests__/seekGestures.test.ts | TOOL-ONLY |
| src/__tests__/seenRules.test.ts | TOOL-ONLY |
| src/__tests__/selectionCap.test.tsx | TOOL-ONLY |
| src/__tests__/settingRowPolish.test.tsx | TOOL-ONLY |
| src/__tests__/settingsAbout.test.tsx | TOOL-ONLY |
| src/__tests__/settingsGroupRoute.test.tsx | TOOL-ONLY |
| src/__tests__/share.test.ts | TOOL-ONLY |
| src/__tests__/statsGroup.test.tsx | TOOL-ONLY |
| src/__tests__/stores.test.ts | TOOL-ONLY |
| src/__tests__/syncDiff.test.ts | TOOL-ONLY |
| src/__tests__/syncFailure.test.ts | TOOL-ONLY |
| src/__tests__/syncProgressBar.test.tsx | TOOL-ONLY |
| src/__tests__/systemDialogGuard.test.ts | TOOL-ONLY |
| src/__tests__/timestamp.test.ts | TOOL-ONLY |
| src/__tests__/toError.test.ts | TOOL-ONLY |
| src/__tests__/useWatchTracker.test.ts | TOOL-ONLY |
| src/__tests__/userFolders.test.ts | TOOL-ONLY |
| src/__tests__/userFoldersRelink.test.ts | TOOL-ONLY |
| src/__tests__/vaultCrypto.test.ts | TOOL-ONLY |
| src/__tests__/vaultDisplayCache.test.ts | TOOL-ONLY |
| src/__tests__/vaultMigrationOrder.test.ts | TOOL-ONLY |
| src/__tests__/vaultScreenExport.test.tsx | TOOL-ONLY |
| src/__tests__/vaultScreenViewer.test.tsx | TOOL-ONLY |
| src/__tests__/verifyWatchdog.test.ts | TOOL-ONLY |
| src/__tests__/videoDelete.test.ts | TOOL-ONLY |
| src/__tests__/videoItemHooks.test.tsx | TOOL-ONLY |
| src/__tests__/videoSort.test.ts | TOOL-ONLY |
| src/__tests__/visibility.test.ts | TOOL-ONLY |
| src/__tests__/volumeUnmute.test.ts | TOOL-ONLY |
| src/__tests__/watchStats.test.ts | TOOL-ONLY |
| src/__tests__/watchedProgress.test.ts | TOOL-ONLY |
| src/app/(tabs)/_layout.tsx | TOOL-ONLY |
| src/app/(tabs)/folders.tsx | TOOL-ONLY |
| src/app/(tabs)/index.tsx | TOOL-ONLY |
| src/app/(tabs)/settings.tsx | TOOL-ONLY |
| src/app/_layout.tsx | TOOL-ONLY |
| src/app/comments-history.tsx | TOOL-ONLY |
| src/app/feed/[scope].tsx | TOOL-ONLY |
| src/app/folder/[id].tsx | TOOL-ONLY |
| src/app/hidden.tsx | TOOL-ONLY |
| src/app/settings/[group].tsx | TOOL-ONLY |
| src/app/user-folder/[id].tsx | TOOL-ONLY |
| src/app/vault/[kind].tsx | TOOL-ONLY |
| src/data/commentsRepo.ts | TOOL-ONLY |
| src/data/db.ts | TOOL-ONLY |
| src/data/foldersRepo.ts | TOOL-ONLY |
| src/data/leakRepo.ts | TOOL-ONLY |
| src/data/migrations.ts | TOOL-ONLY |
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
| src/domain/lockLogic.ts | TOOL-ONLY |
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
| src/domain/syncDiff.ts | TOOL-ONLY |
| src/domain/timestamp.ts | TOOL-ONLY |
| src/domain/toError.ts | TOOL-ONLY |
| src/domain/userFolders.ts | TOOL-ONLY |
| src/domain/vaultCrypto.ts | TOOL-ONLY |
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
| src/features/security/AppLockGate.tsx | TOOL-ONLY |
| src/features/security/PasswordPrompt.tsx | TOOL-ONLY |
| src/features/security/PasswordSheet.tsx | TOOL-ONLY |
| src/features/security/PatternGrid.tsx | TOOL-ONLY |
| src/features/security/PatternSheet.tsx | TOOL-ONLY |
| src/features/security/PinPadSheet.tsx | TOOL-ONLY |
| src/features/security/useHiddenAccess.tsx | TOOL-ONLY |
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
| src/services/appLock.ts | TOOL-ONLY |
| src/services/appPin.ts | TOOL-ONLY |
| src/services/deleteRecovery.ts | TOOL-ONLY |
| src/services/hiddenFolder.ts | TOOL-ONLY |
| src/services/legacyDownloadRemoval.ts | TOOL-ONLY |
| src/services/mediaSync.ts | TOOL-ONLY |
| src/services/mediaVault.ts | TOOL-ONLY |
| src/services/permissions.ts | TOOL-ONLY |
| src/services/privateFileSweep.ts | TOOL-ONLY |
| src/services/privateStore.ts | TOOL-ONLY |
| src/services/share.ts | TOOL-ONLY |
| src/services/thumbnails.ts | TOOL-ONLY |
| src/services/vaultCrypto.ts | TOOL-ONLY |
| src/services/vaultMigration.ts | TOOL-ONLY |
| src/services/videoDelete.ts | TOOL-ONLY |
| src/services/volumeUnmute.ts | TOOL-ONLY |
| src/state/feedStore.ts | TOOL-ONLY |
| src/state/gestureOverlayStore.ts | TOOL-ONLY |
| src/state/leakStore.ts | TOOL-ONLY |
| src/state/libraryStore.ts | TOOL-ONLY |
| src/state/lockStore.ts | TOOL-ONLY |
| src/state/pendingQueue.ts | TOOL-ONLY |
| src/state/settingsStore.ts | TOOL-ONLY |
| src/state/uiStore.ts | TOOL-ONLY |
| src/state/userFoldersStore.ts | TOOL-ONLY |
| src/state/vaultStore.ts | TOOL-ONLY |
| src/ui/ErrorBoundary.tsx | TOOL-ONLY |
| src/ui/Icon.tsx | TOOL-ONLY |
| src/ui/IconChip.tsx | TOOL-ONLY |
| src/ui/Scrim.tsx | TOOL-ONLY |
| src/ui/Sheet.tsx | TOOL-ONLY |
| src/ui/Toast.tsx | TOOL-ONLY |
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
| scripts/audit/bench.mjs | TOOL-ONLY (authored by prior audit) |
| scripts/audit/migration-replay.mjs | TOOL-ONLY (authored by prior audit) |
| scripts/audit/secrets-scan.js | TOOL-ONLY (authored by prior audit) |
| scripts/audit/ts-hooks.mjs | TOOL-ONLY (authored by prior audit) |
| scripts/audit/ts-resolve.mjs | TOOL-ONLY (authored by prior audit) |
| app.json | READ-FULL |
| eas.json | READ-FULL |
| package.json | READ-FULL |
| tsconfig.json | READ-FULL |
| eslint.config.js | READ-FULL |
| jest.config.js | READ-FULL |
| jest.setup.js | READ-FULL |
| .github/workflows/eas-build.yml | READ-FULL |
| .github/workflows/transfer-credentials.yml | READ-FULL |
| README.md | SKIMMED |
