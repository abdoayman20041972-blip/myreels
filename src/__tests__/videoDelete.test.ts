import { deleteVideosFromDevice, deleteVideosCounted } from '../services/videoDelete';

/**
 * v6.10.x (تقرير المرحلة 4، V-06) — deletion safety:
 *
 * 1. The DB transaction commits BEFORE any private file is unlinked (file
 *    operations cannot roll back — a failed commit used to leave files
 *    already deleted while the rows stayed alive).
 * 2. A failed transaction surfaces 'error' (the outcome existed but was
 *    never produced).
 */

let mockSettingsMap: Map<string, string>;
let markMissing: jest.Mock;
let mockMarkVideosMissing: jest.Mock;
let mockLibraryVideos: Map<string, unknown>;

import { openDatabase } from '../data/db';
import * as videosRepo from '../data/videosRepo';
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
    }),
  },
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
  // 8.3.0 — no «All files access» in this harness, and every file here is
  // app-private, so the external-root guard never fires.
  hasAllFilesAccess: jest.fn(() => false),
}));

jest.mock('../services/privateStore', () => ({
  deleteFromGallery: jest.fn(),
  deletePrivateFile: jest.fn(),
  privateFileExists: jest.fn(() => true),
  isOnExternalRoot: jest.fn(async () => false),
}));

const mockTrashGallery = jest.fn();
const mockTrashPrivate = jest.fn();
const mockUndoTrash = jest.fn();
jest.mock('../services/trash', () => ({
  trashGalleryVideo: (...a: unknown[]) => mockTrashGallery(...a),
  trashPrivateVideo: (...a: unknown[]) => mockTrashPrivate(...a),
  undoTrashItem: (...a: unknown[]) => mockUndoTrash(...a),
}));

const mockDiscardHeld = jest.fn();
jest.mock('../services/originalHold', () => ({
  discardHeldFor: (...a: unknown[]) => mockDiscardHeld(...a),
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
    mockTrashGallery.mockReset().mockImplementation(async (v: { id: string }) => ({ video_id: v.id }));
    mockTrashPrivate.mockReset().mockImplementation(async (v: { id: string }) => ({ video_id: v.id }));
    mockUndoTrash.mockReset().mockResolvedValue(undefined);
    mockDiscardHeld.mockReset();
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
    // The private file moved into the trash is put back.
    expect(mockUndoTrash).toHaveBeenCalledTimes(1);
  });

  it('does NOT delete a gallery video whose trash copy failed', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery' }));
    mockTrashGallery.mockRejectedValue(new Error('no space'));
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
      }),
    });
    const outcome = await deleteVideosFromDevice(['g1']);
    expect(outcome).toBe('error');
    expect(deleteFromGallery).not.toHaveBeenCalled();
    expect(markMissing).not.toHaveBeenCalled();
  });

  it('undoes the trash copy when the system dialog is denied', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery' }));
    (deleteFromGallery as unknown as jest.Mock).mockRejectedValue(new Error('denied'));
    const outcome = await deleteVideosFromDevice(['g1']);
    expect(outcome).toBe('denied');
    expect(mockUndoTrash).toHaveBeenCalledTimes(1);
  });

  it('moves private files into the trash before the transaction and never unlinks them', async () => {
    mockLibraryVideos.set(
      'p1',
      makeVideo({ id: 'p1', uri: 'file:///sandbox/p1.mp4', storage: 'private' }),
    );
    const order: string[] = [];
    markMissing.mockImplementation(async () => {
      order.push('markMissing');
    });
    mockTrashPrivate.mockImplementation(async (v: { id: string }) => {
      order.push('trashMove');
      return { video_id: v.id };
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
    expect(order).toEqual(['trashMove', 'tx-begin', 'markMissing', 'tx-commit']);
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

  it('F2: a delete never touches the parked originals (the trash can still restore it)', async () => {
    mockLibraryVideos.set('p1', makeVideo({ id: 'p1', uri: 'file:///sandbox/p1.mp4', storage: 'private' }));
    const order: string[] = [];
    mockDiscardHeld.mockImplementation(() => order.push('discard'));
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
        order.push('tx-commit');
      }),
    });
    mockMarkVideosMissing.mockImplementation(() => order.push('library-hidden'));
    await deleteVideosFromDevice(['p1']);
    expect(order).toEqual(['tx-commit', 'library-hidden']);
    expect(mockDiscardHeld).not.toHaveBeenCalled();

    mockDiscardHeld.mockClear();
    mockLibraryVideos.set('p2', makeVideo({ id: 'p2', uri: 'file:///sandbox/p2.mp4', storage: 'private' }));
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
        throw new Error('disk I/O error');
      }),
    });
    expect(await deleteVideosFromDevice(['p2'])).toBe('error');
    expect(mockDiscardHeld).not.toHaveBeenCalled();
  });

  it('F2: a trash move that failed leaves the video (and its parked original) alone', async () => {
    mockLibraryVideos.set('p3', makeVideo({ id: 'p3', uri: 'file:///sandbox/p3.mp4', storage: 'private' }));
    mockTrashPrivate.mockRejectedValue(new Error('move failed'));
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
      }),
    });
    await deleteVideosFromDevice(['p3']);
    expect(mockDiscardHeld).not.toHaveBeenCalled();
  });
});

describe('deleteVideosCounted (L13 — the count is what really happened)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettingsMap = new Map();
    markMissing = videosRepo.markMissing as unknown as jest.Mock;
    mockMarkVideosMissing = jest.fn();
    mockLibraryVideos = new Map<string, unknown>();
    mockTrashGallery.mockReset().mockImplementation(async (v: { id: string }) => ({ video_id: v.id }));
    mockTrashPrivate.mockReset().mockImplementation(async (v: { id: string }) => ({ video_id: v.id }));
    mockUndoTrash.mockReset().mockResolvedValue(undefined);
    (deleteFromGallery as unknown as jest.Mock).mockReset();
    (openDatabase as unknown as jest.Mock).mockResolvedValue({
      __fake: true,
      withTransactionAsync: jest.fn(async (body: () => Promise<void>) => {
        await body();
      }),
    });
  });

  it('counts only the videos that moved: one private move failed, so 2 of 3', async () => {
    for (const id of ['p1', 'p2', 'p3']) {
      mockLibraryVideos.set(id, makeVideo({ id, storage: 'private' }));
    }
    mockTrashPrivate.mockImplementation(async (v: { id: string }) => {
      if (v.id === 'p2') {
        throw new Error('no space');
      }
      return { video_id: v.id };
    });
    const r = await deleteVideosCounted(['p1', 'p2', 'p3']);
    expect(r).toEqual({ outcome: 'error', deleted: 2, total: 3 });
    expect(mockMarkVideosMissing).toHaveBeenCalledWith(['p1', 'p3']);
  });

  it('does not count ids that are not in the library', async () => {
    mockLibraryVideos.set('p1', makeVideo({ id: 'p1', storage: 'private' }));
    const r = await deleteVideosCounted(['p1', 'ghost']);
    expect(r).toEqual({ outcome: 'ok', deleted: 1, total: 1 });
  });

  it('a selection of only ghost ids is not a partial delete', async () => {
    const r = await deleteVideosCounted(['ghost-a', 'ghost-b']);
    expect(r).toEqual({ outcome: 'ok', deleted: 0, total: 0 });
    expect(r.deleted < r.total).toBe(false);
  });

  it('a denied dialog deleted nothing', async () => {
    mockLibraryVideos.set('g1', makeVideo({ id: 'g1', storage: 'gallery' }));
    (deleteFromGallery as unknown as jest.Mock).mockRejectedValue(new Error('denied'));
    const r = await deleteVideosCounted(['g1']);
    expect(r).toEqual({ outcome: 'denied', deleted: 0, total: 1 });
  });

  it('deleteVideosFromDevice keeps returning the bare outcome', async () => {
    mockLibraryVideos.set('p1', makeVideo({ id: 'p1', storage: 'private' }));
    expect(await deleteVideosFromDevice(['p1'])).toBe('ok');
  });
});
