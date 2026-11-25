import {
  fileExtension,
  formatVaultBytes,
  mediaIdFromContentUri,
  sortVaultEntries,
  vaultDirName,
  vaultKindFromParam,
} from '../domain/mediaVault';

describe('v3.5 media vault — pure domain logic', () => {
  describe('vaultDirName / vaultKindFromParam', () => {
    it('maps the images kind to its sandbox directory', () => {
      expect(vaultDirName('images')).toBe('myreels-vault-images');
    });

    it('accepts only the known route kind', () => {
      expect(vaultKindFromParam('images')).toBe('images');
      expect(vaultKindFromParam('files')).toBeNull();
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

  describe('fileExtension', () => {
    it('lowercases and strips the dot', () => {
      expect(fileExtension('Photo.JPG')).toBe('jpg');
      expect(fileExtension('archive.tar.gz')).toBe('gz');
      expect(fileExtension('noext')).toBe('');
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
