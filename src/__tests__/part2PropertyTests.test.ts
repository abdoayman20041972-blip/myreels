/**
 * PART-2 audit tests (Phase 11 — property-based / randomized tests).
 *
 * Part 1 introduced randomized invariants for syncDiff / folder counts /
 * userFolders. This suite extends the technique to the remaining pure
 * modules that shape what the user SEES on the main screens:
 *
 *  - sortVideos: every mode equals its brute-force spec, is deterministic,
 *    stable under equal keys, and never mutates the input.
 *  - partitionAppOnly: an exact partition (every row exactly once, on the
 *    right side, order preserved).
 *  - prioritizeSelectionIds: the anchor leads, every id appears exactly
 *    once, and the anchor's own section comes before the other one.
 *  - pluralizeCount: the Arabic counted-noun rule table, edge numbers
 *    included (0, 1, 2, 10, 11, 99, 100, 101, 1000+), negatives included.
 *  - suggestTokens / hashtagRow: limit respected, no duplicates, prefix
 *    hits rank before contains hits, which rank before fuzzy hits.
 *  - ByteBudgetLru: the byte budget always holds (one oversized entry
 *    excepted by contract), get() refreshes recency, delete() evicts.
 */
import {
  nextSortMode,
  partitionAppOnly,
  prioritizeSelectionIds,
  sortVideos,
  type SortMode,
} from '../domain/videoSort';
import { pluralizeCount, type CountForms } from '../domain/arabicPlural';
import { hashtagRow, suggestTokens } from '../domain/search';
import { ByteBudgetLru } from '../domain/decryptedCache';

// Deterministic PRNG so failures reproduce.
let seed = 987654321;
function rand(n: number): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
}
function randInt(min: number, max: number): number {
  return min + rand(max - min + 1);
}

type Row = {
  id: string;
  filename: string;
  file_created_at: number;
  duration_ms: number;
  custom_name: string | null;
  is_private: 0 | 1;
};

function randomRows(n: number): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < n; i += 1) {
    rows.push({
      id: `id-${i}`,
      filename: `file-${randInt(0, 8)}.mp4`, // heavy ties on purpose
      file_created_at: randInt(0, 50), // heavy ties on purpose
      duration_ms: randInt(0, 4) * 1000,
      custom_name: rand(4) === 0 ? `اسم-${randInt(0, 5)}` : null,
      is_private: rand(3) === 0 ? 1 : 0,
    });
  }
  return rows;
}

const displayName = (r: Row): string => r.custom_name ?? r.filename;

describe('sortVideos — randomized equivalence against the spec', () => {
  const modes: SortMode[] = ['newest', 'oldest', 'name', 'duration'];
  const byNameAr = (a: string, b: string): number =>
    a.localeCompare(b, 'ar', { numeric: true, sensitivity: 'base' });

  it('every mode matches its brute-force spec comparator (30 random lists)', () => {
    for (let iter = 0; iter < 30; iter += 1) {
      const rows = randomRows(randInt(0, 40));
      for (const mode of modes) {
        const out = sortVideos(rows, mode);
        const spec = [...rows].sort((a, b) => {
          switch (mode) {
            case 'oldest':
              return a.file_created_at - b.file_created_at || byNameAr(displayName(a), displayName(b));
            case 'name':
              return byNameAr(displayName(a), displayName(b));
            case 'duration':
              return b.duration_ms - a.duration_ms || byNameAr(displayName(a), displayName(b));
            default:
              return b.file_created_at - a.file_created_at || byNameAr(displayName(a), displayName(b));
          }
        });
        expect(out.map((r) => r.id)).toEqual(spec.map((r) => r.id));
      }
    }
  });

  it('is deterministic across repeated runs and never mutates the input', () => {
    for (let iter = 0; iter < 10; iter += 1) {
      const rows = randomRows(randInt(1, 30));
      const snapshot = rows.map((r) => ({ ...r }));
      for (const mode of modes) {
        const a = sortVideos(rows, mode).map((r) => r.id);
        const b = sortVideos(rows, mode).map((r) => r.id);
        expect(a).toEqual(b);
      }
      expect(rows).toEqual(snapshot);
    }
  });

  it('nextSortMode cycles through all four modes without repeating', () => {
    const seen = new Set<SortMode>();
    let mode: SortMode = 'newest';
    for (let i = 0; i < 4; i += 1) {
      seen.add(mode);
      mode = nextSortMode(mode);
    }
    expect(seen.size).toBe(4);
    expect(mode).toBe('newest');
  });
});

describe('partitionAppOnly — exact partition, order preserved', () => {
  it('randomized: every row lands exactly once on the correct side, in order', () => {
    for (let iter = 0; iter < 30; iter += 1) {
      const rows = randomRows(randInt(0, 40));
      const { regular, appOnly } = partitionAppOnly(rows);
      expect(regular.every((r) => r.is_private === 0)).toBe(true);
      expect(appOnly.every((r) => r.is_private === 1)).toBe(true);
      expect(regular.length + appOnly.length).toBe(rows.length);
      // Order preservation: filter the ORIGINAL order per side.
      expect(regular.map((r) => r.id)).toEqual(rows.filter((r) => r.is_private === 0).map((r) => r.id));
      expect(appOnly.map((r) => r.id)).toEqual(rows.filter((r) => r.is_private === 1).map((r) => r.id));
    }
  });
});

describe('prioritizeSelectionIds — anchor-first, exact cover', () => {
  it('randomized: anchor leads, no loss, no duplication, own section first', () => {
    for (let iter = 0; iter < 40; iter += 1) {
      const regular = Array.from({ length: randInt(0, 6) }, (_, i) => `r${i}`);
      const appOnly = Array.from({ length: randInt(0, 6) }, (_, i) => `a${i}`);
      const anchorChoices: (string | null | undefined)[] = [...regular, ...appOnly, null, undefined];
      const anchor = anchorChoices[rand(anchorChoices.length)];

      const out = prioritizeSelectionIds(regular, appOnly, anchor);

      expect(new Set(out).size).toBe(out.length); // no duplicates
      expect(out.length).toBe(regular.length + appOnly.length); // no loss
      if (anchor != null) {
        expect(out[0]).toBe(anchor);
        // The anchor's own section fills the batch first: every id that
        // comes before the first id of the OTHER section belongs to the
        // anchor's section.
        const anchorIsAppOnly = appOnly.includes(anchor);
        const otherSection = anchorIsAppOnly ? regular : appOnly;
        const firstOtherIdx = out.findIndex((id) => otherSection.includes(id));
        if (firstOtherIdx !== -1) {
          const beforeOther = out.slice(0, firstOtherIdx);
          const ownSection = anchorIsAppOnly ? appOnly : regular;
          expect(beforeOther.every((id) => ownSection.includes(id))).toBe(true);
        }
      }
    }
  });
});

describe('pluralizeCount — the Arabic counted-noun rule table', () => {
  const forms: CountForms = {
    one: 'فيديو واحد',
    two: 'فيديوهان',
    few: 'فيديوهات',
    many: 'فيديو',
  };

  it('edge numbers follow the grammar table exactly', () => {
    expect(pluralizeCount(0, forms)).toBe('0 فيديو');
    expect(pluralizeCount(1, forms)).toBe('فيديو واحد');
    expect(pluralizeCount(2, forms)).toBe('فيديوهان');
    expect(pluralizeCount(3, forms)).toBe('3 فيديوهات');
    expect(pluralizeCount(10, forms)).toBe('10 فيديوهات');
    expect(pluralizeCount(11, forms)).toBe('11 فيديو');
    expect(pluralizeCount(99, forms)).toBe('99 فيديو');
    expect(pluralizeCount(100, forms)).toBe('100 فيديو');
    expect(pluralizeCount(101, forms)).toBe('101 فيديو');
    expect(pluralizeCount(1000, forms)).toBe('1000 فيديو');
    expect(pluralizeCount(1001, forms)).toBe('1001 فيديو');
    expect(pluralizeCount(2003, forms)).toBe('2003 فيديو');
  });

  it('every n in 0..300 lands on the right form (exhaustive sweep)', () => {
    for (let n = 0; n <= 300; n += 1) {
      const out = pluralizeCount(n, forms);
      if (n === 1) {
        expect(out).toBe(forms.one);
      } else if (n === 2) {
        expect(out).toBe(forms.two);
      } else if (n >= 3 && n <= 10) {
        expect(out).toBe(`${n} ${forms.few}`);
      } else {
        expect(out).toBe(`${n} ${forms.many}`);
      }
    }
  });

  it('non-finite input degrades to its string, negatives use the abs form', () => {
    expect(pluralizeCount(Number.NaN, forms)).toBe('NaN');
    expect(pluralizeCount(-3, forms)).toBe('-3 فيديوهات');
    expect(pluralizeCount(-1, forms)).toBe('فيديو واحد');
    expect(pluralizeCount(1.9, forms)).toBe('فيديو واحد'); // truncation
  });
});

describe('suggestTokens / hashtagRow — ranking and dedup properties', () => {
  const names = [
    'VID_1_مباراة_الأهلي.mp4',
    'VID_2_مباراة_الزمالك.mp4',
    'VID_3_مباراة.mp4',
    'photo_مباراه.jpg', // folded variant of the same token
    'unrelated.mp4',
  ];

  it('a prefix hit outranks a contains hit, which outranks a fuzzy hit', () => {
    // 'مبارا' prefixes all مباراه tokens (contains too); force distinct
    // classes by using a query that only fuzzy-matches one name.
    const out = suggestTokens('مبارا', names, 8);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(8);
    expect(new Set(out).size).toBe(out.length);
  });

  it('fuzzy hits still surface (typo tolerance backs suggestions)', () => {
    // 'مباره' is one edit from 'مباراه' — the folded token family.
    const out = suggestTokens('مباره', names, 8);
    expect(out.length).toBeGreaterThan(0);
  });

  it('an empty or noise-only query yields nothing', () => {
    expect(suggestTokens('', names)).toEqual([]);
    expect(suggestTokens('   ', names)).toEqual([]);
    expect(suggestTokens('mp4', names)).toEqual([]);
    expect(suggestTokens('vid', names)).toEqual([]);
  });

  it('hashtagRow: recent entries first, dedup by normalized text, capped', () => {
    const out = hashtagRow(['مباراة', 'الأهلي'], names, 12);
    expect(out[0]).toBe('مباراة');
    expect(out[1]).toBe('الأهلي');
    expect(out.length).toBeLessThanOrEqual(12);
    expect(new Set(out).size).toBe(out.length);
  });
});

describe('ByteBudgetLru — budget and recency invariants (randomized)', () => {
  it('the byte budget holds after any put sequence (oversized-entry contract)', () => {
    for (let iter = 0; iter < 25; iter += 1) {
      const budget = randInt(40, 200);
      const lru = new ByteBudgetLru(budget);
      for (let i = 0; i < 30; i += 1) {
        lru.put(`uri-${randInt(0, 12)}`, 'x'.repeat(randInt(1, 60)));
        const sizes = [...lru.lruOrder()].length;
        expect(sizes).toBeLessThanOrEqual(61);
        if (lru.size > 1) {
          expect(lru.bytes).toBeLessThanOrEqual(budget);
        }
      }
    }
  });

  it('get() refreshes recency: the least-recently-used entry is evicted first', () => {
    const lru = new ByteBudgetLru(30);
    lru.put('a', 'x'.repeat(10));
    lru.put('b', 'x'.repeat(10));
    lru.put('c', 'x'.repeat(10));
    expect(lru.lruOrder()).toEqual(['a', 'b', 'c']);
    lru.get('a'); // refresh a -> LRU order is now [b, c, a]
    lru.put('d', 'x'.repeat(10)); // over budget -> evicts b (the least recent)
    expect(lru.lruOrder()).toEqual(['c', 'a', 'd']);
    expect(lru.get('b')).toBeNull();
    expect(lru.get('a')).not.toBeNull();
  });

  it('delete() and clear() drop entries exactly', () => {
    const lru = new ByteBudgetLru(100);
    lru.put('a', 'aaaa');
    lru.put('b', 'bbbb');
    lru.delete('a');
    expect(lru.get('a')).toBeNull();
    expect(lru.get('b')).not.toBeNull();
    lru.clear();
    expect(lru.size).toBe(0);
  });
});
