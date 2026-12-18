import { summarizeHeld, summarizeHeldRun, orphanVideoId } from '../domain/heldReview';
import { pickLargeEncryptedVideos, LARGE_VIDEO_MIN_BYTES } from '../domain/playbackCache';

/**
 * 8.3.5 — the numbers the held-files screen shows, the run log it records, the
 * id it can read out of an orphan-parked copy, and the large-video picker that
 * runs after the password. PURE.
 */
describe('summarizeHeld', () => {
  const item = (state: string, sizeBytes: number) => ({ state: state as never, sizeBytes });

  it('splits the hold folder into the three groups the screen draws', () => {
    const summary = summarizeHeld([
      item('replaced', 100),
      item('replaced', 200),
      item('no-video', 300),
      item('in-trash', 10),
      item('only-copy', 20),
      item('in-use', 30),
      item('unverifiable', 40),
    ]);
    expect(summary.total).toBe(7);
    expect(summary.totalBytes).toBe(700);
    expect(summary.eligible).toBe(2);
    expect(summary.eligibleBytes).toBe(300);
    expect(summary.orphan).toBe(1);
    expect(summary.orphanBytes).toBe(300);
    expect(summary.blocked).toBe(4);
    expect(summary.blockedBytes).toBe(100);
  });

  it('never counts a broken size as negative space', () => {
    const summary = summarizeHeld([item('replaced', Number.NaN), item('replaced', -5)]);
    expect(summary.eligibleBytes).toBe(0);
  });
});

describe('summarizeHeldRun', () => {
  it('groups the kept reasons in a fixed order and keeps the freed bytes', () => {
    const log = summarizeHeldRun({
      at: 1,
      deleted: 3,
      deletedBytes: 900,
      kept: ['kept-state', 'kept-unverified', 'kept-state'],
    });
    expect(log.deleted).toBe(3);
    expect(log.bytes).toBe(900);
    expect(log.kept).toEqual([
      { reason: 'kept-unverified', count: 1 },
      { reason: 'kept-state', count: 2 },
    ]);
  });

  it('a run that deleted everything has no kept lines', () => {
    expect(summarizeHeldRun({ at: 1, deleted: 2, deletedBytes: 5, kept: [] }).kept).toEqual([]);
  });

  it('records what the proof said for every deleted file, without blocking', () => {
    const log = summarizeHeldRun({
      at: 1,
      deleted: 4,
      deletedBytes: 10,
      kept: [],
      proofs: ['identical', 'differs', 'no-other-copy', 'unverifiable'],
    });
    expect(log.deleted).toBe(4);
    expect(log.proofs).toEqual({ identical: 1, differs: 1, none: 1, unknown: 1 });
  });

  it('a run with no proofs recorded shows zeros, never a guess', () => {
    expect(summarizeHeldRun({ at: 1, deleted: 0, deletedBytes: 0, kept: [] }).proofs).toEqual({
      identical: 0,
      differs: 0,
      none: 0,
      unknown: 0,
    });
  });
});

describe('orphanVideoId', () => {
  it('reads the id out of an orphan-parked encrypted copy', () => {
    expect(orphanVideoId('m_3f2a-11bd_9.mrlv')).toBe('3f2a-11bd_9');
  });

  it('answers null for anything that is not that exact shape', () => {
    expect(orphanVideoId('.nomedia')).toBeNull();
    expect(orphanVideoId('m_abc.mp4')).toBeNull();
    expect(orphanVideoId('holiday clip.mp4')).toBeNull();
    expect(orphanVideoId('m_.mrlv')).toBeNull();
  });
});

describe('pickLargeEncryptedVideos', () => {
  const row = (id: string, over: Partial<Parameters<typeof pickLargeEncryptedVideos>[0][0]> = {}) => ({
    id,
    uri: `file:///x/${id}.mrlv`,
    sizeBytes: 200 * 1024 * 1024,
    isEncrypted: true,
    visible: true,
    missing: false,
    createdAt: 1,
    ...over,
  });

  it('picks encrypted videos above the threshold, newest first, at most two', () => {
    const picked = pickLargeEncryptedVideos([
      row('a', { createdAt: 1 }),
      row('b', { createdAt: 3 }),
      row('c', { createdAt: 2 }),
    ]);
    expect(picked.map((r) => r.id)).toEqual(['b', 'c']);
  });

  it('ignores small, plaintext, hidden and missing videos', () => {
    const picked = pickLargeEncryptedVideos([
      row('small', { sizeBytes: LARGE_VIDEO_MIN_BYTES }),
      row('plain', { isEncrypted: false }),
      row('hidden', { visible: false }),
      row('gone', { missing: true }),
    ]);
    expect(picked).toEqual([]);
  });

  it('takes exactly the videos just above the threshold', () => {
    const picked = pickLargeEncryptedVideos([
      row('just', { sizeBytes: LARGE_VIDEO_MIN_BYTES + 1 }),
    ]);
    expect(picked.map((r) => r.id)).toEqual(['just']);
  });
});
