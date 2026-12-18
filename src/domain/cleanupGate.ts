/**
 * 8.3.4 — the gate a recorded internal copy must pass before its file is
 * deleted. PURE, and deliberately paranoid: the ledger is app data that a
 * crash, a partial write or a hand-edited database can leave wrong, and the
 * cost of a false positive is the only copy of a video.
 *
 * A row is deletable only when every one of these holds:
 *  - the two paths are both present and are NOT the same file;
 *  - the internal path is POSITIVELY inside the app sandbox (not merely
 *    «outside the vault»: a shared-volume photo, another app's file or the
 *    database itself would otherwise pass) and the external one is under the
 *    external vault root;
 *  - the recorded size is a positive whole number (0 would let an empty or
 *    unreadable file pass the size check);
 *  - the id is present.
 */

export type LedgerRowLike = {
  videoId: string;
  oldInternalUri: string;
  externalUri: string;
  bytes: number;
};

export type LedgerRowVerdict =
  | 'ok'
  | 'empty-path'
  | 'same-file'
  | 'internal-not-sandbox'
  | 'external-not-vault'
  | 'bad-size';

export function judgeLedgerRow(
  row: LedgerRowLike,
  isExternalVaultUri: (uri: string) => boolean,
  isInternalSandboxUri: (uri: string) => boolean,
): LedgerRowVerdict {
  const videoId = typeof row.videoId === 'string' ? row.videoId : '';
  const internal = typeof row.oldInternalUri === 'string' ? row.oldInternalUri : '';
  const external = typeof row.externalUri === 'string' ? row.externalUri : '';
  if (videoId === '' || internal === '' || external === '') {
    return 'empty-path';
  }
  if (internal === external) {
    return 'same-file';
  }
  if (isExternalVaultUri(internal) || !isInternalSandboxUri(internal)) {
    // The "internal" copy must be inside the app's own sandbox and must not
    // live on the shared volume. Both are checked: a path that is merely
    // «not the vault» can still be a photo on the SD card or another app's
    // file, and deleting that is not this feature's job.
    return 'internal-not-sandbox';
  }
  if (!isExternalVaultUri(external)) {
    return 'external-not-vault';
  }
  if (!Number.isInteger(row.bytes) || row.bytes <= 0) {
    return 'bad-size';
  }
  return 'ok';
}
