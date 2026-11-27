/**
 * 8.0.0 — the user's own "clean held files" review. PURE.
 *
 * A held file is the ORIGINAL a conversion replaced (encrypt / decrypt). The
 * user may review them and delete the ones they choose, never automatically.
 * Which ones may ever be deleted is decided here:
 *  - 'replaced'  : the video's current file exists and is the other kind
 *                  (encrypted vs plain). Deletable, but only after the
 *                  service PROVES the current file holds the same video.
 *  - 'no-video'  : no library row uses it. Deletable only on an explicit,
 *                  separate confirmation (it may be the only copy).
 *  - 'in-trash'  : the video is in the in-app trash, which can restore it
 *                  from this file. Never deletable here (the trash purge is).
 *  - 'only-copy' : the video's current file is gone; this is all that is
 *                  left (the boot sweep restores it). Never deletable.
 *  - 'in-use'    : the row's current file IS this file. Never deletable.
 *  - 'unverifiable': cannot be compared with the current file. Never deletable.
 */
export type HeldState =
  | 'replaced'
  | 'no-video'
  | 'in-trash'
  | 'only-copy'
  | 'in-use'
  | 'unverifiable';

export type HeldReviewRow = {
  storage: string;
  currentFileExists: boolean;
  /** Is the row's current file encrypted (MRLV)? */
  rowEncrypted: boolean;
  /** The row's current file is the held file itself. */
  usesHeldFile: boolean;
};

export function classifyHeld(input: {
  heldEncrypted: boolean;
  row: HeldReviewRow | null;
  trashed: boolean;
}): HeldState {
  if (input.trashed) {
    return 'in-trash';
  }
  if (!input.row) {
    return 'no-video';
  }
  if (input.row.usesHeldFile) {
    return 'in-use';
  }
  if (input.row.storage !== 'private') {
    return 'unverifiable';
  }
  if (!input.row.currentFileExists) {
    return 'only-copy';
  }
  if (input.heldEncrypted === input.row.rowEncrypted) {
    return 'unverifiable';
  }
  return 'replaced';
}

/** Can the user be OFFERED a delete button for this state? */
export function isDeletable(state: HeldState): boolean {
  return state === 'replaced' || state === 'no-video';
}

/** Needs the stronger "this may be the only copy" confirmation. */
export function needsStrongConfirm(state: HeldState): boolean {
  return state === 'no-video';
}
