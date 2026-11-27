import { decideHeld, heldFileName, heldIdFor, parseHeldName, HOLD_RETENTION_MS } from '../domain/originalHold';

describe('held original naming', () => {
  it('round-trips the video id, time and file name', () => {
    const n = heldFileName('v-abc_1', 1760000000000, 'clip one.mp4');
    expect(parseHeldName(n)).toEqual({
      videoId: 'v-abc~5f~1',
      heldAt: 1760000000000,
      filename: 'clip_one.mp4',
    });
  });
  it('ignores unknown files', () => {
    expect(parseHeldName('random.txt')).toBeNull();
  });
});

describe('decideHeld', () => {
  const now = 2_000_000_000_000;
  it('restores when the converted file is gone, even inside the retention', () => {
    expect(decideHeld({ now, heldAt: now - 1000, row: { currentFileExists: false } })).toBe('restore');
  });
  it('keeps while the retention has not passed', () => {
    expect(decideHeld({ now, heldAt: now - 1000, row: { currentFileExists: true } })).toBe('keep');
    expect(decideHeld({ now, heldAt: now - 1000, row: null })).toBe('keep');
  });
  it('deletes only after the retention and only when nothing needs it', () => {
    const heldAt = now - HOLD_RETENTION_MS - 1;
    expect(decideHeld({ now, heldAt, row: { currentFileExists: true } })).toBe('delete');
    expect(decideHeld({ now, heldAt, row: null })).toBe('delete');
    expect(decideHeld({ now, heldAt, row: { currentFileExists: false } })).toBe('restore');
  });
});

describe('8.0.0 S4: the retention is 24 hours', () => {
  const now = 2_000_000_000_000;
  const H = 60 * 60 * 1000;
  it('is exactly 24 h', () => {
    expect(HOLD_RETENTION_MS).toBe(24 * H);
  });
  it('keeps at 23 h, queues the delete at 24 h, and restores whenever the converted file is gone', () => {
    const row = { currentFileExists: true };
    expect(decideHeld({ now, heldAt: now - 23 * H, row })).toBe('keep');
    expect(decideHeld({ now, heldAt: now - 24 * H, row })).toBe('delete');
    expect(decideHeld({ now, heldAt: now - 1 * H, row: { currentFileExists: false } })).toBe('restore');
    expect(decideHeld({ now, heldAt: now - 30 * H, row: { currentFileExists: false } })).toBe('restore');
  });
});

describe('8.0.0 F2: a trashed (user-deleted) video is never restored', () => {
  const now = 2_000_000_000_000;
  it('keeps instead of restoring when the video is in the trash', () => {
    expect(decideHeld({ now, heldAt: now - 1000, row: { currentFileExists: false }, trashed: true })).toBe('keep');
    expect(
      decideHeld({ now, heldAt: now - HOLD_RETENTION_MS - 1, row: { currentFileExists: false }, trashed: true }),
    ).toBe('keep');
  });
  it('heldIdFor matches the id inside a held name', () => {
    expect(parseHeldName(heldFileName('a_b c', 1760000000000, 'x.mp4'))?.videoId).toBe(heldIdFor('a_b c'));
  });
});

describe('heldIdFor is non-lossy (R2 H7)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { heldIdFor, decodeHeldId, heldFileName, parseHeldName } = require('../domain/originalHold');
  it('different ids never share a held id and decode back', () => {
    const ids = ['a.b', 'a-b', 'a_b', 'a__b', 'a/b', 'a:b', 'é', 'orphan'];
    const enc: string[] = ids.map(heldIdFor);
    expect(new Set(enc).size).toBe(ids.length);
    ids.forEach((id, i) => expect(decodeHeldId(enc[i])).toBe(id));
    expect(enc.some((e) => e.includes('__'))).toBe(false);
  });
  it('a name built from an awkward id parses back to the same id', () => {
    const n = heldFileName('a__b.c', 1700000000000, 'x.mp4');
    const p = parseHeldName(n);
    expect(decodeHeldId(p.videoId)).toBe('a__b.c');
  });
});
