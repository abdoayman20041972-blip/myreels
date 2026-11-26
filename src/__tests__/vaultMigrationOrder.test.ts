import type { VideoRow } from '../data/types';
import { useLibraryStore } from '../state/libraryStore';
import { migrateHiddenToVaultIfNeeded } from '../services/vaultMigration';

/**
 * H-07 (تقرير المرحلة 6) — the journal/flip ORDER in the hidden→vault
 * migration.
 *
 * The old order (convertToPrivate → journalPendingDeletes) had a real
 * crash window: a process death between the two stranded the row as
 * `private` with NO journal entry — the upgrade only re-examines
 * `storage === 'gallery'` rows, so the gallery ORIGINAL stayed exposed
 * forever with nothing tracking it. The journal must be written BEFORE
 * the row flips; the boot recovery (which double-checks the row is really
 * private before finishing the delete) then owns every interrupted
 * outcome.
 */

const mockFakeDb = { withTransactionAsync: jest.fn(async (fn: () => Promise<void>) => fn()) };

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    id: 'v1',
    uri: 'file://v1.mp4',
    filename: 'v1.mp4',
    folder_id: 'f1',
    storage: 'gallery' as const,
    duration_ms: 20000,
    width: 1080,
    height: 1920,
    file_created_at: 100,
    file_modified_at: 100,
    added_to_library_at: 100,
    is_missing: 0,
    is_hidden: 1,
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

function seedStore(videos: VideoRow[]): void {
  useLibraryStore.setState({
    hydrated: true,
    videos: new Map(videos.map((v) => [v.id, v])),
    folders: new Map(),
    commentCounts: {},
    lastSyncAt: null,
    syncing: false,
  });
}

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => mockFakeDb),
}));
jest.mock('../data/videosRepo', () => ({
  getAllVideos: jest.fn(),
  convertToPrivate: jest.fn(),
  revertToGallery: jest.fn(),
}));
jest.mock('../data/foldersRepo', () => ({ upsertFolders: jest.fn() }));
jest.mock('../data/settingsRepo', () => ({
  getSetting: jest.fn(async () => null),
  setSetting: jest.fn(),
  SETTINGS_KEYS: { lastSyncAt: 'lastSyncAt', vaultMigrationDeniedAt: 'vaultMigrationDeniedAt' },
}));
jest.mock('../data/commentsRepo', () => ({ countsByVideo: jest.fn(async () => ({})) }));
jest.mock('../services/privateStore', () => ({
  copyGalleryFileToPrivate: jest.fn(async (_id: string, filename: string, area: string) => ({
    uri: `file://${area}/${filename}`,
    filename,
  })),
  deletePrivateFile: jest.fn(),
  deleteFromGallery: jest.fn(),
  deleteFromGalleryWithSurvivors: jest.fn(
    async (ids: string[]) => ({ deleted: ids, survivors: [] as string[] }),
  ),
  exportPrivateToGallery: jest.fn(),
}));
jest.mock('../services/deleteRecovery', () => ({
  journalPendingDeletes: jest.fn(async () => []),
  removePendingDeletes: jest.fn(async () => []),
}));
jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
  readVideoPermission: jest.fn(async () => null),
  requestVideoPermission: jest.fn(async () => null),
  openSystemSettings: jest.fn(),
}));
jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
  errorLogEntries: jest.fn(() => []),
  shareErrorLogText: jest.fn(() => ''),
  clearErrorLog: jest.fn(),
}));

const priv = jest.requireMock('../services/privateStore');
const recovery = jest.requireMock('../services/deleteRecovery');
const repo = jest.requireMock('../data/videosRepo');

beforeEach(() => {
  jest.clearAllMocks();
  (repo.convertToPrivate as jest.Mock).mockReset();
  (repo.getAllVideos as jest.Mock).mockResolvedValue([
    makeVideo({ id: 'h1', filename: 'h1.mp4', uri: 'file://h1.mp4' }),
    makeVideo({ id: 'h2', filename: 'h2.mp4', uri: 'file://h2.mp4' }),
  ]);
  seedStore([
    makeVideo({ id: 'h1', filename: 'h1.mp4', uri: 'file://h1.mp4' }),
    makeVideo({ id: 'h2', filename: 'h2.mp4', uri: 'file://h2.mp4' }),
  ]);
});

describe('H-07: the hidden→vault migration journals BEFORE the row flip', () => {
  it('happy path — journal is written before convertToPrivate, for every row', async () => {
    const result = await migrateHiddenToVaultIfNeeded();

    expect(result).toEqual({ ran: true, moved: 2, denied: false });
    const journalMock = recovery.journalPendingDeletes as jest.Mock;
    const flipMock = repo.convertToPrivate as jest.Mock;
    for (const id of ['h1', 'h2']) {
      const journalIdx = journalMock.mock.calls.findIndex((c) => c[0][0].id === id);
      const flipIdx = flipMock.mock.calls.findIndex((c) => c[1] === id);
      expect(journalIdx).toBeGreaterThanOrEqual(0);
      expect(flipIdx).toBeGreaterThanOrEqual(0);
      // The ordering that closes the crash window.
      expect(journalMock.mock.invocationCallOrder[journalIdx]).toBeLessThan(
        flipMock.mock.invocationCallOrder[flipIdx],
      );
    }
  });

  it('a crash BETWEEN journal and flip leaves the journal entry behind (recovery owns it)', async () => {
    // The process "dies" right after the journal write: the flip throws.
    (repo.convertToPrivate as jest.Mock).mockRejectedValue(new Error('process killed'));

    const result = await migrateHiddenToVaultIfNeeded();

    // The row never moved and nothing was deleted — but the JOURNAL exists,
    // so the boot recovery (not a silent gap) owns the pending original.
    expect(result.ran).toBe(false);
    expect(recovery.journalPendingDeletes).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'h1', uri: 'file://h1.mp4', isHidden: true }),
    ]);
    expect(priv.deleteFromGalleryWithSurvivors).not.toHaveBeenCalled();
    expect(recovery.removePendingDeletes).not.toHaveBeenCalled();
  });

  it('the journal entry carries the pre-flip identity (id/uri/folder/isHidden)', async () => {
    await migrateHiddenToVaultIfNeeded();

    expect(recovery.journalPendingDeletes).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 'h1',
        uri: 'file://h1.mp4',
        filename: 'h1.mp4',
        folderId: 'f1',
        isHidden: true,
      }),
    ]);
  });
});
