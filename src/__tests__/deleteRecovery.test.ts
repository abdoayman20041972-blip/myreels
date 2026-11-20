import { recoverPendingGalleryDeletes } from '../services/deleteRecovery';
import { deleteFromGallery } from '../services/privateStore';
import * as videosRepo from '../data/videosRepo';
import { getGalleryLeaks, removeGalleryLeaks } from '../data/leakRepo';
import { getSetting } from '../data/settingsRepo';

/**
 * v6.10.x (تقرير المرحلة 4، V-06) — the recovery bookkeeping hole.
 *
 * Finishing an interrupted to-private batch used to delete the gallery
 * originals and clear the journal, but the `gallery_leaks` records and any
 * duplicate gallery rows survived silently. The fixed recovery mirrors what
 * videoDelete does: related leak assets join the same system dialog, then
 * duplicate rows go missing and the leak records settle with the journal.
 */

let mockSettingsMap: Map<string, string>;

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fake: true })),
}));

jest.mock('../data/videosRepo', () => ({
  getVideoById: jest.fn(),
  markMissing: jest.fn(),
}));

jest.mock('../data/settingsRepo', () => ({
  SETTINGS_KEYS: {
    pendingGalleryDeletes: 'pending_gallery_deletes',
    lastDailyDeleteAt: 'last_daily_delete_at',
  },
  getSetting: jest.fn(async (_db: unknown, key: string) => mockSettingsMap.get(key) ?? null),
  setSetting: jest.fn(async (_db: unknown, key: string, value: string) => {
    mockSettingsMap.set(key, value);
  }),
}));

jest.mock('../data/leakRepo', () => ({
  getGalleryLeaks: jest.fn(),
  removeGalleryLeaks: jest.fn(),
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

jest.mock('../services/privateStore', () => ({
  deleteFromGallery: jest.fn(),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

function journal(entries: { id: string }[]): void {
  mockSettingsMap.set(
    'pending_gallery_deletes',
    JSON.stringify(
      entries.map((e) => ({
        id: e.id,
        uri: `content://media/external/video/media/${e.id}`,
        filename: `${e.id}.mp4`,
        folderId: 'f1',
        isHidden: false,
      })),
    ),
  );
}

async function pendingJournal(): Promise<unknown[]> {
  const raw = await getSetting(null as never, 'pending_gallery_deletes');
  return raw ? (JSON.parse(raw) as unknown[]) : [];
}

describe('recoverPendingGalleryDeletes (V-06 — leak + duplicate cleanup)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSettingsMap = new Map();
    (deleteFromGallery as unknown as jest.Mock).mockReset().mockResolvedValue(undefined);
    (videosRepo.getVideoById as unknown as jest.Mock).mockReset();
    (videosRepo.markMissing as unknown as jest.Mock).mockReset().mockResolvedValue(undefined);
    (getGalleryLeaks as unknown as jest.Mock).mockReset().mockResolvedValue([]);
    (removeGalleryLeaks as unknown as jest.Mock).mockReset().mockResolvedValue([]);
  });

  it('deletes the originals, clears the leaks and the journal in one settled sweep', async () => {
    journal([{ id: '100' }]);
    // The row converted to private during the interrupted batch.
    (videosRepo.getVideoById as unknown as jest.Mock).mockResolvedValue({
      id: '100',
      storage: 'private',
    });
    // A fingerprint-matched leak for the same video (a second gallery copy).
    (getGalleryLeaks as unknown as jest.Mock).mockResolvedValue([
      { videoId: '100', assetId: '555', by: 'fingerprint' },
    ]);

    const cleaned = await recoverPendingGalleryDeletes();

    expect(cleaned).toBe(1);
    // The leaked copy joined the SAME system dialog as the original.
    expect(deleteFromGallery).toHaveBeenCalledWith(['100', '555']);
    // Leak records settled with the journal.
    expect(removeGalleryLeaks).toHaveBeenCalledWith(expect.anything(), {
      assetIds: ['100', '555'],
      videoIds: ['100'],
    });
    // The journal is empty now.
    expect(await pendingJournal()).toEqual([]);
  });

  it('marks a DUPLICATE gallery row keyed by a deleted asset as missing', async () => {
    journal([{ id: '100' }]);
    (videosRepo.getVideoById as unknown as jest.Mock).mockImplementation(
      async (_db: unknown, id: string) => {
        if (id === '100') {
          return { id: '100', storage: 'private' };
        }
        // 555: a duplicate gallery row the sync re-added for the same file.
        if (id === '555') {
          return { id: '555', storage: 'gallery' };
        }
        return null;
      },
    );
    (getGalleryLeaks as unknown as jest.Mock).mockResolvedValue([
      { videoId: '100', assetId: '555', by: 'fingerprint' },
    ]);

    await recoverPendingGalleryDeletes();

    expect(videosRepo.markMissing).toHaveBeenCalledWith(expect.anything(), '555');
    expect(videosRepo.markMissing).not.toHaveBeenCalledWith(expect.anything(), '100');
  });

  it('keeps the journal when the system dialog is denied (retry next boot)', async () => {
    journal([{ id: '100' }]);
    (videosRepo.getVideoById as unknown as jest.Mock).mockResolvedValue({
      id: '100',
      storage: 'private',
    });
    (deleteFromGallery as unknown as jest.Mock).mockRejectedValue(new Error('user denied'));

    const cleaned = await recoverPendingGalleryDeletes();

    expect(cleaned).toBe(0);
    expect(removeGalleryLeaks).not.toHaveBeenCalled();
    expect(await pendingJournal()).toHaveLength(1);
  });

  it('ignores entries whose row rolled back to the gallery (original is live)', async () => {
    journal([{ id: '100' }]);
    (videosRepo.getVideoById as unknown as jest.Mock).mockResolvedValue({
      id: '100',
      storage: 'gallery',
    });

    const cleaned = await recoverPendingGalleryDeletes();

    expect(cleaned).toBe(0);
    expect(deleteFromGallery).not.toHaveBeenCalled();
  });
});
