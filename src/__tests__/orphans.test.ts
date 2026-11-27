import { orphanSweepIsSafe, findOrphanPrivateFiles, ORPHAN_GRACE_MS } from '../domain/orphans';

describe('domain/orphans.findOrphanPrivateFiles (v3.3)', () => {
  const referenced = new Set(['file://docs/myreels-vault/a.mp4']);

  it('flags an old, unreferenced file as an orphan', () => {
    const orphans = findOrphanPrivateFiles(
      [
        { uri: 'file://docs/myreels-vault/a.mp4', ageMs: ORPHAN_GRACE_MS * 10 },
        { uri: 'file://docs/myreels-vault/stray.mp4', ageMs: ORPHAN_GRACE_MS * 10 },
      ],
      referenced,
    );
    expect(orphans).toEqual(['file://docs/myreels-vault/stray.mp4']);
  });

  it('never flags a referenced file', () => {
    const orphans = findOrphanPrivateFiles(
      [{ uri: 'file://docs/myreels-vault/a.mp4', ageMs: ORPHAN_GRACE_MS * 100 }],
      referenced,
    );
    expect(orphans).toEqual([]);
  });

  it('never flags a fresh file (its row may be mid-insert)', () => {
    const orphans = findOrphanPrivateFiles(
      [{ uri: 'file://docs/myreels-vault/new.mp4', ageMs: ORPHAN_GRACE_MS - 1 }],
      referenced,
    );
    expect(orphans).toEqual([]);
  });

  it('never flags a file with an unreadable mtime', () => {
    const orphans = findOrphanPrivateFiles(
      [{ uri: 'file://docs/myreels-vault/mystery.mp4', ageMs: null }],
      referenced,
    );
    expect(orphans).toEqual([]);
  });
});

describe('orphanSweepIsSafe (8.0.0)', () => {
  it('is safe with nothing to park', () => {
    expect(orphanSweepIsSafe({ rowCount: 0, listedCount: 5, orphanCount: 0 })).toBe(true);
  });
  it('is unsafe with an empty library', () => {
    expect(orphanSweepIsSafe({ rowCount: 0, listedCount: 5, orphanCount: 2 })).toBe(false);
  });
  it('is unsafe when more than half would be orphaned, safe at exactly half', () => {
    expect(orphanSweepIsSafe({ rowCount: 3, listedCount: 4, orphanCount: 3 })).toBe(false);
    expect(orphanSweepIsSafe({ rowCount: 3, listedCount: 4, orphanCount: 2 })).toBe(true);
  });
});
