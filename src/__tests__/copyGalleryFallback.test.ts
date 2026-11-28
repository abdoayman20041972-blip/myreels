/**
 * v5.7 regression — copyGalleryFileToPrivate's getAssetInfoAsync fallback.
 *
 * The user's error log (glm_2, 2026-11-02) showed the device shape this
 * guards: on some devices MediaLibrary.getAssetInfoAsync throws for rows
 * whose EXIF re-read needs ACCESS_MEDIA_LOCATION (blocked on purpose) or
 * that are cloud-synced/OEM-mangled. Without a fallback, EVERY hide /
 * «خاص بالتطبيق» move failed wholesale on such devices.
 */

type MockFileInstance = {
  uri: string;
  name: string;
  exists: boolean;
  size: number;
  copy: jest.Mock;
  delete: jest.Mock;
};

jest.mock('expo-file-system', () => {
  const instances: MockFileInstance[] = [];
  const makeFile = (a: unknown, b?: unknown): MockFileInstance => {
    const uri =
      typeof a === 'string'
        ? (a as string)
        : `${(a as { uri: string }).uri}/${String(b)}`;
    const instance: MockFileInstance = {
      uri,
      name: uri.slice(uri.lastIndexOf('/') + 1),
      // Nothing exists until it is written: uniqueNameIn probes existence,
      // so a fresh name must not collide.
      exists: false,
      size: 5_000_000,
      // `sourceFile.copy(target)` — writing marks the TARGET as existing.
      copy: jest.fn(async (target?: { exists: boolean }) => {
        if (target) {
          target.exists = true;
        }
      }),
      delete: jest.fn(() => undefined),
    };
    instances.push(instance);
    return instance;
  };
  const File = jest.fn((a: unknown, b?: unknown) => makeFile(a, b));
  class Directory {
    uri: string;
    exists = true;
    constructor(a: unknown, b?: unknown) {
      const base = a as { uri?: string } | string;
      const baseUri = typeof base === 'string' ? base : (base?.uri ?? 'file:///docs');
      this.uri = b != null ? `${baseUri}/${String(b)}` : baseUri;
    }
    list = jest.fn(() => []);
    create = jest.fn(() => undefined);
  }
  return {
    File,
    Directory,
    Paths: { document: { uri: 'file:///docs' }, cache: { uri: 'file:///cache' } },
    __instances: instances,
  };
});
jest.mock('expo-file-system/legacy', () => ({
  copyAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: jest.fn(async () => {
    throw new Error('Cannot access ExifInterface because of missing ACCESS_MEDIA_LOCATION permission');
  }),
  deleteAssetsAsync: jest.fn(async () => true),
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  createAssetAsync: jest.fn(async () => ({ id: 'n1' })),
  getAlbumsAsync: jest.fn(async () => []),
}));
jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: jest.fn(async () => {
    throw new Error('no thumbnail');
  }),
}));
jest.mock('expo-video', () => ({
  createVideoPlayer: jest.fn(() => {
    throw new Error('no player');
  }),
}));
jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: jest.fn(async (fn: () => Promise<unknown>) => fn()),
  useUiStore: { getState: () => ({}), setState: () => {}, subscribe: () => () => {} },
}));
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

import { copyGalleryFileToPrivate } from '../services/privateStore';
import * as MediaLibrary from 'expo-media-library/legacy';

const fsMock = jest.requireMock('expo-file-system') as {
  __instances: MockFileInstance[];
};

beforeEach(() => {
  jest.clearAllMocks();
  fsMock.__instances.length = 0;
});

describe('copyGalleryFileToPrivate (v5.7 fallback)', () => {
  it('falls back to the caller uri when getAssetInfoAsync throws', async () => {
    const out = await copyGalleryFileToPrivate(
      '9',
      'video.mp4',
      'vault',
      'content://media/external/video/media/9',
    );

    // getAssetInfoAsync threw — the fallback content uri was used as source.
    expect(MediaLibrary.getAssetInfoAsync).toHaveBeenCalledWith('9');
    const sources = fsMock.__instances.filter((f) => f.copy.mock.calls.length > 0);
    expect(sources).toHaveLength(1);
    // The copy ran FROM the fallback content address…
    expect(sources[0].uri).toBe('content://media/external/video/media/9');
    // …INTO a vault target, and the returned uri is that target.
    const target = sources[0].copy.mock.calls[0][0] as MockFileInstance;
    expect(target.uri).toContain('myreels-vault');
    expect(out.filename).toBe('video.mp4');
    expect(out.uri).toContain('myreels-vault');
  });

  it('rethrows when getAssetInfoAsync fails and NO fallback was provided', async () => {
    await expect(copyGalleryFileToPrivate('9', 'video.mp4', 'vault')).rejects.toThrow(
      /ACCESS_MEDIA_LOCATION|ExifInterface/i,
    );
    // Nothing was copied.
    expect(fsMock.__instances.filter((f) => f.copy.mock.calls.length > 0)).toHaveLength(0);
  });
});

describe('H6: an unverifiable copy is rejected with a clear error and cleaned up', () => {
  it('no source size and no duration: throws "copy rejected: unverifiable…" and deletes the copy', async () => {
    const File = fsMock as unknown as { File: jest.Mock };
    const orig = (jest.requireMock('expo-file-system') as { File: jest.Mock }).File.getMockImplementation()!;
    File.File.mockImplementation((a: unknown, b?: unknown) => {
      const inst = orig(a, b);
      if (typeof a === 'string' && a.startsWith('content:')) {
        Object.defineProperty(inst, 'size', {
          get() {
            throw new Error('no size');
          },
        });
      }
      return inst;
    });
    await expect(
      copyGalleryFileToPrivate('9', 'video.mp4', 'vault', 'content://media/external/video/media/9'),
    ).rejects.toThrow(/vault copy rejected: unverifiable copy/);
    const copied = fsMock.__instances.filter((f) => f.uri.includes('/myreels-vault/') && f.exists);
    expect(copied.length).toBeGreaterThan(0);
    expect(copied.some((f) => f.delete.mock.calls.length > 0)).toBe(true); // the failed copy is removed; the source is untouched
    const source = fsMock.__instances.find((f) => f.uri.startsWith('content:'));
    expect(source?.delete).not.toHaveBeenCalled();
  });
});
