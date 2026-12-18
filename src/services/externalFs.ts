import { Directory, File } from 'expo-file-system';

/**
 * Creating anything on the shared volume.
 *
 * `Directory.create()` and `File.create()` cannot be used outside the app
 * sandbox: expo-file-system gates every write on `File.canWrite()` of the
 * TARGET path, and a path that does not exist yet answers false, so both threw
 * `Missing 'WRITE' permission for accessing the file.` even with «All files
 * access» granted. `Directory.createDirectory()` and `Directory.createFile()`
 * ask the same question about the PARENT, which does exist, so everything here
 * is created one segment through its parent.
 *
 * The gate lives in expo-modules-core's FilePermissionService: a path under
 * `filesDir`/`cacheDir` is granted by prefix, every other path by
 * `File.canRead()`/`File.canWrite()`.
 */

/** Deepest path walk, so a broken uri cannot spin. */
const MAX_DEPTH = 64;

/**
 * The directory `uri` points at, with any missing parent created.
 * `null` when it cannot be reached or created.
 */
export function ensureDirectory(uri: string): Directory | null {
  const target = new Directory(uri);
  if (target.exists) {
    return target;
  }
  const missing: Directory[] = [];
  let cursor = target;
  for (let guard = 0; guard < MAX_DEPTH; guard += 1) {
    if (cursor.exists) {
      break;
    }
    missing.push(cursor);
    const parent = cursor.parentDirectory;
    if (!parent || parent.uri === cursor.uri) {
      return null; // ran out of parents before reaching one that exists
    }
    cursor = parent;
  }
  if (missing.length === 0) {
    return target;
  }
  let current = cursor;
  for (const dir of missing.reverse()) {
    current = current.createDirectory(dir.name);
  }
  return target.exists ? target : null;
}

/**
 * An empty file at `uri`, created through its own folder.
 * An existing file is returned as it is, so a resumed run reuses its `.part`.
 */
export function createEmptyFile(uri: string): File | null {
  const file = new File(uri);
  if (file.exists) {
    return file;
  }
  const dir = ensureDirectory(file.parentDirectory.uri);
  if (!dir) {
    return null;
  }
  const created = dir.createFile(file.name, 'application/octet-stream');
  return created.exists ? created : null;
}
