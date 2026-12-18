# Debt

Known gaps that are deliberately not part of the current change.

## Storage migration (after 8.3.1)

- **Version bump before the next build.** `app.json` still says 8.3.1 /
  versionCode 129, which is already released, so the external-storage fixes
  below cannot ship under that number.
- **`reason: 'folders'` still hides four causes.** `startMigration` returns one
  reason for a missing base, a folder that cannot be created, a `.nomedia` that
  cannot be written, and a probe that cannot be written. The screen can only say
  «تعذّر تجهيز مجلد الوجهة». Split the reason and give each one its own string.
- **`startBlocked` ignores the candidate list.** With no encrypted video to move,
  the button is enabled and the tap answers «لا توجد فيديوهات مشفّرة داخل
  التطبيق لنقلها» instead of the screen saying it.
- **Creating outside the sandbox is only safe through
  `services/externalFs.ts`.** `Directory.create()` and `File.create()` still
  fail for any path on the shared volume. Anything new that writes there must go
  through `ensureDirectory()` / `createEmptyFile()`, or through
  `Directory.createDirectory()` / `createFile()` on an existing parent.
- **`bytesCopied` in `runMigration` is assigned and never read** (pre-existing
  `@typescript-eslint/no-unused-vars` warning at the copy loop).

## From the Muse review of `fix/external-storage-create`

- **The crypto/UI fakes pin a model, not the library.** The fake expo-file-system
  encodes the WRITE gate as this branch understands it; if expo-file-system
  changes that gate in an update, every test here stays green while the device
  breaks. A single real-device smoke (tap «نقل», then encrypt one video) is the
  only proof that survives an upgrade.
- **`ensureDirectory`'s «no parent» test asserts the fake.** On a device `/`
  always exists, so the walk stops there and `createDirectory('storage')` throws;
  the catch turns it into null. The fake's invented `parentOf` root hides that.
- **Nothing tests the screen**: `externalVideoDir`, `externalRootDirectory`, the
  Start/Resume buttons, or a denied grant.
- **Type collisions never heal.** If `.sys_data_01` (or `v`, `.nomedia`, `.probe`,
  `.part`) already exists as the wrong kind, every run fails the same way, and
  «تنظيف الملفات المتبقية» only lists files, so it cannot clear a directory
  sitting at a file name.
- **No retry affordance.** When `foldersReady` flips to false the card explains
  it and Start is disabled, but there is no button that re-runs the pre-flight.
- **expo ignores `mkdir()`/`createNewFile()` results.** A create that fails
  without throwing still lands as `null`/`false`; it is logged now, not repaired.
- **Pre-existing, not from this branch:** the per-file mode deletes the internal
  original without an fsync of the verified copy.
- **`promoteWithinFolder`'s retry is untested.** The retry path (a destination
  recreated between the delete and the rename) has no test: the fake cannot
  easily recreate the destination inside the call.
- **No lock around a migration run.** `startMigration` guards with a ref that
  lives in one screen mount, so leaving the screen and coming back during a run
  can start a second run over the same `destUri`/`partUri`. The delete-then-
  rename window in `promoteWithinFolder` makes that a real (if narrow) way to
  lose the other run's file. A module-level lock is the fix.
- **The gate fake still differs from the native module in one place:**
  `createDirectory`/`createFile` throw when the name is taken, while the native
  `mkdir()`/`createNewFile()` return false and expo ignores the result. The
  catch path therefore cannot happen on a device, and a name clash arrives as a
  null instead. `rename` now refuses an existing destination, which is faithful.
- **The current video's playback copy is not budgeted.** The byte budget in
  `playbackWindow` governs prefetch only: a video over 400 MiB is never
  prefetched, the ready set is capped at 1 GiB and 256 MiB must stay free, but
  the video the user is actually watching is decrypted whatever its size. With
  the window at three per side the ready set reaches the 1 GiB cap sooner, so
  the peak plaintext on disk (current + ready) can approach ~2.5 GiB. Pre-existing
  and deliberate; worth a second look if a device reports low space during
  playback.

## The cleanup entry (8.3.4, `feat/cleanup-entry-always-visible`)

- **The cleanup deletes on existence + size, not on content.** The user chose
  to enable it with that gate, and the confirmation says so verbatim. A full
  proof (streamed authenticated comparison of the whole file, no plaintext on
  disk) is still missing: a same-size corrupted external file would pass and
  the internal copy would go. The gate now also refuses a row whose paths are
  identical or not on the expected roots, a zero/invalid recorded size, a
  missing internal file, a row that no longer points at the copy, and a row
  whose current uri cannot be read.
- **The delete path still reads the ledger with the tolerant `getMigrationLedger`**
  and then validates every row itself (`domain/cleanupGate`). A dropped/corrupt
  row is skipped as `unverifiable` rather than trusted, but the strict reader
  (`readMigrationLedger`) should become the single source once the fake adapters
  in the tests are updated.
- **`startBlocked` ignores the candidate list.** With no encrypted video to move
  the button is enabled and the tap answers «لا توجد فيديوهات مشفّرة داخل
  التطبيق لنقلها» instead of the screen saying it. The new card shows the
  candidate count, but the button is unchanged.
- **The entry decides from `mode` + `movedCount`, and `status` only in one
  case.** `status` is not drawn in the card at all (the screen header shows it
  from the tolerant `getMigrationState`); the card uses it only to separate a
  quiet zero (`idle`/`done` → «no record») from a zero that a `running`/
  `paused`/`completed_copy_all` run could have left behind by being interrupted
  between switching a row and writing its ledger entry (→ «run-unconfirmed»).
  Contradictory saved states are therefore described by their parts, not
  resolved.
- **`startMigration` still treats an unreadable candidate list as «no
  candidates».** `prepareMigration` now reports `candidatesKnown: false`, and the
  card shows the count as unknown, but the start button's answer is unchanged.
- **The cleanup log holds the last 10 runs and shows only the last one.** A
  corrupt log value reads as empty and the next run overwrites the history.
- **A concurrent migration and cleanup are now mutually exclusive** (one writer
  at a time, `busy` otherwise), but a killed process can still leave a `.part`
  behind; the existing "clean leftover parts" button handles those.
- **A row that cannot be proven stays in the ledger forever.** `duplicate` and
  `internal-missing` rows are kept (they are the only record of something worth
  looking at), so a ledger that holds one never empties and the card never
  reaches «cleaned». That is deliberate: an empty ledger must mean «nothing
  left», not «nothing checkable left».
- **A paused migration blocks the cleanup** until the migration resumes or the
  app restarts (`isMigrationPaused`), so the cleanup can answer «busy» with no
  run actually moving. Resuming the migration clears it.
- **«نظّف الملفات المتبقية» has no lock** and its button stays live during a
  copy; pressing it then removes the in-flight `.part` and fails that file (the
  original is untouched). The next run redoes it.
- **TOCTOU between the size check and the delete** is inherent to
  existence+size verification: an external file that disappears or is
  corrupted after the check still lets the internal copy go. The confirmation
  text says the content is not verified.
- **No reverse migration exists.** There is no in-app path from the external
  folder back into the app, so the internal copy is the only rollback a user has
  until it is deleted. The card says so; a real "move back" action does not
  exist and is not promised.
