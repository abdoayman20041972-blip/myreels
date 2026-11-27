import { decideHeld, heldFileName, heldIdFor, parseHeldName, HOLD_RETENTION_MS } from '../domain/originalHold';

describe('held original naming', () => {
  it('round-trips the video id, time and file name', () => {
    const n = heldFileName('v-abc_1', 1760000000000, 'clip one.mp4');
    expect(parseHeldName(n)).toEqual({
      videoId: 'v-abc-1',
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
