import {
  fileExtension,
  formatVaultBytes,
  isImageFilename,
  mediaIdFromContentUri,
  sortVaultEntries,
  vaultDirName,
  vaultFileCategory,
  vaultKindFromParam,
} from '../domain/mediaVault';

describe('v3.5 media vault — pure domain logic', () => {
  describe('vaultDirName / vaultKindFromParam', () => {
    it('maps each kind to its own sandbox directory', () => {
      expect(vaultDirName('images')).toBe('myreels-vault-images');
      expect(vaultDirName('files')).toBe('myreels-vault-files');
    });

    it('accepts only the two known route kinds', () => {
      expect(vaultKindFromParam('images')).toBe('images');
      expect(vaultKindFromParam('files')).toBe('files');
      expect(vaultKindFromParam('videos')).toBeNull();
      expect(vaultKindFromParam(undefined)).toBeNull();
      expect(vaultKindFromParam('')).toBeNull();
    });
  });

  describe('mediaIdFromContentUri (original-deletion gate)', () => {
    it('extracts the MediaStore row id from real media uris', () => {
      expect(mediaIdFromContentUri('content://media/external/images/media/4821')).toBe('4821');
      expect(mediaIdFromContentUri('content://media/external/video/media/12')).toBe('12');
    });

    it('rejects non-media providers (cannot be deleted programmatically)', () => {
      expect(mediaIdFromContentUri('content://com.android.providers.downloads.documents/9')).toBeNull();
      expect(mediaIdFromContentUri('content://media/external/images/media/notanumber')).toBeNull();
      expect(mediaIdFromContentUri('file:///storage/emulated/0/DCIM/x.jpg')).toBeNull();
      expect(mediaIdFromContentUri('')).toBeNull();
    });
  });

  describe('fileExtension / isImageFilename', () => {
    it('lowercases and strips the dot', () => {
      expect(fileExtension('Photo.JPG')).toBe('jpg');
      expect(fileExtension('archive.tar.gz')).toBe('gz');
      expect(fileExtension('noext')).toBe('');
    });

    it('recognizes the common camera formats', () => {
      expect(isImageFilename('a.jpg')).toBe(true);
      expect(isImageFilename('b.HEIC')).toBe(true);
      expect(isImageFilename('c.webp')).toBe(true);
      expect(isImageFilename('d.mp4')).toBe(false);
      expect(isImageFilename('e')).toBe(false);
    });
  });

  describe('vaultFileCategory', () => {
    it('buckets filenames into launcher-icon categories', () => {
      expect(vaultFileCategory('x.pdf')).toBe('pdf');
      expect(vaultFileCategory('x.zip')).toBe('archive');
      expect(vaultFileCategory('x.mp3')).toBe('audio');
      expect(vaultFileCategory('x.tsx')).toBe('code');
      expect(vaultFileCategory('x.docx')).toBe('doc');
      expect(vaultFileCategory('x.mp4')).toBe('video');
      expect(vaultFileCategory('x.jpg')).toBe('image');
      expect(vaultFileCategory('weird.xyz')).toBe('file');
      expect(vaultFileCategory('noext')).toBe('file');
    });
  });

  describe('formatVaultBytes', () => {
    it('formats byte sizes with Latin digits (app-wide convention)', () => {
      expect(formatVaultBytes(0)).toBe('0 B');
      expect(formatVaultBytes(500)).toBe('500 B');
      expect(formatVaultBytes(2048)).toBe('2.0 KB');
      expect(formatVaultBytes(5 * 1024 * 1024)).toBe('5.0 MB');
      expect(formatVaultBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
      expect(formatVaultBytes(Number.NaN)).toBe('0 B');
    });
  });

  describe('sortVaultEntries', () => {
    it('sorts newest first with a filename tie-break', () => {
      const sorted = sortVaultEntries([
        { filename: 'b.jpg', addedAtMs: 100, uri: 'x' },
        { filename: 'a.jpg', addedAtMs: 300, uri: 'y' },
        { filename: 'c.jpg', addedAtMs: 300, uri: 'z' },
      ]);
      expect(sorted.map((e) => e.filename)).toEqual(['a.jpg', 'c.jpg', 'b.jpg']);
    });

    it('does not mutate the input array', () => {
      const input = [
        { filename: 'b', addedAtMs: 1, uri: 'x' },
        { filename: 'a', addedAtMs: 2, uri: 'y' },
      ];
      sortVaultEntries(input);
      expect(input.map((e) => e.filename)).toEqual(['b', 'a']);
    });
  });
});
