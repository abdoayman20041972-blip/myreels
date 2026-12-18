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
