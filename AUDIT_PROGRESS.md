# Audit progress ledger (re-applied 2026-11-19, v6.10.1 release)

Statuses: READ-FULL | SKIMMED | TOOL-ONLY | NOT-READ

> The original ledger was written on the lost branch `audit/2026-11-19`
> (environment recycle before push; GitHub held only `main`). This is the
> re-application on `audit/cleanup-2026-11-19` from the same base (`1e33ec9`).
> Files authored by the audit itself are READ-FULL by construction.

| File | Status |
| --- | --- |
| index.js | READ-FULL |
| plugins/withNoAudioCapture.js | READ-FULL |
| scripts/audit/bench.mjs | READ-FULL (authored) |
| scripts/audit/migration-replay.mjs | READ-FULL (authored) |
| scripts/audit/secrets-scan.js | READ-FULL (authored) |
| scripts/audit/ts-hooks.mjs | READ-FULL (authored) |
| scripts/audit/ts-resolve.mjs | READ-FULL (authored) |
| src/__tests__/appLockPin.test.ts | TOOL-ONLY |
| src/__tests__/appOnly.test.ts | SKIMMED (v5 block rewritten by the audit) |
| src/__tests__/appPin.test.ts | TOOL-ONLY |
| src/__tests__/arabicPlural.test.ts | TOOL-ONLY |
| src/__tests__/aspectFit.test.ts | TOOL-ONLY |
| src/__tests__/autoAdvance.test.ts | TOOL-ONLY |
| src/__tests__/copyGalleryFallback.test.ts | TOOL-ONLY |
| src/__tests__/decryptedCache.test.ts | TOOL-ONLY |
| src/__tests__/displayName.test.ts | TOOL-ONLY |
| src/__tests__/feedOrder.test.ts | TOOL-ONLY |
| src/__tests__/feedScreen.test.tsx | TOOL-ONLY |
| src/__tests__/filename.test.ts | TOOL-ONLY |
| src/__tests__/folderMapping.test.ts | TOOL-ONLY |
| src/__tests__/fontFamily.test.ts | TOOL-ONLY |
| src/__tests__/frontendPolish.test.tsx | TOOL-ONLY |
| src/__tests__/helpers/sqliteDriver.ts | READ-FULL (authored) |
| src/__tests__/hiddenPassword.test.ts | TOOL-ONLY |
| src/__tests__/iconStyle.test.ts | TOOL-ONLY |
| src/__tests__/imageZoom.test.ts | TOOL-ONLY |
| src/__tests__/kdfDisplayCache.test.ts | TOOL-ONLY |
| src/__tests__/leakScan.test.ts | TOOL-ONLY |
| src/__tests__/legacyPurge.test.ts | READ-FULL (authored) |
| src/__tests__/likeRules.test.ts | TOOL-ONLY |
| src/__tests__/lockLogic.test.ts | TOOL-ONLY |
| src/__tests__/lockMethods.test.ts | TOOL-ONLY |
| src/__tests__/mediaVault.test.ts | TOOL-ONLY |
| src/__tests__/mediaVaultImport.test.ts | TOOL-ONLY |
| src/__tests__/migrations.test.ts | SKIMMED (verified compatible with the new runner) |
| src/__tests__/migrationsSqlite.test.ts | READ-FULL (authored) |
| src/__tests__/nonceUniqueness.test.ts | READ-FULL (authored) |
| src/__tests__/orderedQueue.test.ts | TOOL-ONLY |
| src/__tests__/orphans.test.ts | TOOL-ONLY |
| src/__tests__/partialDeleteSurvivors.test.ts | TOOL-ONLY |
| src/__tests__/photoPager.test.ts | TOOL-ONLY |
| src/__tests__/pinPadSheet.test.tsx | TOOL-ONLY |
| src/__tests__/pip.test.ts | TOOL-ONLY |
| src/__tests__/playbackBuffer.test.ts | TOOL-ONLY |
| src/__tests__/playbackRate.test.ts | TOOL-ONLY |
| src/__tests__/powerGestures.test.tsx | TOOL-ONLY |
| src/__tests__/relink.test.ts | TOOL-ONLY |
| src/__tests__/reposSqlite.test.ts | READ-FULL (authored) |
| src/__tests__/rescanFailureToast.test.tsx | TOOL-ONLY |
| src/__tests__/resume.test.ts | TOOL-ONLY |
| src/__tests__/resumeAudio.test.ts | TOOL-ONLY |
| src/__tests__/search.test.ts | TOOL-ONLY |
| src/__tests__/searchSuggestions.test.ts | TOOL-ONLY |
| src/__tests__/seekGestures.test.ts | TOOL-ONLY |
| src/__tests__/seenRules.test.ts | TOOL-ONLY |
| src/__tests__/selectionCap.test.tsx | TOOL-ONLY |
| src/__tests__/stores.test.ts | SKIMMED (four muted tests rewritten by the audit) |
| src/__tests__/syncDiff.test.ts | TOOL-ONLY |
| src/__tests__/syncFailure.test.ts | TOOL-ONLY |
| src/__tests__/syncProgressBar.test.tsx | TOOL-ONLY |
| src/__tests__/systemDialogGuard.test.ts | TOOL-ONLY |
| src/__tests__/timestamp.test.ts | TOOL-ONLY |
| src/__tests__/useWatchTracker.test.ts | TOOL-ONLY |
| src/__tests__/userFolders.test.ts | TOOL-ONLY |
| src/__tests__/vaultCrypto.test.ts | SKIMMED |
| src/__tests__/verifyWatchdog.test.ts | TOOL-ONLY |
| src/__tests__/videoItemHooks.test.tsx | TOOL-ONLY |
| src/__tests__/videoSort.test.ts | TOOL-ONLY |
| src/__tests__/visibility.test.ts | TOOL-ONLY |
| src/__tests__/volumeUnmute.test.ts | TOOL-ONLY |
| src/__tests__/watchStats.test.ts | TOOL-ONLY |
| src/__tests__/watchedProgress.test.ts | TOOL-ONLY |
| src/app/(tabs)/_layout.tsx | SKIMMED |
| src/app/(tabs)/folders.tsx | SKIMMED |
| src/app/(tabs)/index.tsx | TOOL-ONLY |
| src/app/(tabs)/settings.tsx | SKIMMED |
| src/app/_layout.tsx | READ-FULL (boot chain + F18 comment verified) |
| src/app/comments-history.tsx | TOOL-ONLY |
| src/app/feed/[scope].tsx | TOOL-ONLY |
| src/app/folder/[id].tsx | SKIMMED |
| src/app/hidden.tsx | TOOL-ONLY |
| src/app/settings/[group].tsx | TOOL-ONLY |
| src/app/user-folder/[id].tsx | SKIMMED |
| src/app/vault/[kind].tsx | TOOL-ONLY |
| src/data/commentsRepo.ts | TOOL-ONLY |
| src/data/db.ts | READ-FULL |
| src/data/foldersRepo.ts | READ-FULL |
| src/data/leakRepo.ts | READ-FULL |
| src/data/migrations.ts | READ-FULL (rewritten runner) |
| src/data/settingsRepo.ts | TOOL-ONLY |
| src/data/types.ts | TOOL-ONLY |
| src/data/userFoldersRepo.ts | READ-FULL |
| src/data/videosRepo.ts | READ-FULL (relink fix) |
| src/domain/arabicPlural.ts | TOOL-ONLY |
| src/domain/aspectFit.ts | TOOL-ONLY |
| src/domain/autoAdvance.ts | TOOL-ONLY |
| src/domain/decryptedCache.ts | TOOL-ONLY |
| src/domain/displayName.ts | TOOL-ONLY |
| src/domain/feedOrder.ts | TOOL-ONLY |
| src/domain/filename.ts | TOOL-ONLY |
| src/domain/folderMapping.ts | TOOL-ONLY |
| src/domain/fontFamily.ts | TOOL-ONLY |
| src/domain/iconStyle.ts | TOOL-ONLY |
| src/domain/imageZoom.ts | TOOL-ONLY |
| src/domain/leakScan.ts | READ-FULL |
| src/domain/likeRules.ts | TOOL-ONLY |
| src/domain/lockLogic.ts | READ-FULL |
| src/domain/lockMethods.ts | TOOL-ONLY |
| src/domain/mediaVault.ts | READ-FULL |
| src/domain/orphans.ts | READ-FULL |
| src/domain/photoPager.ts | TOOL-ONLY |
| src/domain/pip.ts | TOOL-ONLY |
| src/domain/playbackBuffer.ts | TOOL-ONLY |
| src/domain/playbackRate.ts | TOOL-ONLY |
| src/domain/relink.ts | READ-FULL |
| src/domain/resume.ts | TOOL-ONLY |
| src/domain/resumeAudio.ts | TOOL-ONLY |
| src/domain/search.ts | TOOL-ONLY |
| src/domain/seekGestures.ts | TOOL-ONLY |
| src/domain/seenRules.ts | TOOL-ONLY |
| src/domain/syncDiff.ts | TOOL-ONLY |
| src/domain/timestamp.ts | TOOL-ONLY |
| src/domain/userFolders.ts | TOOL-ONLY |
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
| src/features/security/AppLockGate.tsx | SKIMMED |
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
| src/services/legacyDownloadRemoval.ts | READ-FULL (rewritten predicate) |
| src/services/mediaSync.ts | READ-FULL (console line verified by `od -c`) |
| src/services/mediaVault.ts | READ-FULL |
| src/services/permissions.ts | READ-FULL |
| src/services/privateFileSweep.ts | READ-FULL |
| src/services/privateStore.ts | READ-FULL |
| src/services/share.ts | READ-FULL |
| src/services/thumbnails.ts | TOOL-ONLY |
| src/services/vaultCrypto.ts | READ-FULL (key lifecycle + seal path) |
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
| src/state/uiStore.ts | READ-FULL |
| src/state/userFoldersStore.ts | TOOL-ONLY |
| src/state/vaultStore.ts | TOOL-ONLY |
| src/ui/ErrorBoundary.tsx | TOOL-ONLY |
| src/ui/Icon.tsx | TOOL-ONLY (rejected a bad duplicate-import edit found in the tree) |
| src/ui/IconChip.tsx | TOOL-ONLY |
| src/ui/Scrim.tsx | TOOL-ONLY |
| src/ui/Sheet.tsx | TOOL-ONLY |
| src/ui/Toast.tsx | TOOL-ONLY |
| src/ui/errorLog.ts | READ-FULL |
| src/ui/haptics.ts | TOOL-ONLY |
| src/ui/strings.ar.ts | SKIMMED |
| src/ui/theme.ts | SKIMMED (accent tokens re-verified by computation) |
| src/ui/useAccent.ts | TOOL-ONLY |
| src/ui/useDebouncedValue.ts | TOOL-ONLY |
| src/ui/useKeyboardLift.ts | TOOL-ONLY |

**Totals:** 221 files — READ-FULL 45, SKIMMED 18, TOOL-ONLY 158, NOT-READ 0.
**Effective coverage (full + 0.3×skimmed + 0.1×tool-only): 27 %**

---

## Command log (re-application run, 2026-11-19)

| # | Command | Result |
|---|---|---|
| 1 | `git ls-remote --heads origin` | only `refs/heads/main @ 1e33ec9` — confirms nothing was ever pushed |
| 2 | `git status --porcelain` / `git branch -vv` | branch `audit/cleanup-2026-11-19` at main's tip; 8 interrupted working-tree edits (console cleanup + a bad Icon.tsx duplicate import) |
| 3 | `git checkout -- src/ui/Icon.tsx` | reverted the duplicate `ComponentProps` import |
| 4 | `sed -i 's/"version": "7.0.0"/"version": "6.10.1"/' app.json package.json` | release version fixed to 6.10.1 |
| 5 | `npx tsc --noEmit` | 0 errors (baseline) |
| 6 | `npx expo lint` | 0 errors, 86 warnings (baseline) |
| 7 | `npx jest --ci` | 60 suites / 638 tests pass (baseline) |
| 8 | commit `e61304f` | console.error hygiene (5 catches) |
| 9 | write `helpers/sqliteDriver.ts` + `migrationsSqlite.test.ts` → `npx jest migrationsSqlite` | **4 of 5 FAILED pre-fix** (duplicate-column bricks ×2, v5 FK hazard, rollback leaves column applied) |
| 10 | `node scripts/probe-heal.mjs` (temp probe, deleted after) | heal logic works in plain Node → isolated the jest-only failure cause |
| 11 | debug test (temp, deleted) | node:sqlite errors: `constructor.name === 'Error'` but `instanceof Error === false` under jest — heal made realm-safe (duck-typed message extraction) |
| 12 | `npx jest migrationsSqlite migrations appOnly` | 29/29 pass post-fix |
| 13 | commit `baebbe8` | atomic crash-healing migrations + v5 unsorted seed |
| 14 | write `legacyPurge.test.ts` → run | **3 of 4 FAILED pre-fix** (`removed = 2` vs expected 1 — hidden/app-only/mixed rows destroyed); happy path passed |
| 15 | apply F-01 predicate fix → run | 4/4 pass |
| 16 | commit `381d00d` | purge scoped to `uri LIKE '%/myreels-downloads/%'` + NOT EXISTS folder delete |
| 17 | add F-04 test → run | FAILED pre-wiring (orphaned watch_event survived) |
| 18 | wire `pruneOrphanWatchEvents` → run | 5/5 pass; full suite 648/648 |
| 19 | commit `814922a` | watch_events sweep wired |
| 20 | write `nonceUniqueness.test.ts` → run vs old mock | **FAILED: 512 seals → 200 distinct nonces** (the documented 200-cycle) |
| 21 | LCG mock in `jest.setup.js` → run | 512/512 distinct; crypto suites (vaultCrypto, mediaVault, mediaVaultImport, appLockPin, appPin) 56/56 green |
| 22 | commit `1b90671` | RNG mock + nonce proof |
| 23 | write `reposSqlite.test.ts` → run | **2 failures**: relink dropped `custom_name` (NEW bug F-21) + fixture expectation (migration-seeded unsorted) |
| 24 | fix both relinks + fixture → run | 8/8 pass; full suite 658/658 |
| 25 | commits `9070bc0` | real-SQL repo coverage + F-21 fix |
| 26 | `npx jest stores.test.ts --randomize --seed=1..6` | **5 of 6 seeds FAILED pre-fix** (order-dependent muted asserts) |
| 27 | de-flake 4 tests → `--seed=1..8` | 8/8 seeds green (48/48 each) |
| 28 | commit `6d5f28f` | de-flake |
| 29 | `node scripts/audit/migration-replay.mjs` | 4/4 PASS (fresh replay, 2 pre-fix shapes reproduced, heal verified) |
| 30 | `node scripts/audit/secrets-scan.js` | 241 tracked files + 1,314 history blobs, ZERO hits |
| 31 | `node --import ./scripts/audit/ts-resolve.mjs scripts/audit/bench.mjs` | leakScan 500/5k/50k → 1.4/3.1/55.1 ms (linear); bytesToHex 10k → 6.3 ms; bytesToBase64 1 MB → 86 ms, 10 MB → 1.35 s, 50 MB → FATAL heap OOM (2 GB) — F-13 reproduced |
| 32 | WCAG computation (7 accent pairs + tertiary + ink) | all cited ratios match EXACTLY (3.48/3.96/3.68/3.53/2.54/2.15/4.23; ink 7.74–9.15) |
| 33 | `npm audit --omit=dev --json` | `{"moderate":24,"high":2,"total":26}` — matches F-16 |
| 34 | `npx expo export --platform android` | succeeds; single Hermes bundle 5,108,924 bytes |
| 35 | `python3 -c "yaml.safe_load(eas-build.yml)"` | valid; push branches `['main']`; `workflow_dispatch` present (the `ain]` display artifact re-disproven by `od -c`) |
| 36 | final: `tsc` / `expo lint` / `jest --ci` / secrets-scan | 0 errors / 0 errors+86 warnings / 64 suites 658 tests / zero hits |

## Deep-audit fix round (`myreels_deep_audit_report.md`, 2026-11-20)

Source: the user-uploaded deep engineering audit of v6.10.1 (P0×4 / P1×5 /
P2×6). Every item was re-verified against the LIVE branch state
(`audit/2026-11-20` = v6.10.1 + phase-1 + phase-2 fixes) before fixing —
the report was written against an uploaded snapshot, so a few claims no
longer matched the code.

| Item | Verdict on this branch | Action |
| --- | --- | --- |
| P0-1 Cairo preview pollution | **NOT REPRODUCIBLE** — `FontSwatches` already renders via `previewFontName()` (`Real_*` prefixed copies registered at boot, independent of the swapped canonical names; `PREVIEW_FACES` never existed in git history) | none (documented) |
| P0-2 sheets: frozen lockout timer + stale step on reopen | timer ALREADY fixed (L-04); the stale-step half was REAL (the component outlives its hidden Sheet) | reset-on-open effect in `PasswordSheet` + `PatternSheet` |
| P0-3 volume/brightness jump to 50% on a fast edge swipe | REAL — `onEdgeFinalized` committed the 0.5 placeholder when `readEdgeBase()` hadn't resolved | commit only when `edgeBaseValueRef.current != null` |
| P0-4 infinite spinner on viewer decrypt failure | REAL — `VaultViewerCell` catch kept `uri` null | `failed` state + alert icon + new string `vaultDecryptFailed` |
| P1-1 font-swap toast raced the remount | REAL enough — toast fired from the dying AppearanceGroup | root `_layout` now watches `fontRemountTick` and toasts after the new tree mounts; AppearanceGroup success-path toast removed |
| P1-2 toasts invisible behind `<Modal>` windows | REAL — root ToastHost renders under the sheet/viewer dialog windows | ToastHost gained topmost-only layering; mounted inside the base `Sheet` + the vault viewer Modal |
| P1-3 limit buzz fires once per session | REAL | latch re-armed on activation AND when leaving the extreme |
| P1-4 rename: no autoFocus, original-name refusal; progress-bar bounce | REAL ×3 | `autoFocus`; typing the file's own name clears the override; `setProgress(fraction)` on `onEnd` |
| P1-5 user-folder: no select-all, premature back() | REAL ×2 | select-all toggle (same shape as folder/[id]) + `hydrated` guard |
| P2-1 lineHeight/includeFontPadding drift | PARTIAL (FolderCard already padded) | relative 1.5× lineHeight in comments-history + CommentsSheet body; `includeFontPadding: false` on CommentsSheet input + [group] title |
| P2-2 lock password screen vs keyboard | REAL | scrollable centered container (`overlayScroll`/`overlayContent`) |
| P2-3 HoldPill hardcoded accent | REAL | follows `useAccent()` |
| P2-4 settings bottom padding for the retired floating bar | REAL (bar is docked since v6.8) | `paddingBottom: spacing.xxl` |
| P2-5 hardcoded «خاص بالتطبيق» | REAL | `strings.makeAppOnly` |
| P2-6 five scattered reds | REAL | semantic `colors.danger` ('#FF6B7F') in theme.ts; replaced in SelectionBar, SettingRow, PasswordSheet, PatternSheet, PatternGrid, PinPadSheet, AppLockGate, MoreSheet, user-folder |

Verification: `npm run typecheck` 0 errors · `npm run lint` 0 errors /
82 warnings (baseline 80; +2 = the P0-2 reset effects, the same
"setState-in-effect" class MoreSheet/CommentsSheet already carry) ·
`npx jest --ci` **73 suites / 742 tests, all green**. No build was run.

## Phase-4 fix round (`تقرير مراجعة المرحلة الرابعة — التغذية والتشغيل والإيماءات`, V-01..V-11)

Source: the user-uploaded Phase-4 audit of v6.10.1 (feed, player, gestures —
5 high / 4 medium / 2 low). Every item was re-verified against the live
`main` branch state (v6.10.1 + phases 1–2 + deep-audit + phase-5 fixes)
before touching code; batches follow the report's own 1→2→3 order.

| Item | Verdict on this branch | Action |
| --- | --- | --- |
| V-01 side-rail labels/badge clipped, 6-button rail over landscape video | REAL (rotation sub-item NOT APPLICABLE: neither VideoRow nor expo-video's VideoTrack carries rotation metadata — MediaStore width/height are already display-corrected) | badge moved out of the `overflow:hidden` circle into a `circleWrap` sleeve; `maxFontSizeMultiplier={1.1}` on labels, `allowFontScaling={false}` on the badge count; compact 40dp circles + 23dp glyphs + 10px labels in the 6-button variant (48dp touch targets kept) |
| V-02 Info date renders "-" when `file_created_at` is 0 | REAL | domain `videoDisplayDate()` fallback chain (`file_created_at → file_modified_at → added_to_library_at`) + `direction:'ltr'` on date/resolution values |
| V-03 PiP auto-enters from behind Folders/Settings tabs (Android 12+) | REAL | `allowsPiP` now requires the per-screen `screenFocused` flag |
| V-04 previous video plays audibly behind EndOfFeedCard after deleting the last item | REAL | FeedList queue-shrink effect re-syncs `scrollToOffset` to the clamped activeIndex (`animated:false`) |
| V-05 zoom-pan/pinch fires the seek scrub or the boost | REAL | `isZoomed` bit in gestureOverlayStore (published by ZoomableVideo through a publish-owner guard so neighbors can't clobber it); `seek.maxPointers(1)`; pure gates `canBeginSeekDrag`/`canBeginHoldBoost` in domain/gestureGates |
| V-06 recovery/delete bookkeeping holes | REAL ×3 | `deleteVideosFromDevice`: DB transaction FIRST, private unlinks after, failed tx → `'error'`; `runDailyCleanupIfNeeded`: private rows excluded from the silent sweep, day key recorded only on settled ok/no-videos; `recoverPendingGalleryDeletes`: related leak assets join the same system dialog, then `markMissing` for duplicate gallery rows + `removeGalleryLeaks` + journal clear |
| V-07 edge-drag races | PARTLY PRE-FIXED (the 0.5 slam and the once-per-session buzz were the deep audit's P0-3/P1-3 — kept and now regression-tested); the REMAINING parts were real | monotonic `edgeSeqRef` cancels stale base reads (late resolutions, post-finalize); the `[activeIndex]` reset effect now also clears the edge mode/base/fill/overlay (its deps dropped the shared values — they are write-only boxes, and the jest reanimated stub re-identifies them per render) |
| V-08 registry hole + false auto-advance on recycled cells | REAL ×2 | identity-guarded unregister (`removePlayerIfCurrent` in domain/playerRegistry, `expected` rides the cleanup); `timeUpdate` advance gated on `readyRef` (stale end-of-playback ticks from the old source can't skip the new video) |
| V-09 watch time never counts at 3x/4x hold-boost | REAL | delta normalized by `player.playbackRate` for the 1.5s seek ceiling; full media delta still accumulates |
| V-10 bare bottom scrim + rename-original refusal | rename half ALREADY the deep audit's P1-4; scrim half REAL | scrim renders only with actual info content (`showFolderChip \|\| showFilename \|\| is_private`); `VideoInfo` keeps the block alive for the app-only badge alone |
| V-11 RefreshControl / gesture toggles / content:// share | mixed: RefreshControl = device-verification only (left as is); gesture toggles = NOT APPLICABLE (verified: `settingsStore` has only `edgeGesturesEnabled` and it IS wired; the other four rows in «الإيماءات» are the S-08 cheatsheet, not switches); content:// share REAL | `content://` cache copies route through the legacy `copyAsync` (the new File API only speaks sandbox paths) |

Verification: `npm run typecheck` 0 errors · `npm run lint` 0 errors /
89 warnings (baseline 91 — net −2) · `npm test` **80 suites / 788 tests,
all green** (+7 suites / +46 tests: feedListScrollSync, videoDelete,
deleteRecovery, share, plus extended timestamp/useWatchTracker/
videoItemHooks/powerGestures). No build was run.
