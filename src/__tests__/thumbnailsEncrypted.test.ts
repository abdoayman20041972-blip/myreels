/**
 * The thumbnailer must NEVER run against an encrypted (.mrlv) file: it can
 * only fail, and no plaintext frame of an encrypted video may be written.
 * A thumbnail cached BEFORE encryption (encryptVideoRow does that on
 * purpose) is still served from the disk cache.
 */
const mockFs = new Map<string, Uint8Array>();
const mockNativeThumb = jest.fn(async (uri: string, _opts?: unknown) => ({ uri: `${uri}.thumb-tmp` }));

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts
        .map((p) => (typeof p === 'string' ? p : p.uri))
        .join('/')
        .replace(/\/+/g, '/')
        .replace('file:/', 'file:///');
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    create() {
      mockFs.set(this.uri, new Uint8Array(0));
    }
    delete() {
      mockFs.delete(this.uri);
    }
    async move(dest: File) {
      const data = mockFs.get(this.uri);
      if (!data) throw new Error('missing source');
      mockFs.delete(this.uri);
      mockFs.set(dest.uri, data);
      this.uri = dest.uri;
    }
  }
  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/') + '/';
    }
    create() {}
  }
  return {
    File,
    Directory,
    Paths: { cache: { uri: 'file:///cache' } },
  };
});

jest.mock('expo-video-thumbnails', () => ({
  getThumbnailAsync: (uri: string, opts: unknown) => mockNativeThumb(uri, opts),
}));

import { dropThumbnail, getThumbnail } from '../services/thumbnails';

const THUMBS = 'file:///cache/myreels-thumbs/';

describe('thumbnails and encrypted videos', () => {
  beforeEach(() => {
    mockFs.clear();
    mockNativeThumb.mockClear();
  });

  it('an encrypted uri with no cached thumb rejects without calling native', async () => {
    await expect(getThumbnail('enc-v1', 'file:///priv/enc-v1.mrlv')).rejects.toThrow(
      'encrypted video',
    );
    expect(mockNativeThumb).not.toHaveBeenCalled();
  });

  it('an encrypted uri WITH a pre-encryption cached thumb is served from cache', async () => {
    mockFs.set(`${THUMBS}enc-v2.jpg`, new Uint8Array([1, 2, 3]));
    await expect(getThumbnail('enc-v2', 'file:///priv/enc-v2.mrlv')).resolves.toBe(
      `${THUMBS}enc-v2.jpg`,
    );
    expect(mockNativeThumb).not.toHaveBeenCalled();
  });

  it('a plain uri still thumbnails natively and caches the result', async () => {
    mockFs.set('file:///gal/v3.mp4.thumb-tmp', new Uint8Array([9]));
    const out = await getThumbnail('plain-v3', 'file:///gal/v3.mp4');
    expect(mockNativeThumb).toHaveBeenCalledTimes(1);
    expect(out).toBe(`${THUMBS}plain-v3.jpg`);
    expect(mockFs.has(`${THUMBS}plain-v3.jpg`)).toBe(true);
  });

  it('dropThumbnail clears memory + disk so a plain uri regenerates natively', async () => {
    mockFs.set('file:///gal/v4.mp4.thumb-tmp', new Uint8Array([9]));
    await getThumbnail('plain-v4', 'file:///gal/v4.mp4');
    expect(mockFs.has(`${THUMBS}plain-v4.jpg`)).toBe(true);
    expect(dropThumbnail('plain-v4')).toBe(true);
    expect(mockFs.has(`${THUMBS}plain-v4.jpg`)).toBe(false);
    // memory cache cleared too: the next fetch calls native again
    mockFs.set('file:///gal/v4.mp4.thumb-tmp', new Uint8Array([9]));
    await getThumbnail('plain-v4', 'file:///gal/v4.mp4');
    expect(mockNativeThumb).toHaveBeenCalledTimes(2);
    // nothing cached: drop reports false
    expect(dropThumbnail('never-cached')).toBe(false);
  });
});
