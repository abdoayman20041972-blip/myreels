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

/** L6 — every path the share flow deleted (must stay empty now). */
const mockDeleted: string[] = [];

jest.mock('expo-file-system', () => {
  class FakeFile {
    uri = '';
    constructor(parent?: unknown, name?: string) {
      const base =
        typeof parent === 'string' ? parent : ((parent as { uri?: string })?.uri ?? 'file:///cache');
      this.uri = name ? `${base}/${name}` : base;
    }
    copy(): void {
      throw new Error('content:// uri is not a sandbox path');
    }
    delete(): void {
      mockDeleted.push(this.uri);
    }
  }
  class FakeDirectory {
    uri: string;
    exists = true;
    constructor(parent: unknown, name: string) {
      const base =
        typeof parent === 'string' ? parent : ((parent as { uri?: string })?.uri ?? 'file:///cache');
      this.uri = `${base}/${name}`;
    }
    create(): void {}
  }
  return {
    File: FakeFile,
    Directory: FakeDirectory,
    Paths: { cache: 'file:///cache' },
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

// Full-review fix 4 — the encrypted-share decrypt is mocked at the service
// boundary; the test pins WHERE its copy goes and WHO owns its lifetime.
jest.mock('../services/videoCrypto', () => ({
  decryptVideoForShare: jest.fn(async () => ({
    ok: true,
    uri: 'file:///cache/myreels-vault-tmp/share-100-1.mp4',
  })),
}));

const mockVaultSweep = jest.fn();
jest.mock('../services/vaultCrypto', () => ({
  sweepVaultTempFiles: () => mockVaultSweep(),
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
    mockDeleted.length = 0;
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

  it('full-review fix 4: an encrypted share decrypts into the vault-tmp dir and is never deleted on return', async () => {
    // The sheet accepts the decrypted copy at once (no FileProvider miss):
    // the point under test is the copy's lifetime, not the fallback.
    (jest.requireMock('expo-sharing') as { __firstCallDone: boolean }).__firstCallDone = true;

    const outcome = await shareVideoFile(
      makeVideo({
        storage: 'private',
        is_encrypted: 1,
        uri: 'file:///doc/myreels-vault/100.mrlv',
      }),
      { dialogTitle: 'share' },
    );

    expect(outcome).toBe('ok');
    const sharedUri = (Sharing.shareAsync as jest.Mock).mock.calls[0][0] as string;
    // The decrypted copy sits in the dir the age-gated sweep owns — NOT the
    // playback dir the background wipe force-cleans…
    expect(sharedUri).toContain('/myreels-vault-tmp/');
    // …and it is never deleted when the sheet returns (WhatsApp may still
    // be reading it).
    expect(mockDeleted).toEqual([]);
  });

  it('review fix: a temp sweep runs ~6 minutes after a share (long foreground sessions)', async () => {
    (jest.requireMock('expo-sharing') as { __firstCallDone: boolean }).__firstCallDone = true;
    jest.useFakeTimers();
    try {
      const outcome = await shareVideoFile(
        makeVideo({
          storage: 'private',
          is_encrypted: 1,
          uri: 'file:///doc/myreels-vault/100.mrlv',
        }),
        { dialogTitle: 'share' },
      );
      expect(outcome).toBe('ok');
      expect(mockVaultSweep).not.toHaveBeenCalled();
      jest.advanceTimersByTime(5 * 60_000);
      expect(mockVaultSweep).not.toHaveBeenCalled(); // receiver may still read
      jest.advanceTimersByTime(60_000);
      expect(mockVaultSweep).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('L6: the cache copy is left for the 5-minute sweep, never deleted on return', async () => {
    // Force the FileProvider failure again (the module namespace is read-only,
    // so the flag is reset through the mock object itself).
    (jest.requireMock('expo-sharing') as { __firstCallDone: boolean }).__firstCallDone = false;
    await expect(shareVideoFile(makeVideo({}), { dialogTitle: 'share' })).resolves.toBe('ok');

    const secondUri = (Sharing.shareAsync as jest.Mock).mock.calls[1][0] as string;
    // The copy sits in the dir the age-gated vault temp sweep owns…
    expect(secondUri).toContain('/myreels-vault-tmp/');
    // …and the receiving app is never yanked out from under.
    expect(mockDeleted).toEqual([]);
  });
});
