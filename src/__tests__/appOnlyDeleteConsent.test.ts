import { deleteFromGalleryWithSurvivors } from '../services/privateStore';

/**
 * 8.2.2 — DELETING MEDIA THIS APP DOES NOT OWN.
 *
 * The legacy expo API (`deleteAssetsAsync`) deletes with a plain
 * `ContentResolver.delete()` per row, which scoped storage REFUSES for a row
 * another app created: TikTok's videos are TikTok's rows, so they survived
 * while the app reported the move as a success. The package's new API
 * (`expo-media-library/next`, `Asset.delete`) goes through
 * `MediaStore.createDeleteRequest`, the ONE system consent dialog that lets an
 * app remove media it does not own.
 *
 * These tests pin the wiring, not the device: which API is asked, that a
 * cancelled dialog is NOT a delete, and that a build without the new API keeps
 * the old behaviour instead of losing every delete.
 */

jest.mock('expo-media-library/next', () => {
  class Asset {
    id: string;
    constructor(id: string) {
      this.id = id;
    }
    static delete = jest.fn();
  }
  return { Asset };
});

jest.mock('expo-media-library/legacy', () => ({
  deleteAssetsAsync: jest.fn(async () => true),
  getAssetInfoAsync: jest.fn(async () => null),
  getAssetsAsync: jest.fn(async () => ({ assets: [], endCursor: null, hasNextPage: false })),
  createAssetAsync: jest.fn(async () => ({ id: 'new-asset' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  SortBy: { creationTime: 'creationTime' },
}));

jest.mock('../state/uiStore', () => ({
  withSystemDialogGuard: (fn: () => unknown) => fn(),
}));

jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

const nextApi = jest.requireMock('expo-media-library/next') as {
  Asset: { delete: jest.Mock };
};
const legacy = jest.requireMock('expo-media-library/legacy') as {
  deleteAssetsAsync: jest.Mock;
  getAssetInfoAsync: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  nextApi.Asset.delete.mockResolvedValue(true);
  legacy.deleteAssetsAsync.mockResolvedValue(true);
  legacy.getAssetInfoAsync.mockResolvedValue(null);
});

const URI_A = 'content://media/external/video/media/101';
const URI_B = 'content://media/external/video/media/102';

it('asks the system consent dialog first when the ids ARE media uris', async () => {
  const outcome = await deleteFromGalleryWithSurvivors([URI_A, URI_B]);

  expect(nextApi.Asset.delete).toHaveBeenCalledTimes(1);
  // One Asset per id: that is how the native side builds the delete request.
  const assets = nextApi.Asset.delete.mock.calls[0][0] as { id: string }[];
  expect(assets.map((a) => a.id)).toEqual([URI_A, URI_B]);
  expect(legacy.deleteAssetsAsync).not.toHaveBeenCalled();
  expect(outcome.deleted).toEqual([URI_A, URI_B]);
  expect(outcome.survivors).toEqual([]);
});

it('8.3.6 — bare MediaStore ids skip the next API instead of logging a rejection', async () => {
  // The ids this app stores come from the picker: '101', not a content:// uri.
  // The next API rejects those with "All requested items must be referenced by
  // specific ID", so asking it produced an error line and nothing else.
  const outcome = await deleteFromGalleryWithSurvivors(['101']);

  expect(nextApi.Asset.delete).not.toHaveBeenCalled();
  expect(legacy.deleteAssetsAsync).toHaveBeenCalledWith(['101']);
  expect(outcome.deleted).toEqual(['101']);
});

it('a CANCELLED dialog is not a delete: the originals come back as survivors', async () => {
  // The user dismissed the dialog, so every row is still in MediaStore.
  nextApi.Asset.delete.mockResolvedValue(false);
  legacy.getAssetInfoAsync.mockResolvedValue({ id: '101', uri: 'content://media/101' });

  const outcome = await deleteFromGalleryWithSurvivors([URI_A]);

  expect(outcome.deleted).toEqual([]);
  expect(outcome.survivors).toEqual([URI_A]);
  // A cancelled dialog must never be "finished off" by the legacy call.
  expect(legacy.deleteAssetsAsync).not.toHaveBeenCalled();
});

it('a build WITHOUT the new API keeps the old behaviour instead of losing the delete', async () => {
  nextApi.Asset.delete.mockRejectedValue(new Error('no such native module'));

  const outcome = await deleteFromGalleryWithSurvivors(['201']);

  expect(legacy.deleteAssetsAsync).toHaveBeenCalledWith(['201']);
  expect(outcome.deleted).toEqual(['201']);
});

it('the probe still decides: a dialog that returned true but left the row is a survivor', async () => {
  // The dialog was approved but the platform left the row alive (a cloud-backed
  // or still-pending row). Nothing proves it is gone, so it is not "deleted".
  legacy.getAssetInfoAsync.mockResolvedValue({ id: '301', uri: 'content://media/301' });

  const outcome = await deleteFromGalleryWithSurvivors(['301']);

  expect(outcome.deleted).toEqual([]);
  expect(outcome.survivors).toEqual(['301']);
});
