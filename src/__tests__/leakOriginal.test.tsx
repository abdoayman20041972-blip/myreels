/**
 * 8.2.0 — the surviving gallery original of an APP-ONLY video.
 *
 * A move to «خاص بالتطبيق» whose system delete leaves the original behind no
 * longer rolls the row back: the row stays app-only with its sandbox copy and
 * the surviving original is registered as a leak. This file pins the two
 * halves of that promise:
 *  - the registry action (addLeaks merges by assetId; openOriginal opens the
 *    original in the gallery app, or falls back to the app's own VERIFIED
 *    delete when no app will take the asset, and never retries a denial);
 *  - the More sheet row that names the original, and its absence in a decoy
 *    session.
 */

import { fireEvent, render } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { useLeakStore } from '../state/leakStore';
import { useDecoyStore } from '../state/decoyStore';
import { MoreSheet } from '../features/feed/MoreSheet';
import { strings } from '../ui/strings.ar';
import type { VideoRow } from '../data/types';
import type { LeakEntry } from '../domain/leakScan';

jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({ __fake: true })) }));
jest.mock('../data/leakRepo', () => ({
  getGalleryLeaks: jest.fn(async () => []),
  setGalleryLeaks: jest.fn(async () => {}),
  removeGalleryLeaks: jest.fn(async () => []),
}));
jest.mock('../services/privateStore', () => ({ deleteFromGallery: jest.fn(async () => {}) }));
jest.mock('../services/permissions', () => ({ hasVideoPermission: jest.fn(async () => true) }));
jest.mock('expo-media-library/legacy', () => ({
  getAssetInfoAsync: jest.fn(async () => ({ id: 'asset-1', isTrashed: false })),
}));
jest.mock('../ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/Sheet', () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SheetHandle: () => null,
}));
jest.mock('../ui/useAccent', () => ({
  useAccent: () => '#FF3B5C',
  withAlpha: (hex: string) => hex,
}));
jest.mock('../ui/haptics', () => ({ hapticSuccess: jest.fn() }));

const priv = jest.requireMock('../services/privateStore');
const leakRepo = jest.requireMock('../data/leakRepo');
const media = jest.requireMock('expo-media-library/legacy');

const entry: LeakEntry = { videoId: 'v1', assetId: 'v1', by: 'id' };

function seed(leaks: LeakEntry[]): void {
  useLeakStore.setState({ hydrated: true, leaks, fixing: false });
}

describe('leakStore.addLeaks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    seed([]);
  });

  it('merges with what is registered and dedupes by assetId, then persists', async () => {
    seed([{ videoId: 'old', assetId: 'old', by: 'fingerprint' }]);

    await useLeakStore.getState().addLeaks([entry]);

    expect(useLeakStore.getState().leaks).toEqual([
      { videoId: 'old', assetId: 'old', by: 'fingerprint' },
      entry,
    ]);
    expect(leakRepo.setGalleryLeaks).toHaveBeenCalledTimes(1);
    expect(leakRepo.setGalleryLeaks.mock.calls[0][1]).toEqual([
      { videoId: 'old', assetId: 'old', by: 'fingerprint' },
      entry,
    ]);
  });

  it('re-registering the same asset replaces the entry instead of duplicating it', async () => {
    seed([{ videoId: 'v1', assetId: 'v1', by: 'fingerprint' }]);

    await useLeakStore.getState().addLeaks([entry]);

    expect(useLeakStore.getState().leaks).toEqual([entry]);
  });

  it('an empty add is a no-op (no write)', async () => {
    seed([]);
    await useLeakStore.getState().addLeaks([]);
    expect(leakRepo.setGalleryLeaks).not.toHaveBeenCalled();
  });
});

describe('leakStore.openOriginal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    seed([entry]);
    (media.getAssetInfoAsync as jest.Mock).mockResolvedValue({ id: 'v1', isTrashed: false });
    (priv.deleteFromGallery as jest.Mock).mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('hands the original to the gallery app when one accepts it', async () => {
    const canOpen = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    const outcome = await useLeakStore.getState().openOriginal(entry);

    expect(outcome).toBe('opened');
    expect(canOpen).toHaveBeenCalledWith('content://media/external/video/media/v1');
    expect(open).toHaveBeenCalledWith('content://media/external/video/media/v1');
    // He deletes it there: the app deletes nothing and keeps the warning.
    expect(priv.deleteFromGallery).not.toHaveBeenCalled();
    expect(useLeakStore.getState().leaks).toEqual([entry]);
  });

  it('falls back to the app own verified delete when no app takes the asset', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    const open = jest.spyOn(Linking, 'openURL');

    const outcome = await useLeakStore.getState().openOriginal(entry);

    expect(outcome).toBe('deleted');
    expect(open).not.toHaveBeenCalled();
    expect(priv.deleteFromGallery).toHaveBeenCalledWith(['v1']);
    // MediaStore confirmed it: the entry is dropped from memory and disk.
    expect(useLeakStore.getState().leaks).toEqual([]);
    expect(leakRepo.setGalleryLeaks.mock.calls.at(-1)?.[1]).toEqual([]);
  });

  it('a denial keeps the warning and never retries', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    (priv.deleteFromGallery as jest.Mock).mockRejectedValue(new Error('denied'));

    const outcome = await useLeakStore.getState().openOriginal(entry);

    expect(outcome).toBe('denied');
    expect(priv.deleteFromGallery).toHaveBeenCalledTimes(1);
    expect(useLeakStore.getState().leaks).toEqual([entry]);
    expect(leakRepo.setGalleryLeaks).not.toHaveBeenCalled();
  });

  it('reports no-permission without trying to delete', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    jest.requireMock('../services/permissions').hasVideoPermission.mockResolvedValueOnce(false);

    expect(await useLeakStore.getState().openOriginal(entry)).toBe('no-permission');
    expect(priv.deleteFromGallery).not.toHaveBeenCalled();
    expect(useLeakStore.getState().leaks).toEqual([entry]);
  });

  it('drops a stale entry when MediaStore no longer has the asset', async () => {
    (media.getAssetInfoAsync as jest.Mock).mockResolvedValueOnce(null);
    const canOpen = jest.spyOn(Linking, 'canOpenURL');

    const outcome = await useLeakStore.getState().openOriginal(entry);

    expect(outcome).toBe('gone');
    expect(canOpen).not.toHaveBeenCalled();
    expect(useLeakStore.getState().leaks).toEqual([]);
  });
});

describe('MoreSheet — the exposed original row', () => {
  const video = {
    id: 'v1',
    uri: 'file:///private/v1.mp4',
    filename: 'clip.mp4',
    folder_id: 'f1',
    storage: 'private',
    duration_ms: 12_000,
    width: 1080,
    height: 1920,
    file_created_at: 1,
    file_modified_at: 1,
    added_to_library_at: 1,
    is_missing: 0,
    is_hidden: 0,
    is_private: 1,
    watched_ms: 0,
    is_seen: 0,
    seen_at: null,
    liked: 0,
    liked_at: null,
    playback_rate: 1,
    playback_rate_custom: 0,
    custom_name: null,
    size_bytes: 1024,
    is_encrypted: 0,
  } as VideoRow;

  const noop = (): void => {};

  function renderSheet(): ReturnType<typeof render> {
    return render(
      <MoreSheet
        visible
        video={video}
        folderName="فيديوهات"
        onMarkUnseen={noop}
        onSpeed={noop}
        onToggleHidden={noop}
        onAddToFolder={noop}
        onMakeAppOnly={noop}
        onDelete={noop}
        onExportToGallery={noop}
        onRename={noop}
        onClose={noop}
      />,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
    useDecoyStore.getState().setActive(false);
    seed([]);
  });

  afterEach(() => {
    useDecoyStore.getState().setActive(false);
  });

  it('names the original and runs openOriginal for this video', async () => {
    seed([entry]);
    const openOriginal = jest
      .spyOn(useLeakStore.getState(), 'openOriginal')
      .mockResolvedValue('opened');

    const screen = await renderSheet();
    expect(screen.queryByText(strings.leakOriginalRow)).not.toBeNull();
    // The hint NAMES the original.
    expect(
      screen.queryByText(strings.leakOriginalRowHint.replace('%1', 'clip.mp4')),
    ).not.toBeNull();

    fireEvent.press(screen.getByLabelText(strings.leakOriginalA11y));
    expect(openOriginal).toHaveBeenCalledWith(entry);
  });

  it('shows no such row when the original is really gone', async () => {
    seed([]);
    const screen = await renderSheet();
    expect(screen.queryByText(strings.leakOriginalRow)).toBeNull();
  });

  it('a decoy session never shows it', async () => {
    seed([entry]);
    useDecoyStore.getState().setActive(true);
    const screen = await renderSheet();
    expect(screen.queryByText(strings.leakOriginalRow)).toBeNull();
  });
});
