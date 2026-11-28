/** 8.0.0 Phase 2 (F2) — purging a trashed video also discards its parked originals. */
const mockOrder: string[] = [];
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));
jest.mock('../data/videosRepo', () => ({}));
jest.mock('../data/trashRepo', () => ({
  removeTrashItem: jest.fn(async () => {
    mockOrder.push('row-removed');
  }),
  getTrashItems: jest.fn(async () => []),
}));
jest.mock('../state/libraryStore', () => ({ useLibraryStore: { getState: () => ({}) } }));
jest.mock('../services/privateStore', () => ({
  copyGalleryFileToPrivate: jest.fn(),
  deletePrivateFile: jest.fn(() => {
    mockOrder.push('file-deleted');
  }),
  moveWithinPrivate: jest.fn(),
  privateFileExists: jest.fn(() => true),
}));
jest.mock('../services/encryptedThumbs', () => ({ dropEncryptedThumb: jest.fn() }));
jest.mock('../services/originalHold', () => ({
  discardHeldFor: jest.fn((id: string) => {
    mockOrder.push(`discard:${id}`);
    return 1;
  }),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

import { deleteForever } from '../services/trash';

it('deleteForever: row removed, file deleted, then parked originals discarded', async () => {
  mockOrder.length = 0;
  await deleteForever({
    video_id: 'v9',
    trash_uri: 'file:///t/v9.mp4',
    filename: 'v9.mp4',
    original_storage: 'private',
    original_uri: 'file:///p/v9.mp4',
    size_bytes: 1,
    deleted_at: 1,
  });
  expect(mockOrder).toEqual(['row-removed', 'file-deleted', 'discard:v9']);
});

it('deleteForever still resolves when nothing could be discarded (a failed discard is retried by the sweep rules)', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const hold = require('../services/originalHold') as { discardHeldFor: jest.Mock };
  hold.discardHeldFor.mockReturnValueOnce(0);
  await expect(
    deleteForever({
      video_id: 'v8',
      trash_uri: 'file:///t/v8.mp4',
      filename: 'v8.mp4',
      original_storage: 'private',
      original_uri: 'file:///p/v8.mp4',
      size_bytes: 1,
      deleted_at: 1,
    }),
  ).resolves.toBeUndefined();
});
