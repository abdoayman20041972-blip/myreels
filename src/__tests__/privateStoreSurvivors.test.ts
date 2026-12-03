import { deleteFromGalleryWithSurvivors } from '../services/privateStore';

/**
 * H-02 (تقرير المرحلة 6) — the survivor-probe semantics of
 * deleteFromGalleryWithSurvivors.
 *
 * Native truth table (Android / expo-media-library): an asset that is
 * REALLY GONE makes getAssetInfoAsync RESOLVE null; a BROKEN QUERY (the
 * documented broken-device shape — EXIF re-read fails for every row)
 * THROWS. The old code mapped both to "deleted", so on such a device a
 * DENIED delete was reported as success while the originals stayed
 * exposed in the gallery.
 *
 * The fixed contract:
 *  - resolves null / trashed              → deleted (deterministic);
 *  - resolves a live asset                → survivor;
 *  - THROWS + no POSITIVE delete confirmation (threw, false, undefined) →
 *    survivor (M4: nothing proves the asset is gone, so it is not counted
 *    as deleted);
 *  - THROWS + the delete call resolved `true` → deleted (the v5.7
 *    anti-rollback rule: a flaky probe must never roll back a REAL delete
 *    and destroy the user's only copy; the sync leak-guard owns the
 *    follow-up).
 */

jest.mock('expo-media-library/legacy', () => ({
  deleteAssetsAsync: jest.fn(async () => true),
  getAssetInfoAsync: jest.fn(async () => null),
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  createAssetAsync: jest.fn(async () => ({ id: 'new-asset' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  SortBy: { creationTime: 'creationTime' },
}));
const mockMediaLibrary = jest.requireMock('expo-media-library/legacy') as {
  deleteAssetsAsync: jest.Mock;
  getAssetInfoAsync: jest.Mock;
};

jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  mockMediaLibrary.deleteAssetsAsync.mockResolvedValue(true);
  mockMediaLibrary.getAssetInfoAsync.mockResolvedValue(null);
});

describe('H-02: unverifiable probes after a FAILED delete are survivors', () => {
  it('denied delete (throws) + broken probes (throw) → ids come back as SURVIVORS', async () => {
    mockMediaLibrary.deleteAssetsAsync.mockRejectedValue(new Error('user denied'));
    mockMediaLibrary.getAssetInfoAsync.mockRejectedValue(new Error('EXIF read failed'));

    const outcome = await deleteFromGalleryWithSurvivors(['11', '12']);

    expect(outcome.survivors).toEqual(['11', '12']);
    expect(outcome.deleted).toEqual([]);
  });

  it('a delete call that never confirmed (resolved undefined) + broken probes → SURVIVORS', async () => {
    // M4 — `deleteAssetsAsync` only confirms with an explicit `true`. An OEM
    // wrapper that resolves nothing is not proof that any asset is gone.
    mockMediaLibrary.deleteAssetsAsync.mockResolvedValue(undefined);
    mockMediaLibrary.getAssetInfoAsync.mockRejectedValue(new Error('EXIF read failed'));

    const outcome = await deleteFromGalleryWithSurvivors(['71']);

    expect(outcome.survivors).toEqual(['71']);
    expect(outcome.deleted).toEqual([]);
  });

  it('silent OEM failure (resolve false) + broken probes → SURVIVORS', async () => {
    mockMediaLibrary.deleteAssetsAsync.mockResolvedValue(false);
    mockMediaLibrary.getAssetInfoAsync.mockRejectedValue(new Error('EXIF read failed'));

    const outcome = await deleteFromGalleryWithSurvivors(['21']);

    expect(outcome.survivors).toEqual(['21']);
    expect(outcome.deleted).toEqual([]);
  });
});

describe('H-02: deterministic probe results are honored', () => {
  it('probe resolves null (asset gone) → deleted', async () => {
    mockMediaLibrary.getAssetInfoAsync.mockResolvedValue(null);

    const outcome = await deleteFromGalleryWithSurvivors(['31', '32']);

    expect(outcome.deleted).toEqual(['31', '32']);
    expect(outcome.survivors).toEqual([]);
  });

  it('probe resolves a live asset → survivor', async () => {
    mockMediaLibrary.getAssetInfoAsync.mockResolvedValue({ id: '41' });

    const outcome = await deleteFromGalleryWithSurvivors(['41']);

    expect(outcome.survivors).toEqual(['41']);
    expect(outcome.deleted).toEqual([]);
  });

  it('probe resolves a TRASHED asset → deleted (Android 13+ trash route)', async () => {
    mockMediaLibrary.getAssetInfoAsync.mockResolvedValue({ id: '51', isTrashed: true });

    const outcome = await deleteFromGalleryWithSurvivors(['51']);

    expect(outcome.deleted).toEqual(['51']);
    expect(outcome.survivors).toEqual([]);
  });

  it('probe throws but the delete SUCCEEDED → deleted (anti-rollback rule)', async () => {
    mockMediaLibrary.deleteAssetsAsync.mockResolvedValue(true);
    mockMediaLibrary.getAssetInfoAsync.mockRejectedValue(new Error('EXIF read failed'));

    const outcome = await deleteFromGalleryWithSurvivors(['61']);

    // A flaky probe must never roll back a real delete — the leak-guard
    // owns any true survivor this hides.
    expect(outcome.deleted).toEqual(['61']);
    expect(outcome.survivors).toEqual([]);
  });
});

describe('H-02: empty batches are free', () => {
  it('no ids → nothing asked of MediaStore', async () => {
    const outcome = await deleteFromGalleryWithSurvivors([]);
    expect(outcome).toEqual({ deleted: [], survivors: [] });
    expect(mockMediaLibrary.deleteAssetsAsync).not.toHaveBeenCalled();
    expect(mockMediaLibrary.getAssetInfoAsync).not.toHaveBeenCalled();
  });
});
