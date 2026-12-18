/**
 * 8.0.0 — the user's own "clean held files" review. PURE.
 *
 * A held file is the ORIGINAL a conversion replaced (encrypt / decrypt).
 * 8.3.6 — the user's decision is the authority: EVERY held file can be deleted
 * once he confirms; the state below only describes it and decides which
 * warning he sees, never whether the delete is allowed.
 *  - 'replaced'  : the video's current file exists and is the other kind
 *                  (encrypted vs plain).
 *  - 'no-video'  : no library row uses it (it may be the only copy).
 *  - 'in-trash'  : the video is in the in-app trash, which can restore it
 *                  from this file.
 *  - 'only-copy' : the video's current file is gone; this is all that is
 *                  left (the boot sweep restores it).
 *  - 'in-use'    : the row's current file IS this file.
 *  - 'unverifiable': cannot be compared with the current file.
 */
export type HeldState =
  | 'replaced'
  | 'no-video'
  | 'in-trash'
  | 'only-copy'
  | 'in-use'
  | 'unverifiable';

/**
 * 8.3.5 — the numbers the screen shows before anything runs, and the shape of
 * the run log. PURE.
 */
export type HeldSummary = {
  total: number;
  totalBytes: number;
  /** 'replaced': a library row points at the other copy. */
  eligible: number;
  eligibleBytes: number;
  /** 'no-video': parked with no row (orphan sweep, marker files). */
  orphan: number;
  orphanBytes: number;
  /** in trash / only copy / in use / unverifiable. */
  blocked: number;
  blockedBytes: number;
};

export function summarizeHeld(
  items: readonly { state: HeldState; sizeBytes: number }[],
): HeldSummary {
  const out: HeldSummary = {
    total: 0,
    totalBytes: 0,
    eligible: 0,
    eligibleBytes: 0,
    orphan: 0,
    orphanBytes: 0,
    blocked: 0,
    blockedBytes: 0,
  };
  for (const item of items) {
    const bytes = Number.isFinite(item.sizeBytes) ? Math.max(0, item.sizeBytes) : 0;
    out.total += 1;
    out.totalBytes += bytes;
    if (item.state === 'replaced') {
      out.eligible += 1;
      out.eligibleBytes += bytes;
    } else if (item.state === 'no-video') {
      out.orphan += 1;
      out.orphanBytes += bytes;
    } else {
      out.blocked += 1;
      out.blockedBytes += bytes;
    }
  }
  return out;
}

/** What the pre-delete proof said. NEVER blocks a delete the user asked for. */
export type HeldProof = 'identical' | 'differs' | 'no-other-copy' | 'unverifiable';

export type HeldProofCounts = {
  identical: number;
  differs: number;
  none: number;
  unknown: number;
};

export type HeldRunLog = {
  at: number;
  deleted: number;
  bytes: number;
  kept: { reason: HeldKeepReason; count: number }[];
  /** What the proof said for each file the run deleted (it never blocked). */
  proofs: HeldProofCounts;
};

/** 8.3.6 — the only ways a delete can fail now: the uri did not name a file
 *  inside the hold folder, the file was gone, the session was a decoy, or the
 *  file system refused. No state of a held file blocks it, so there is no
 *  «not eligible» reason left. */
export type HeldKeepReason = 'kept-outside' | 'decoy' | 'missing' | 'error';

/** The order the kept reasons are listed in. */
export const HELD_KEEP_ORDER: readonly HeldKeepReason[] = [
  'kept-outside',
  'decoy',
  'missing',
  'error',
];

export function summarizeHeldRun(input: {
  at: number;
  deleted: number;
  deletedBytes: number;
  kept: readonly HeldKeepReason[];
  proofs?: readonly HeldProof[];
}): HeldRunLog {
  const proofs: HeldProofCounts = { identical: 0, differs: 0, none: 0, unknown: 0 };
  for (const proof of input.proofs ?? []) {
    if (proof === 'identical') {
      proofs.identical += 1;
    } else if (proof === 'differs') {
      proofs.differs += 1;
    } else if (proof === 'no-other-copy') {
      proofs.none += 1;
    } else {
      proofs.unknown += 1;
    }
  }
  const counts = new Map<HeldKeepReason, number>();
  for (const reason of input.kept) {
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return {
    at: input.at,
    deleted: Math.max(0, Math.floor(input.deleted)),
    bytes: Number.isFinite(input.deletedBytes) ? Math.max(0, input.deletedBytes) : 0,
    kept: HELD_KEEP_ORDER.filter((reason) => (counts.get(reason) ?? 0) > 0).map((reason) => ({
      reason,
      count: counts.get(reason) ?? 0,
    })),
    proofs,
  };
}

/**
 * The video id inside an orphan-parked encrypted original.
 *
 * The orphan sweep parks a private file under the id `orphan`, keeping the
 * original file name: `orphan__<ms>__m_<videoId>.mrlv`. That name is the only
 * thing that can tie such a file to a row, so it is read here, conservatively:
 * anything that is not exactly the migration's `m_<id>.mrlv` shape answers
 * null and can never be «matched».
 */
export function orphanVideoId(filename: string): string | null {
  const m = /^m_([A-Za-z0-9_-]{1,48})\.mrlv$/.exec(filename);
  return m ? (m[1] as string) : null;
}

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

/** 8.3.6 — every state is deletable: the state only decides how the file is
 *  described on screen and whether the stronger warning is shown, never
 *  whether the delete is allowed (the user's own decision). */

/** Needs the stronger "this may be the only copy" confirmation. */
export function needsStrongConfirm(state: HeldState): boolean {
  return state === 'no-video';
}
