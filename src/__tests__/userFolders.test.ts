/**
 * v6.5 — USER-CREATED FOLDERS (PURE domain logic).
 *
 * Pins the rules the repo and UI rely on: legal icons, sanitized names,
 * collision-safe ids, position math, and the usable-membership filter.
 */
import {
  DEFAULT_USER_FOLDER_ICON,
  USER_FOLDER_ICONS,
  USER_FOLDER_NAME_MAX,
  canAddToUserFolder,
  isUserFolderIcon,
  newUserFolderId,
  nextPosition,
  parseUserFolderIcon,
  sanitizeUserFolderName,
  usableFolderVideoIds,
} from '../domain/userFolders';

type MiniVideo = { is_missing: number; is_hidden: number };

describe('user folder icons (v6.5)', () => {
  it('offers the folder icon plus 15 themed choices', () => {
    expect(USER_FOLDER_ICONS.length).toBe(16);
    expect(USER_FOLDER_ICONS[0]).toBe('folder');
  });

  it('accepts only known icon ids; unknown rows fall back to folder', () => {
    for (const icon of USER_FOLDER_ICONS) {
      expect(isUserFolderIcon(icon)).toBe(true);
    }
    expect(isUserFolderIcon('not-an-icon')).toBe(false);
    expect(parseUserFolderIcon('heart')).toBe('heart');
    expect(parseUserFolderIcon('garbage')).toBe(DEFAULT_USER_FOLDER_ICON);
    expect(parseUserFolderIcon(null)).toBe(DEFAULT_USER_FOLDER_ICON);
  });
});

describe('sanitizeUserFolderName (v6.5)', () => {
  it('trims and collapses internal whitespace', () => {
    expect(sanitizeUserFolderName('  أفلام   أكشن  ')).toBe('أفلام أكشن');
  });

  it('caps the length at the configured maximum', () => {
    expect(sanitizeUserFolderName('x'.repeat(100)).length).toBe(USER_FOLDER_NAME_MAX);
  });

  it('an empty/whitespace name stays empty (blocks submission)', () => {
    expect(sanitizeUserFolderName('   ')).toBe('');
  });
});

describe('newUserFolderId (v6.5)', () => {
  it('mints unique, prefixed ids', () => {
    const a = newUserFolderId();
    const b = newUserFolderId();
    expect(a.startsWith('uf_')).toBe(true);
    expect(a).not.toBe(b);
  });
});

describe('nextPosition (v6.5)', () => {
  it('appends 1-based positions after the current max', () => {
    expect(nextPosition(0, 0)).toBe(1);
    expect(nextPosition(5, 0)).toBe(6);
    expect(nextPosition(5, 2)).toBe(8);
  });
});

describe('usableFolderVideoIds (v6.5)', () => {
  const videos = new Map<string, MiniVideo>([
    ['ok', { is_missing: 0, is_hidden: 0 }],
    ['gone', { is_missing: 1, is_hidden: 0 }],
    ['hidden', { is_missing: 0, is_hidden: 1 }],
  ]);

  it('keeps order and drops missing/hidden/unresolvable ids', () => {
    expect(usableFolderVideoIds(['ok', 'gone', 'nope', 'hidden', 'ok2'], videos)).toEqual([
      'ok',
    ]);
  });

  it('an empty map or list yields an empty result', () => {
    expect(usableFolderVideoIds([], videos)).toEqual([]);
    expect(usableFolderVideoIds(['ok'], new Map())).toEqual([]);
  });

  it('canAddToUserFolder mirrors the filter', () => {
    expect(canAddToUserFolder(videos.get('ok'))).toBe(true);
    expect(canAddToUserFolder(videos.get('gone'))).toBe(false);
    expect(canAddToUserFolder(videos.get('hidden'))).toBe(false);
    expect(canAddToUserFolder(undefined)).toBe(false);
  });
});
