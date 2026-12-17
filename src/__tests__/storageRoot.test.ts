import {
  EXTERNAL_VAULT_DIR_NAME,
  MIGRATION_SAFETY_MARGIN_BYTES,
  buildOpaqueEncryptedFilename,
  externalAreaForPrivateArea,
  externalDirPath,
  externalRootPath,
  externalSubdirName,
  isExternalVaultUri,
  isMigrationCandidate,
  missingBytesFor,
  normalizeBaseUri,
  requiredFreeBytesForMigration,
  sameStorageRoot,
  selectMigrationCandidates,
  toFileUri,
  toFilesystemPath,
} from '../domain/storageRoot';

/**
 * 8.3.0 — the pure storage-root model: the neutral folder name, its neutral
 * subfolders, the opaque filenames, and the free-space arithmetic that decides
 * whether a migration may start at all.
 */

const BASE = 'file:///storage/emulated/0';

/**
 * 8.3.1 — the free-space reading was NaN on every device because the file://
 * uri went straight into a native StatFs call. The conversion is the fix, so
 * it is pinned here.
 */
describe('the native filesystem path', () => {
  it('strips the file:// scheme', () => {
    expect(toFilesystemPath('file:///storage/emulated/0/.sys_data_01')).toBe(
      '/storage/emulated/0/.sys_data_01',
    );
  });
  it('leaves a real path alone', () => {
    expect(toFilesystemPath('/storage/emulated/0/.sys_data_01')).toBe(
      '/storage/emulated/0/.sys_data_01',
    );
  });
  it('drops a trailing slash like the rest of the model', () => {
    expect(toFilesystemPath('file:///storage/emulated/0/.sys_data_01/')).toBe(
      '/storage/emulated/0/.sys_data_01',
    );
  });
  it('decodes escaped characters', () => {
    expect(toFilesystemPath('file:///storage/emulated/0/my%20dir')).toBe('/storage/emulated/0/my dir');
  });
  it('is empty for empty input', () => {
    expect(toFilesystemPath('')).toBe('');
  });
});

describe('the neutral external folder', () => {
  it('is a dot-folder with no relation to the app', () => {
    expect(EXTERNAL_VAULT_DIR_NAME).toBe('.sys_data_01');
    expect(EXTERNAL_VAULT_DIR_NAME).not.toMatch(/myreels|weather|reels/i);
  });

  it('resolves one root and three neutral subfolders, without a trailing slash', () => {
    expect(externalRootPath(BASE)).toBe(`${BASE}/.sys_data_01`);
    expect(externalRootPath(`${BASE}/.sys_data_01/`)).toBe(`${BASE}/.sys_data_01`);
    expect(externalDirPath(BASE, 'vault')).toBe(`${BASE}/.sys_data_01/v`);
    expect(externalDirPath(BASE, 'private')).toBe(`${BASE}/.sys_data_01/p`);
    expect(externalDirPath(BASE, 'vault-images')).toBe(`${BASE}/.sys_data_01/i`);
    expect(externalSubdirName('vault')).toBe('v');
    expect(externalSubdirName('private')).toBe('p');
    expect(externalSubdirName('vault-images')).toBe('i');
  });

  it('accepts a plain path base and normalizes it to a file uri', () => {
    expect(normalizeBaseUri(`${BASE}///`)).toBe(BASE);
    expect(toFileUri('/storage/emulated/0')).toBe(BASE);
    expect(toFileUri(BASE)).toBe(BASE);
    // A plain path base keeps its own shape (resolveExternalBase converts it
    // to a file uri before anything touches the filesystem).
    expect(externalRootPath('/storage/emulated/0')).toBe('/storage/emulated/0/.sys_data_01');
  });

  it('maps only the two video areas outside', () => {
    expect(externalAreaForPrivateArea('vault')).toBe('vault');
    expect(externalAreaForPrivateArea('private')).toBe('private');
    expect(externalAreaForPrivateArea('trash')).toBeNull();
    expect(externalAreaForPrivateArea('downloads')).toBeNull();
  });
});

describe('uri membership', () => {
  it('recognizes the external root and nothing near it', () => {
    expect(isExternalVaultUri(`${BASE}/.sys_data_01/v/m_1.mrlv`, BASE)).toBe(true);
    expect(isExternalVaultUri(`${BASE}/.sys_data_01/p/m_2.mrlv`, BASE)).toBe(true);
    expect(isExternalVaultUri(`${BASE}/DCIM/a.mp4`, BASE)).toBe(false);
    expect(isExternalVaultUri(`${BASE}/.sys_data_01x/a.mrlv`, BASE)).toBe(false);
    expect(isExternalVaultUri('/data/user/0/com.abdo.myreels/files/myreels-vault/a.mrlv', BASE)).toBe(
      false,
    );
    expect(isExternalVaultUri('', BASE)).toBe(false);
    expect(isExternalVaultUri(`${BASE}/.sys_data_01/v/a.mrlv`, '')).toBe(false);
  });

  it('tells whether a move crosses mounts', () => {
    const internal = '/data/user/0/com.abdo.myreels/files/myreels-vault/a.mrlv';
    const external = `${BASE}/.sys_data_01/v/m_a.mrlv`;
    const otherInternal = '/data/user/0/com.abdo.myreels/files/myreels-trash/a.mrlv';
    expect(sameStorageRoot(internal, external, BASE)).toBe(false);
    expect(sameStorageRoot(external, `${BASE}/.sys_data_01/p/m_b.mrlv`, BASE)).toBe(true);
    expect(sameStorageRoot(internal, otherInternal, BASE)).toBe(true);
  });
});

describe('opaque filenames', () => {
  it('keeps the .mrlv suffix and drops every hint of the title', () => {
    const name = buildOpaqueEncryptedFilename('vid-123', '.mrlv');
    expect(name).toBe('m_vid-123.mrlv');
    expect(name.endsWith('.mrlv')).toBe(true);
    expect(name).not.toMatch(/myreels|reels/i);
  });

  it('sanitizes anything a filesystem would object to', () => {
    expect(buildOpaqueEncryptedFilename('a/b c:d?.mp4', '.mrlv')).toBe('m_abcdmp4.mrlv');
    expect(buildOpaqueEncryptedFilename('', '.mrlv')).toBe('m_blob.mrlv');
    expect(buildOpaqueEncryptedFilename('x', 'mrlv')).toBe('m_x.mrlv');
  });

  it('is stable for the same id, so a resumed run rewrites the same name', () => {
    expect(buildOpaqueEncryptedFilename('abc', '.mrlv')).toBe(
      buildOpaqueEncryptedFilename('abc', '.mrlv'),
    );
  });
});

describe('requiredFreeBytesForMigration', () => {
  const MB = 1024 * 1024;

  it('Option B (copy-all, the default) needs the whole set plus the 500 MB margin', () => {
    expect(requiredFreeBytesForMigration('copy-all', 10 * MB, 3 * MB)).toBe(
      10 * MB + MIGRATION_SAFETY_MARGIN_BYTES,
    );
    expect(MIGRATION_SAFETY_MARGIN_BYTES).toBe(500 * MB);
  });

  it('Option A (per-file, manual only) needs the largest file x1.2 plus the margin', () => {
    expect(requiredFreeBytesForMigration('per-file', 10 * MB, 3 * MB)).toBe(
      Math.ceil(3 * MB * 1.2) + MIGRATION_SAFETY_MARGIN_BYTES,
    );
  });

  it('an empty set still needs the margin, and junk numbers read as zero', () => {
    expect(requiredFreeBytesForMigration('copy-all', 0, 0)).toBe(MIGRATION_SAFETY_MARGIN_BYTES);
    expect(requiredFreeBytesForMigration('copy-all', Number.NaN, Number.NaN)).toBe(
      MIGRATION_SAFETY_MARGIN_BYTES,
    );
    expect(requiredFreeBytesForMigration('per-file', -5, -5)).toBe(MIGRATION_SAFETY_MARGIN_BYTES);
  });

  it('reports the exact shortfall, and an unmeasurable volume as all-missing', () => {
    expect(missingBytesFor(1000, 400)).toBe(600);
    expect(missingBytesFor(1000, 1000)).toBe(0);
    expect(missingBytesFor(1000, 5000)).toBe(0);
    expect(missingBytesFor(1000, Number.NaN)).toBe(1000);
  });
});

describe('candidate selection', () => {
  const internal = '/data/user/0/com.abdo.myreels/files/myreels-vault/a.mrlv';
  const external = `${BASE}/.sys_data_01/v/m_a.mrlv`;

  it('takes only encrypted, present, app-private rows still on the internal root', () => {
    expect(isMigrationCandidate({ id: 'a', uri: internal, is_encrypted: 1, storage: 'private' }, BASE)).toBe(true);
    expect(isMigrationCandidate({ id: 'a', uri: internal, is_encrypted: 0, storage: 'private' }, BASE)).toBe(false);
    expect(
      isMigrationCandidate({ id: 'a', uri: internal, is_encrypted: 1, is_missing: 1, storage: 'private' }, BASE),
    ).toBe(false);
    expect(isMigrationCandidate({ id: 'a', uri: internal, is_encrypted: 1, storage: 'gallery' }, BASE)).toBe(false);
    expect(isMigrationCandidate({ id: 'a', uri: external, is_encrypted: 1, storage: 'private' }, BASE)).toBe(false);
    expect(isMigrationCandidate({ id: 'a', uri: '', is_encrypted: 1, storage: 'private' }, BASE)).toBe(false);
  });

  it('sorts smallest first and keeps a missing size as 0', () => {
    const picked = selectMigrationCandidates(
      [
        { id: 'big', uri: '/f/v/big.mrlv', is_encrypted: 1, storage: 'private', size_bytes: 500 },
        { id: 'unknown', uri: '/f/v/u.mrlv', is_encrypted: 1, storage: 'private', size_bytes: null },
        { id: 'small', uri: '/f/v/s.mrlv', is_encrypted: 1, storage: 'private', size_bytes: 100 },
        { id: 'plain', uri: '/f/v/p.mp4', is_encrypted: 0, storage: 'private', size_bytes: 1 },
      ],
      BASE,
    );
    expect(picked.map((c) => c.id)).toEqual(['unknown', 'small', 'big']);
    expect(picked[0].sizeBytes).toBe(0);
  });
});
