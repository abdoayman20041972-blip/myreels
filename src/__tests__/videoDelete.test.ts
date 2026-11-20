import { deleteVideosFromDevice, runDailyCleanupIfNeeded } from '../services/videoDelete';

/**
 * v6.10.x (تقرير المرحلة 4، V-06) — deletion safety:
 *
 * 1. The DB transaction commits BEFORE any private file is unlinked (file
 *    operations cannot roll back — a failed commit used to leave files
 *    already deleted while the rows stayed alive).
 * 2. A failed transaction surfaces 'error' (the outcome existed but was
 *    never produced).
 * 3. The daily silent auto-delete EXCLUDES private rows (vault / app-only /
 *    downloads) and records its day key only after a settled outcome.
 */

let mockSettingsMap: Map<string, string>;
let markMissing: jest.Mock;
let mockMarkVideosMissing: jest.Mock;
let mockLibraryVideos: Map<string, unknown>;

import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
import { getSetting, setSetting } from '../data/settingsRepo';
import { deleteFromGallery, deletePrivateFile } from '../services/privateStore';

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({
    __fake: true,
    withTransactionAsync: jest.fn(),
  })),
}));
jest.mock('../data/videosRepo', () => ({
  markMissing: jest.fn(),
  getVideoById: jest.fn(),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    lastDailyDeleteAt: 'last_daily_delete_at',
    pendingGalleryDeletes: 'pending_gallery_deletes',
  },
  getSetting: jest.fn(async (_db: unknown, key: string) => mockSettingsMap.get(key) ?? null),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    mockSettingsMap.set(key, value);
  }),
}));

jest.mock('../data/leakRepo', () => ({
  getGalleryLeaks: jest.fn(async () => []),
  removeGalleryLeaks: jest.fn(async () => []),
}));

jest.mock('../state/libraryStore', () => ({
  libraryStore: {
    getState: () => ({
      get videos() {
        return mockLibraryVideos;
      },
      markVideosMissing: (...args: unknown[]) => mockMarkVideosMissing(...args),
    }),
  },
}));

jest.mock('../state/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({
      hydrated: true,
      dailyDeleteEnabled: true,
    }),
  },
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

jest.mock('../services/privateStore', () => ({
  deleteFromGallery: jest.fn(),
  deletePrivateFile: jest.fn(),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

type VideoRowLike = {
  id: string;
  uri: string;
  storage: 'gallery' | 'private';
  is_missing: 0 | 1;
  is_seen: 0 | 1;
};

function makeVideo(overrides: Partial<VideoRowLike>): VideoRowLike {
  return {
    id: 'v1',
    uri: 'file:///data/v1.mp4',
    storage: 'gallery',
    is_missing: 0,
    is_seen: 0,
    ...overrides,
  };
}

describe('deleteVideosFromDevice (V-06 — DB-first ordering + error outcome)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettingsMap = new Map();
    markMissing = videosRepo.markMissing as unknown as jest.Mock;
    mockMarkVideosMissing = jest.fn();
    (deleteFromGallery as unknown as jest.Mock).mockReset();
    (deletePrivateFile as unknown as jest.Mock).mockReset();
    mockLibraryVideos = new Map<string, unknown>();
  });

  it('returns error and deletes NO file when the mark-missing transaction fails', async () => {
    mockLibraryVideos.set(
      'p1',
      makeVideo({ id: 'p1', uri: 'file:///sandbox/p1.mp4', storage: 'private' }),
    );
    // The transaction "commits" nothing: it throws after the body runs.
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
        throw new Error('disk I/O error');
      }),
    });

    const outcome = await deleteVideosFromDevice(['p1']);

    // The flags were attempted, but NOTHING irreversible happened: the file
    // is still on disk and the in-memory library was never touched.
    expect(outcome).toBe('error');
    expect(markMissing).toHaveBeenCalledWith(expect.anything(), 'p1');
    expect(deletePrivateFile).not.toHaveBeenCalled();
    expect(mockMarkVideosMissing).not.toHaveBeenCalled();
  });

  it('unlinks private files only AFTER the transaction committed', async () => {
    mockLibraryVideos.set(
      'p1',
      makeVideo({ id: 'p1', uri: 'file:///sandbox/p1.mp4', storage: 'private' }),
    );
    const order: string[] = [];
    markMissing.mockImplementation(async () => {
      order.push('markMissing');
    });
    (deletePrivateFile as unknown as jest.Mock).mockImplementation(() => {
      order.push('deletePrivateFile');
    });
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        order.push('tx-begin');
        await body();
        order.push('tx-commit');
      }),
    });

    const outcome = await deleteVideosFromDevice(['p1']);

    expect(outcome).toBe('ok');
    expect(order).toEqual(['tx-begin', 'markMissing', 'tx-commit', 'deletePrivateFile']);
    expect(mockMarkVideosMissing).toHaveBeenCalledWith(['p1']);
  });

  it('gallery deletes still run through the verified system dialog', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery' }));
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
      }),
    });
    (deleteFromGallery as unknown as jest.Mock).mockResolvedValue(undefined);

    const outcome = await deleteVideosFromDevice(['g1']);
    expect(outcome).toBe('ok');
    expect(deleteFromGallery).toHaveBeenCalledWith(['g1']);
  });
});

describe('runDailyCleanupIfNeeded (V-06 — private rows excluded, day key after settle)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettingsMap = new Map();
    markMissing = videosRepo.markMissing as unknown as jest.Mock;
    mockMarkVideosMissing = jest.fn();
    (deleteFromGallery as unknown as jest.Mock).mockReset();
    (deletePrivateFile as unknown as jest.Mock).mockReset();
    mockLibraryVideos = new Map<string, unknown>();
    (openDatabase as unknown as jest.Mock).mockReset().mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
      }),
    });
  });

  it('targets only GALLERY rows — the vault/app-only/private downloads never go silently', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery', is_seen: 1 }));
    mockLibraryVideos.set('p1', makeVideo({ id: 'p1', storage: 'private', is_seen: 1 }));
    mockLibraryVideos.set('p2', makeVideo({ id: 'p2', storage: 'private', is_seen: 1 }));

    const result = await runDailyCleanupIfNeeded();

    expect(deleteFromGallery).toHaveBeenCalledTimes(1);
    expect(deleteFromGallery).toHaveBeenCalledWith(['g1']);
    expect(result.deleted).toBe(1);
  });

  it('records the day key only after a settled ok outcome — a denial retries next open', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery', is_seen: 1 }));
    (deleteFromGallery as unknown as jest.Mock).mockRejectedValue(new Error('denied'));

    const result = await runDailyCleanupIfNeeded();

    expect(result.outcome).toBe('denied');
    expect(await getSetting(null as never, 'last_daily_delete_at')).toBeNull();

    // Next open (same day): the cleanup asks again instead of staying
    // suppressed for the whole day.
    const again = await runDailyCleanupIfNeeded();
    expect(again.ran).toBe(true);
  });

  it('records the day key when nothing needed deleting (settled no-videos)', async () => {
    mockLibraryVideos.set('p1', makeVideo({ id: 'p1', storage: 'private', is_seen: 1 }));

    const result = await runDailyCleanupIfNeeded();

    expect(result.outcome).toBe('no-videos');
    expect(await getSetting(null as never, 'last_daily_delete_at')).not.toBeNull();
    expect(setSetting).toHaveBeenCalled();
  });
});
