import {
  buildQueue,
  insertionIndex,
  insertIntoQueue,
  type QueueVideo,
} from '../domain/feedOrder';

function video(overrides: Partial<QueueVideo> & { id: string }): QueueVideo {
  return {
    isMissing: false,
    isHidden: false,
    isSeen: false,
    liked: false,
    likedAt: null,
    seenAt: null,
    fileCreatedAt: 1000,
    ...overrides,
  };
}

const SEED = 42;

describe('buildQueue.scope general', () => {
  it('puts unseen before seen', () => {
    const videos = [
      video({ id: 'seen1', isSeen: true, seenAt: 500 }),
      video({ id: 'unseen1' }),
      video({ id: 'seen2', isSeen: true, seenAt: 100 }),
    ];
    const queue = buildQueue(videos, 'general', SEED);
    expect(queue.slice(0, 1)).toEqual(['unseen1']);
    // seen ordered by seen_at ascending
    expect(queue.slice(1)).toEqual(['seen2', 'seen1']);
  });

  it('seeded shuffle is deterministic per seed and differs across seeds', () => {
    const videos = Array.from({ length: 20 }, (_, i) => video({ id: `v${i}` }));
    const a1 = buildQueue(videos, 'general', 1);
    const a2 = buildQueue(videos, 'general', 1);
    const b = buildQueue(videos, 'general', 2);
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
  });

  it('same set of ids is returned regardless of order (all videos included)', () => {
    const videos = Array.from({ length: 10 }, (_, i) => video({ id: `v${i}` }));
    const queue = buildQueue(videos, 'general', SEED);
    expect([...queue].sort()).toEqual(videos.map((v) => v.id).sort());
  });
});

describe('buildQueue.scope folder', () => {
  it('unseen by file_created_at descending, then seen by seen_at ascending', () => {
    const videos = [
      video({ id: 'old-seen', isSeen: true, seenAt: 10, fileCreatedAt: 1 }),
      video({ id: 'new1', fileCreatedAt: 300 }),
      video({ id: 'seen-late', isSeen: true, seenAt: 999, fileCreatedAt: 2 }),
      video({ id: 'new2', fileCreatedAt: 200 }),
    ];
    const queue = buildQueue(videos, 'folder', SEED);
    expect(queue).toEqual(['new1', 'new2', 'old-seen', 'seen-late']);
  });
});

describe('buildQueue.scope liked', () => {
  it('liked_at descending regardless of seen', () => {
    const videos = [
      video({ id: 'l1', liked: true, likedAt: 100, isSeen: true, seenAt: 1 }),
      video({ id: 'l2', liked: true, likedAt: 300 }),
      video({ id: 'not-liked' }),
      video({ id: 'l3', liked: true, likedAt: 200, isSeen: true, seenAt: 5 }),
    ];
    const queue = buildQueue(videos, 'liked', SEED);
    expect(queue).toEqual(['l2', 'l3', 'l1']);
  });
});

describe('buildQueue.startVideoId', () => {
  it('moves the tapped video to index 0, the rest follow scope rule', () => {
    const videos = [
      video({ id: 'a', fileCreatedAt: 1 }),
      video({ id: 'b', fileCreatedAt: 3 }),
      video({ id: 'c', fileCreatedAt: 2 }),
    ];
    const queue = buildQueue(videos, 'folder', SEED, 'a');
    expect(queue[0]).toBe('a');
    expect(queue.slice(1)).toEqual(['b', 'c']);
  });

  it('ignored when the id is not in scope', () => {
    const videos = [video({ id: 'a' })];
    const queue = buildQueue(videos, 'folder', SEED, 'zzz');
    expect(queue).toEqual(['a']);
  });
});

describe('buildQueue.isMissing', () => {
  it('excludes missing videos', () => {
    const videos = [video({ id: 'ok' }), video({ id: 'gone', isMissing: true })];
    const queue = buildQueue(videos, 'general', SEED);
    expect(queue).toEqual(['ok']);
  });
});

describe('buildQueue.isHidden (v2.1)', () => {
  it('excludes hidden videos from the general scope', () => {
    const videos = [video({ id: 'ok' }), video({ id: 'hid', isHidden: true })];
    expect(buildQueue(videos, 'general', SEED)).toEqual(['ok']);
  });

  it('excludes hidden videos from the folder and liked scopes', () => {
    const videos = [
      video({ id: 'ok', liked: true, likedAt: 10 }),
      video({ id: 'hid', isHidden: true, liked: true, likedAt: 20 }),
    ];
    expect(buildQueue(videos, 'folder', SEED)).toEqual(['ok']);
    expect(buildQueue(videos, 'liked', SEED)).toEqual(['ok']);
  });

  it('the hidden scope returns ONLY hidden videos, folder ordering (unseen newest first)', () => {
    const videos = [
      video({ id: 'vis1', fileCreatedAt: 900 }),
      video({ id: 'hid-seen', isHidden: true, isSeen: true, seenAt: 5, fileCreatedAt: 1 }),
      video({ id: 'hid-new2', isHidden: true, fileCreatedAt: 300 }),
      video({ id: 'hid-new1', isHidden: true, fileCreatedAt: 400 }),
      video({ id: 'hid-missing', isHidden: true, isMissing: true }),
    ];
    expect(buildQueue(videos, 'hidden', SEED)).toEqual(['hid-new1', 'hid-new2', 'hid-seen']);
  });

  it('hidden videos stay hidden under hideWatched and startVideoId still works', () => {
    const videos = [video({ id: 'hid', isHidden: true })];
    expect(buildQueue(videos, 'hidden', SEED, 'hid')).toEqual(['hid']);
    const visible = [video({ id: 'a', isHidden: true }), video({ id: 'b' })];
    expect(buildQueue(visible, 'general', SEED, null, { hideWatched: true })).toEqual(['b']);
  });
});

describe('buildQueue.hideWatched (Phase 2)', () => {
  it('general drops the seen block when hideWatched is on', () => {
    const videos = [
      video({ id: 'seen1', isSeen: true, seenAt: 500 }),
      video({ id: 'unseen1' }),
      video({ id: 'seen2', isSeen: true, seenAt: 100 }),
    ];
    const queue = buildQueue(videos, 'general', SEED, null, { hideWatched: true });
    expect(queue).toEqual(['unseen1']);
  });

  it('general keeps seen videos by default (backward compatible)', () => {
    const videos = [
      video({ id: 'seen1', isSeen: true, seenAt: 500 }),
      video({ id: 'unseen1' }),
    ];
    const queue = buildQueue(videos, 'general', SEED, null, { hideWatched: false });
    expect(queue).toHaveLength(2);
    expect(queue[0]).toBe('unseen1');
  });

  it('folder scope is unaffected by hideWatched', () => {
    const videos = [
      video({ id: 'new1', fileCreatedAt: 300 }),
      video({ id: 'old-seen', isSeen: true, seenAt: 10, fileCreatedAt: 1 }),
    ];
    const queue = buildQueue(videos, 'folder', SEED, null, { hideWatched: true });
    expect(queue).toEqual(['new1', 'old-seen']);
  });

  it('liked scope is unaffected by hideWatched', () => {
    const videos = [
      video({ id: 'l1', liked: true, likedAt: 100, isSeen: true, seenAt: 1 }),
      video({ id: 'l2', liked: true, likedAt: 300 }),
    ];
    const queue = buildQueue(videos, 'liked', SEED, null, { hideWatched: true });
    expect(queue).toEqual(['l2', 'l1']);
  });

  it('hide-watched general feed with everything seen is empty (empty-state case)', () => {
    const videos = [
      video({ id: 'a', isSeen: true, seenAt: 2 }),
      video({ id: 'b', isSeen: true, seenAt: 1 }),
    ];
    expect(buildQueue(videos, 'general', SEED, null, { hideWatched: true })).toEqual([]);
  });
});

describe('frozen queue', () => {
  it('the returned ids are a snapshot unaffected by later seen changes', () => {
    const videos = [video({ id: 'a' }), video({ id: 'b' })];
    const queue = buildQueue(videos, 'general', SEED);
    // simulate the store marking 'b' as seen after the feed opened
    videos[1].isSeen = true;
    expect(queue).toEqual(buildQueue([video({ id: 'a' }), video({ id: 'b' })], 'general', SEED));
  });
});

describe('new video insertion', () => {
  it('inserts at activeIndex + 3', () => {
    const queue = ['v0', 'v1', 'v2', 'v3', 'v4', 'v5'];
    const next = insertIntoQueue(queue, ['new1'], 0);
    expect(next.indexOf('new1')).toBe(insertionIndex(queue.length, 0));
    expect(insertionIndex(queue.length, 0)).toBe(3);
  });

  it('never inserts before the current or the next item', () => {
    const queue = ['v0', 'v1', 'v2', 'v3'];
    const next = insertIntoQueue(queue, ['new1'], 2);
    expect(next.indexOf('new1')).toBeGreaterThanOrEqual(3); // after current (2) and next (3)
    expect(next.indexOf('new1')).toBe(4); // activeIndex + 3 clamped to queue length (4)
  });

  it('skips duplicates and returns a new array (queue stays frozen)', () => {
    const queue = ['v0', 'v1'];
    const next = insertIntoQueue(queue, ['v0', 'v2'], 0);
    expect(next.filter((id) => id === 'v0')).toHaveLength(1);
    expect(queue).toEqual(['v0', 'v1']);
    expect(next).toEqual(['v0', 'v1', 'v2']);
  });

  it('handles empty new list', () => {
    expect(insertIntoQueue(['v0'], [], 0)).toEqual(['v0']);
  });
});

describe('empty input', () => {
  it('returns an empty queue', () => {
    expect(buildQueue([], 'general', SEED)).toEqual([]);
    expect(buildQueue([], 'liked', SEED)).toEqual([]);
  });
});

describe('encrypted scope', () => {
  it('queues only encrypted videos, newest first, never hidden or missing', () => {
    const vids = [
      video({ id: 'a', isEncrypted: true, fileCreatedAt: 1 }),
      video({ id: 'b', isEncrypted: true, fileCreatedAt: 3 }),
      video({ id: 'c', isEncrypted: false, fileCreatedAt: 9 }),
      video({ id: 'd', isEncrypted: true, isHidden: true, fileCreatedAt: 8 }),
      video({ id: 'e', isEncrypted: true, isMissing: true, fileCreatedAt: 7 }),
    ];
    expect(buildQueue(vids, 'encrypted', 1)).toEqual(['b', 'a']);
  });
});
