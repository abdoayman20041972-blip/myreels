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
  try {
    return buildDirectory(uri);
  } catch {
    // The declared contract is null, not an exception: a caller that reads the
    // result must not have to guess. (Real causes: the walk reached a folder
    // this app may not write to, or the depth guard ran out.)
    return null;
  }
}

function buildDirectory(uri: string): Directory | null {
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
    if (dir.exists) {
      current = dir;
      continue;
    }
    try {
      current = current.createDirectory(dir.name);
    } catch (error) {
      // Two pre-flights can build the same tree at once (screen mount, mode
      // switch, return from Settings), and a real mkdir() also fails when the
      // name is taken. Take the folder if it is there now; give up only when
      // it is not.
      if (dir.exists) {
        current = dir;
        continue;
      }
      throw error;
    }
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

/**
 * Deletes whatever sits at `destUri`, then renames `partUri` onto it INSIDE ITS
 * OWN FOLDER.
 *
 * `move()` validates WRITE on the destination, and a name that does not exist
 * yet fails that check; `rename()` asks for WRITE on the source only. The two
 * paths must share a folder for that to be the same operation, so the shared
 * folder is checked instead of assumed: a cross-folder call would otherwise
 * rename inside the wrong folder and leave an orphan under the final name.
 */
export function promoteWithinFolder(partUri: string, destUri: string): void {
  const part = new File(partUri);
  const dest = new File(destUri);
  if (part.parentDirectory.uri !== dest.parentDirectory.uri) {
    throw new Error(
      `promote: the .part and its destination must share a folder (${partUri} -> ${destUri})`,
    );
  }
  if (dest.exists) {
    dest.delete();
  }
  try {
    part.rename(dest.name);
  } catch (error) {
    // One retry: a destination recreated between the delete and the rename is
    // the one failure worth repeating. Anything else is reported, and the
    // caller keeps its source.
    try {
      if (dest.exists) {
        dest.delete();
      }
      part.rename(dest.name);
    } catch (retryError) {
      throw new Error(
        `promote failed: ${partUri} -> ${destUri}: ${String(retryError ?? error)}`,
      );
    }
  }
}
