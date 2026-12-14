/**
 * 8.2.0 — which video the pre-unlock warm-up prepares.
 *
 * BEST EFFORT by design: the general feed keeps its per-open random order (his
 * choice), so the video it opens first cannot be known in advance. The pick is
 * «أكمل المشاهدة» when it is encrypted, else the newest encrypted one, and it
 * is a genuine no-op when there is nothing encrypted to prepare.
 */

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
  it('prepares «أكمل المشاهدة» when it is encrypted', () => {
    seed([
      video({
        id: 'continued',
        is_encrypted: 1,
        uri: 'file://private/continued.mrlc',
        watched_ms: 10_000,
        seen_at: 500,
      }),
      video({ id: 'newer', is_encrypted: 1, uri: 'file://private/newer.mrlc', file_created_at: 900 }),
    ]);
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())?.id).toBe('continued');
  });

  it('falls back to the newest encrypted video when nothing is part-watched', () => {
    seed([
      video({ id: 'old', is_encrypted: 1, uri: 'file://private/old.mrlc', file_created_at: 100 }),
      video({ id: 'newer', is_encrypted: 1, uri: 'file://private/newer.mrlc', file_created_at: 900 }),
    ]);
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())?.id).toBe('newer');
  });

  it('is a genuine no-op when nothing is encrypted', () => {
    seed([video({ id: 'plain', is_encrypted: 0 })]);
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())).toBeNull();
  });

  it('ignores hidden rows: a vault video is never warmed', () => {
    seed([
      video({ id: 'hid', is_hidden: 1, storage: 'private', uri: 'file://vault/hid.mrlc', is_encrypted: 1 }),
      video({ id: 'enc', is_encrypted: 1, uri: 'file://private/enc.mrlc', file_created_at: 50 }),
    ]);
    expect(pickWarmCandidate(useLibraryStore.getState().videos.values())?.id).toBe('enc');
  });
});
