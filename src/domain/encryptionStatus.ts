import { shouldAutoEncrypt } from './videoCrypto';

/**
 * 8.0.4 — what the encryption screen shows: how many of the app-only videos are
 * encrypted and which are not, with the reason. PURE and read only: it reads
 * rows and sizes, it never encrypts, decrypts or writes anything.
 *
 * The counted set is exactly the one the auto-encrypt sweep looks at
 * (storage private, app-only, not hidden, not missing): hidden and missing
 * videos are in no number and not in the list. "Encrypted" is the same
 * is_encrypted flag the sweep uses, so the screen can never disagree with it.
 */
export type EncryptionRow = {
  id: string;
  folder_id: string;
  filename: string;
  custom_name: string | null;
  uri: string;
  storage: string;
  is_private: number;
  is_hidden: number;
  is_missing: number;
  is_encrypted?: number;
};

export type NotEncryptedReason = 'over-limit' | 'unknown-size' | 'pending';

export type NotEncryptedItem = {
  id: string;
  folderId: string;
  name: string;
  sizeBytes: number | null;
  reason: NotEncryptedReason;
};

export type EncryptionStatus = {
  total: number;
  encrypted: number;
  /** How many app-only videos are not encrypted (size-free count). */
  notEncryptedCount: number;
  /** The first `cap` of them, with size and reason (sizes are read only for these). */
  notEncrypted: NotEncryptedItem[];
};

/** How many list rows the screen draws (the rest is a "+N" line). */
export const ENCRYPTION_LIST_CAP = 50;

/** Rows the sweep considers (and the only rows this screen counts). */
export function isAppOnlyCounted(row: EncryptionRow): boolean {
  return (
    row.storage === 'private' &&
    row.is_private === 1 &&
    row.is_hidden === 0 &&
    row.is_missing === 0
  );
}

export function classifyEncryption(
  rows: Iterable<EncryptionRow>,
  limitBytes: number,
  sizeOf: (row: EncryptionRow) => number | null,
  cap: number = ENCRYPTION_LIST_CAP,
): EncryptionStatus {
  const out: EncryptionStatus = { total: 0, encrypted: 0, notEncryptedCount: 0, notEncrypted: [] };
  for (const row of rows) {
    if (!isAppOnlyCounted(row)) {
      continue;
    }
    out.total += 1;
    if (row.is_encrypted === 1) {
      out.encrypted += 1;
      continue;
    }
    out.notEncryptedCount += 1;
    if (out.notEncrypted.length >= cap) {
      continue; // counted, but no file stat for rows that are not drawn
    }
    const size = sizeOf(row);
    const known = size != null && size > 0;
    out.notEncrypted.push({
      id: row.id,
      folderId: row.folder_id,
      name: row.custom_name ?? row.filename,
      sizeBytes: known ? size : null,
      reason: !known ? 'unknown-size' : shouldAutoEncrypt(size, limitBytes) ? 'pending' : 'over-limit',
    });
  }
  return out;
}

