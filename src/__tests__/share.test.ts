import { shareVideoFile } from '../services/share';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import type { VideoRow } from '../data/types';

/**
 * v6.10.x (تقرير المرحلة 4، V-11) — the share fallback for `content://` uris.
 *
 * When getAssetInfoAsync fails on some devices, the row's own content://
 * address is the fallback. Sharing it directly may fail (FileProvider), and
 * the cache-copy path used `new File(localUri).copy()` — the new File API
 * only speaks app-sandbox paths and throws on content://. The legacy
 * ContentResolver-backed copyAsync is the documented fallback.
 */

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri = '';
    constructor(_parent?: unknown, name?: string) {
      this.uri = `file:///cache/myreels-share/${name ?? 'x'}`;
    }
    copy(): void {
      throw new Error('content:// uri is not a sandbox path');
    }
    delete(): void {
      /* best effort */
    }
  }
  class FakeDirectory {
    exists = true;
    create(): void {}
  }
  return {
    File: FakeFile,
    Directory: FakeDirectory,
    Paths: { cache: '/cache' },
  };
});

jest.mock('expo-file-system/legacy', () => ({
  copyAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: jest.fn(async () => {
    throw new Error('EXIF/location read failed on this device');
  }),
}));

jest.mock('expo-sharing', () => {
  const sharing = {
    isAvailableAsync: jest.fn(async () => true),
    // The direct share always fails -> forces the cache-copy fallback.
    shareAsync: jest.fn(async (_uri: string) => {
      if (!sharing.__firstCallDone) {
        sharing.__firstCallDone = true;
        throw new Error('FileProvider cannot expose this path');
      }
      return undefined;
    }),
    __firstCallDone: false,
  };
  return sharing;
});

function makeVideo(overrides: Partial<VideoRow>): VideoRow {
  return {
    id: '100',
    uri: 'content://media/external/video/media/100',
    filename: 'clip.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 60_000,
    width: 1080,
    height: 1920,
    file_created_at: 0,
    file_modified_at: null,
    added_to_library_at: 1_000,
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
    ...overrides,
  };
}

describe('shareVideoFile (V-11 — content:// cache-copy fallback)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Sharing as unknown as { __firstCallDone: boolean }).__firstCallDone = false;
  });

  it('routes a content:// uri through the LEGACY copyAsync (never the File API)', async () => {
    const outcome = await shareVideoFile(makeVideo({}), { dialogTitle: 'share' });

    expect(outcome).toBe('ok');
    expect(LegacyFileSystem.copyAsync).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'content://media/external/video/media/100' }),
    );
    // The second share (the cache copy) succeeded — with a file:// path.
    expect(Sharing.shareAsync).toHaveBeenCalledTimes(2);
    const secondUri = (Sharing.shareAsync as jest.Mock).mock.calls[1][0] as string;
    expect(secondUri.startsWith('file://')).toBe(true);
  });
});
