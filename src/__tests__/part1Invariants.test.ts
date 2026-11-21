import { planSync, type CollectedEntry } from '../domain/syncDiff';
import type { VideoRow, VideoScanInput } from '../data/types';
import {
  computeFolderCounts,
  computePseudoCounts,
  unseenBadgeLabel,
} from '../state/libraryStore';
import {
  nextPosition,
  usableFolderVideoIds,
  sanitizeUserFolderName,
  newUserFolderId,
} from '../domain/userFolders';
import { isLibraryVisible } from '../domain/visibility';

/**
 * PART-1 audit (Phase 3) — randomized/property-based invariant tests for the
 * three most critical data/store modules. Deterministic PRNG (mulberry32) so
 * failures are reproducible from the printed seed.
 */

let rngState = 0x9e3779b9;
function rand(): number {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randInt(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

// ── fixtures ────────────────────────────────────────────────────────────────

function makeScan(id: string, fingerprint?: string): VideoScanInput {
  const fp = fingerprint ?? `fp-${randInt(0, 4)}`;
  return {
    id,
    uri: `content://media/${id}`,
    filename: `v-${fp}.mp4`,
    folder_id: rand() < 0.5 ? 'cam' : 'unsorted',
    duration_ms: randInt(1000, 90000),
    width: 1080,
    height: 1920,
    file_created_at: randInt(1_000_000_000, 2_000_000_000),
    file_modified_at: randInt(1_000_000_000, 2_000_000_000),
  };
}

function makeRow(id: string, over: Partial<VideoRow> = {}): VideoRow {
  return {
    id,
    uri: `content://media/${id}`,
    filename: `v-fp-${id}.mp4`,
    folder_id: 'cam',
    duration_ms: 10000,
    width: 1080,
    height: 1920,
    file_created_at: 1_500_000_000,
    file_modified_at: 1_500_000_000,
    added_to_library_at: 1_500_000_000,
    is_missing: 0,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    is_hidden: 0,
    storage: 'gallery',
    is_private: 0,
    custom_name: null,
    category: null,
    ...over,
  };
}

function makeCollected(id: string, fingerprint?: string): CollectedEntry {
  return { scan: makeScan(id, fingerprint), albumId: 'cam', albumTitle: 'Camera' };
}

// ── 1. planSync partition invariants (domain/syncDiff) ─────────────────────

describe('planSync randomized invariants', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

  for (const seed of SEEDS) {
    it(`seed ${seed}: every scan lands in exactly one bucket; no row double-consumed`, () => {
      rngState = seed * 0x1234567 + 1;

      // Random overlap: rows both sides share partially; some fingerprints
      // collide to exercise the ambiguity rule.
      const nOld = randInt(3, 30);
      const nNew = randInt(3, 30);
      const rows: VideoRow[] = [];
      for (let i = 0; i < nOld; i += 1) {
        rows.push(makeRow(`old-${i}`, { is_missing: rand() < 0.3 ? 1 : 0 }));
      }
      const collected = new Map<string, CollectedEntry>();
      for (let i = 0; i < nNew; i += 1) {
        const shareWithOld = rand() < 0.4 && rows.length > 0;
        const old = rows[randInt(0, rows.length - 1)];
        collected.set(
          `new-${i}`,
          makeCollected(`new-${i}`, shareWithOld ? `fp-${old.id}` : undefined),
        );
      }
      // Some collected assets reuse an EXISTING id (present rows).
      for (let i = 0; i < 3 && rows.length > 0; i += 1) {
        const old = rows[randInt(0, rows.length - 1)];
        collected.set(old.id, makeCollected(old.id));
      }

      const plan = planSync(collected, rows);

      // INV-1: the four buckets partition the collected set (relink-new-side,
      // inserts, updates ∪ unchanged).
      const relinkedNewIds = new Set<string>();
      for (const r of plan.relinks) {
        const newId = r.scan.id;
        expect(relinkedNewIds.has(newId)).toBe(false); // INV-1a: unique
        relinkedNewIds.add(newId);
      }
      const insertIds = new Set(plan.inserts.map((s) => s.id));
      const updateIds = new Set(plan.updates.map((s) => s.id));
      for (const id of insertIds) {
        expect(relinkedNewIds.has(id)).toBe(false); // INV-1b: no overlap
        expect(updateIds.has(id)).toBe(false);
      }
      for (const id of updateIds) {
        expect(relinkedNewIds.has(id)).toBe(false);
      }
      // INV-1c: relinked new ids must NOT already exist as rows.
      const rowIds = new Set(rows.map((r) => r.id));
      for (const id of relinkedNewIds) {
        expect(rowIds.has(id)).toBe(false);
      }

      // INV-2: every old id is consumed at most once by a relink.
      const consumedOld = new Set<string>();
      for (const r of plan.relinks) {
        expect(consumedOld.has(r.oldId)).toBe(false);
        consumedOld.add(r.oldId);
        expect(r.oldId).not.toBe(r.scan.id);
      }

      // INV-3: missingIds contains only ABSENT, not-consumed, not-yet-missing rows.
      const missingSet = new Set(plan.missingIds);
      for (const id of missingSet) {
        const row = rows.find((r) => r.id === id);
        expect(row).toBeDefined();
        expect(collected.has(id)).toBe(false); // absent from the scan
        expect(consumedOld.has(id)).toBe(false); // not relinked away
        expect(row?.is_missing).toBe(0); // wasn't already missing
      }
      for (const row of rows) {
        const absent = !collected.has(row.id);
        const notConsumed = !consumedOld.has(row.id);
        if (absent && notConsumed && row.is_missing === 0) {
          expect(missingSet.has(row.id)).toBe(true); // INV-3b: complete
        }
      }

      // INV-4: inserts/updates reference collected scans only.
      for (const s of [...plan.inserts, ...plan.updates]) {
        expect(collected.has(s.id)).toBe(true);
        expect(relinkedNewIds.has(s.id)).toBe(false);
      }

      // INV-5: relink fingerprints match exactly one absent row (ambiguity
      // never relinks) — recompute the match count per relink.
      for (const r of plan.relinks) {
        const candidates = rows.filter(
          (row) =>
            !collected.has(row.id) &&
            row.filename === r.scan.filename &&
            row.duration_ms === r.scan.duration_ms &&
            row.width === r.scan.width &&
            row.height === r.scan.height,
        );
        expect(candidates.length).toBe(1);
      }
    });
  }

  it('two new assets sharing one absent row fingerprint: exactly one relink, the other inserts', () => {
    const rows = [makeRow('a', { filename: 'same.mp4' })];
    const mkTwin = (id: string): CollectedEntry => ({
      scan: {
        ...makeScan(id),
        filename: 'same.mp4',
        duration_ms: rows[0].duration_ms,
        width: rows[0].width,
        height: rows[0].height,
      },
      albumId: 'cam',
      albumTitle: 'Camera',
    });
    const collected = new Map<string, CollectedEntry>([
      ['n1', mkTwin('n1')],
      ['n2', mkTwin('n2')],
    ]);
    const plan = planSync(collected, rows);
    expect(plan.relinks).toHaveLength(1);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.missingIds).toHaveLength(0);
  });

  it('two absent rows sharing a fingerprint: ambiguous, no relink, both go missing', () => {
    const rows = [makeRow('a', { filename: 'same.mp4' }), makeRow('b', { filename: 'same.mp4' })];
    const collected = new Map<string, CollectedEntry>([
      ['n1', makeCollected('n1', 'x')],
    ]);
    const plan = planSync(collected, rows);
    expect(plan.relinks).toHaveLength(0);
    expect(plan.missingIds).toHaveLength(2);
  });
});

// ── 2. derived counts invariants (libraryStore pure helpers) ───────────────

describe('computeFolderCounts / computePseudoCounts randomized invariants', () => {
  const SEEDS = [11, 12, 13];

  for (const seed of SEEDS) {
    it(`seed ${seed}: counts equal the real item counts`, () => {
      rngState = seed * 0xabcdef + 7;
      const videos = new Map<string, VideoRow>();
      const n = randInt(0, 200);
      for (let i = 0; i < n; i += 1) {
        videos.set(
          `v${i}`,
          makeRow(`v${i}`, {
            folder_id: rand() < 0.5 ? 'f1' : 'f2',
            is_seen: rand() < 0.5 ? 1 : 0,
            liked: rand() < 0.3 ? 1 : 0,
            is_hidden: rand() < 0.2 ? 1 : 0,
            storage: rand() < 0.2 ? 'private' : 'gallery',
            is_missing: rand() < 0.1 ? 1 : 0,
          }),
        );
      }

      const counts = computeFolderCounts(videos);
      const pseudo = computePseudoCounts(videos);

      // Recompute by brute force with the same visibility rule.
      let allTotal = 0;
      let allUnseen = 0;
      let likedTotal = 0;
      let likedUnseen = 0;
      const perFolder: Record<string, { total: number; unseen: number }> = {};
      for (const v of videos.values()) {
        if (!isLibraryVisible(v)) {
          continue;
        }
        allTotal += 1;
        if (v.is_seen === 0) {
          allUnseen += 1;
        }
        if (v.liked === 1) {
          likedTotal += 1;
          if (v.is_seen === 0) {
            likedUnseen += 1;
          }
        }
        const c = perFolder[v.folder_id] ?? { total: 0, unseen: 0 };
        c.total += 1;
        if (v.is_seen === 0) {
          c.unseen += 1;
        }
        perFolder[v.folder_id] = c;
      }

      expect(pseudo.all).toEqual({ total: allTotal, unseen: allUnseen });
      expect(pseudo.liked).toEqual({ total: likedTotal, unseen: likedUnseen });
      expect(counts).toEqual(perFolder); // exact map equality with brute force

      // Structural invariants.
      expect(allUnseen).toBeLessThanOrEqual(allTotal);
      expect(likedUnseen).toBeLessThanOrEqual(likedTotal);
      for (const c of Object.values(counts)) {
        expect(c.unseen).toBeLessThanOrEqual(c.total);
        expect(c.total).toBeGreaterThanOrEqual(0);
      }

      // Badge equals the unseen pool (or "99+" beyond the cap, or none at 0).
      const label = unseenBadgeLabel(videos);
      if (allUnseen === 0) {
        expect(label).toBeUndefined();
      } else if (allUnseen > 99) {
        expect(label).toBe('99+');
      } else {
        expect(label).toBe(String(allUnseen));
      }
    });
  }
});

// ── 3. user-folder membership invariants (domain/userFolders) ──────────────

describe('userFolders randomized invariants', () => {
  const SEEDS = [21, 22, 23];

  for (const seed of SEEDS) {
    it(`seed ${seed}: positions strictly increase; usable filter drops exactly missing/hidden`, () => {
      rngState = seed * 0x99991 + 3;

      // Position allocation over several batches.
      let currentMax = randInt(-5, 10);
      const seenPositions = new Set<number>();
      for (let batch = 0; batch < 10; batch += 1) {
        const size = randInt(1, 8);
        const positions: number[] = [];
        for (let i = 0; i < size; i += 1) {
          const p = nextPosition(currentMax, i);
          positions.push(p);
          expect(seenPositions.has(p)).toBe(false); // INV: never reused
          seenPositions.add(p);
        }
        currentMax = positions[positions.length - 1];
        // INV: batch positions are consecutive and above the old max.
        for (let i = 0; i < size; i += 1) {
          expect(positions[i]).toBe(currentMax - (size - 1 - i));
        }
      }

      // usableFolderVideoIds: order preserved, exactly the usable ids kept.
      const videos = new Map<string, { is_missing: number; is_hidden: number }>();
      const ids: string[] = [];
      const expected: string[] = [];
      const n = randInt(0, 50);
      for (let i = 0; i < n; i += 1) {
        const id = `id${i}`;
        ids.push(id);
        const missing = rand() < 0.25;
        const hidden = rand() < 0.25;
        videos.set(id, { is_missing: missing ? 1 : 0, is_hidden: hidden ? 1 : 0 });
        if (!missing && !hidden) {
          expected.push(id);
        }
      }
      // Some ids resolve to nothing (stale).
      ids.push('stale-1', 'stale-2');
      expect(usableFolderVideoIds(ids, videos)).toEqual(expected);
    });
  }

  it('sanitizeUserFolderName: <= 40 chars, no leading space, no double spaces', () => {
    rngState = 777;
    for (let i = 0; i < 200; i += 1) {
      const len = randInt(0, 60);
      let raw = '';
      for (let j = 0; j < len; j += 1) {
        raw += ['a', ' ', '  b', '\t', 'إ', 'ن', ' ', 'c'][randInt(0, 7)];
      }
      const out = sanitizeUserFolderName(raw);
      expect(out.length).toBeLessThanOrEqual(40);
      // Collapsed: no two consecutive whitespace chars anywhere.
      expect(out).toBe(out.replace(/\s+/g, ' '));
      // Trimmed at the start (a trailing space can only survive at the
      // 40-char cap, which the documented trim-then-slice contract allows).
      expect(out.startsWith(' ')).toBe(false);
      if (out.length < 40) {
        expect(out.endsWith(' ')).toBe(false);
      }
    }
  });

  it('newUserFolderId: unique and well-formed across 1000 mints', () => {
    // The id is `ms timestamp + 16-bit random tail`. Real folders are created
    // one at a time (a human tapping), so each mint lands in a different ms.
    // A tight loop would mint hundreds of ids inside ONE ms, where a 16-bit
    // tail collides by the birthday bound (~7 expected per 1000) — which made
    // this test fail intermittently on fast CI runners. The clock therefore
    // advances 1 ms per mint, modelling real use deterministically.
    const nowSpy = jest.spyOn(Date, 'now');
    const base = 1_700_000_000_000;
    const seen = new Set<string>();
    try {
      for (let i = 0; i < 1000; i += 1) {
        nowSpy.mockReturnValue(base + i);
        const id = newUserFolderId();
        expect(id).toMatch(/^uf_[0-9a-z]+_[0-9a-f]{4}$/);
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    } finally {
      nowSpy.mockRestore();
    }
    expect(seen.size).toBe(1000);
  });
});
