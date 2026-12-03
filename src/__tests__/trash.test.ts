import {
  MAX_PLAUSIBLE_CLOCK_STEP_MS,
  TRASH_RETENTION_MS,
  areaFromUri,
  clockLooksJumped,
  expiredTrashItems,
  trashDaysLeft,
  trashRemainingMs,
  type TrashItem,
} from '../domain/trash';

const item = (id: string, deletedAt: number): TrashItem => ({
  video_id: id,
  trash_uri: `file:///t/${id}.mp4`,
  filename: `${id}.mp4`,
  original_storage: 'gallery',
  original_uri: 'content://x',
  size_bytes: 10,
  deleted_at: deletedAt,
});

describe('trash rules', () => {
  const t0 = 1_000_000_000_000;
  it('keeps items for exactly 7 days', () => {
    expect(TRASH_RETENTION_MS).toBe(7 * 86_400_000);
    expect(trashRemainingMs(t0, t0)).toBe(TRASH_RETENTION_MS);
    expect(trashRemainingMs(t0, t0 + TRASH_RETENTION_MS + 5)).toBe(0);
  });
  it('days left rounds up: 7 when fresh, 1 on the last day', () => {
    expect(trashDaysLeft(t0, t0)).toBe(7);
    expect(trashDaysLeft(t0, t0 + 6.5 * 86_400_000)).toBe(1);
    expect(trashDaysLeft(t0, t0 + 8 * 86_400_000)).toBe(0);
  });
  it('selects only expired items', () => {
    const items = [item('a', t0), item('b', t0 + 6 * 86_400_000)];
    const now = t0 + TRASH_RETENTION_MS;
    expect(expiredTrashItems(items, now).map((i) => i.video_id)).toEqual(['a']);
  });
  it('maps a uri back to its private area', () => {
    expect(areaFromUri('file:///d/myreels-vault/a.mp4')).toBe('vault');
    expect(areaFromUri('file:///d/myreels-private/a.mp4')).toBe('private');
    expect(areaFromUri('file:///other/a.mp4')).toBe('private');
  });
  it('L12: a moved wall clock is not time passing', () => {
    // First run / no usable reading is not a jump.
    expect(clockLooksJumped(0, t0)).toBe(false);
    expect(clockLooksJumped(Number.NaN, t0)).toBe(false);
    // An ordinary gap (the phone was off overnight) is fine.
    expect(clockLooksJumped(t0, t0 + 20 * 60 * 60 * 1000)).toBe(false);
    expect(clockLooksJumped(t0, t0 + MAX_PLAUSIBLE_CLOCK_STEP_MS)).toBe(false);
    // A forward jump — the one that used to empty the 7-day trash at boot.
    expect(clockLooksJumped(t0, t0 + 30 * 86_400_000)).toBe(true);
    // And a backwards one.
    expect(clockLooksJumped(t0, t0 - 60_000)).toBe(true);
  });
  it('L7: never answers with the area the boot purge wipes', () => {
    // myreels-downloads is deleted at every boot, so a restore that landed
    // there looked successful and was gone by the next launch.
    expect(areaFromUri('file:///d/myreels-downloads/a.mp4')).toBe('private');
  });
});
