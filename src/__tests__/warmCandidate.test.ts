/**
 * 8.2.0 — which video the pre-unlock warm-up prepares.
 *
 * It must be the video the GENERAL feed will actually open first (same scope
 * filter, same session seed, same hideWatched rule) — «أكمل المشاهدة» was a
 * guess the feed usually did not honour. And it is a genuine no-op when that
 * video is an ordinary gallery file: there is nothing to decrypt.
 */

import { generalQueueHeadId } from '../state/feedStore';
import { pickWarmCandidate } from '../services/warmBeforeUnlock';
import { useLibraryStore } from '../state/libraryStore';
import type { VideoRow } from '../data/types';

function video(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file://v1.mp4',
    filename: 'v1.mp4',
    folder_id: 'f1',
    storage: 'gallery',
    duration_ms: 20000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
    is_missing: 0,
    is_hidden: 0,
    is_private: 0,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    category: null,
    custom_name: null,
    is_encrypted: 0,
    ...overrides,
  } as VideoRow;
}

function seed(videos: VideoRow[]): void {
  useLibraryStore.setState({
    hydrated: true,
    videos: new Map(videos.map((v) => [v.id, v])),
    folders: new Map(),
    commentCounts: {},
    lastSyncAt: null,
    syncing: false,
  });
}

describe('pickWarmCandidate', () => {
  it('prepares the video the general feed will open first, when it is encrypted', () => {
    // One unseen encrypted row: the feed's head is that row, whatever the seed.
    seed([video({ id: 'enc', is_encrypted: 1, uri: 'file://private/enc.mrlc' })]);
    const head = generalQueueHeadId();
    expect(head).toBe('enc');
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())?.id).toBe('enc');
  });

  it('is a genuine no-op when the first video is an ordinary gallery file', () => {
    seed([video({ id: 'plain', is_encrypted: 0 })]);
    expect(generalQueueHeadId()).toBe('plain');
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())).toBeNull();
  });

  it('ignores hidden rows: the general feed never opens one', () => {
    seed([
      video({ id: 'hid', is_hidden: 1, storage: 'private', uri: 'file://vault/hid.mrlc' }),
      video({ id: 'enc', is_encrypted: 1, uri: 'file://private/enc.mrlc' }),
    ]);
    expect(generalQueueHeadId()).toBe('enc');
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())?.id).toBe('enc');
  });
});
