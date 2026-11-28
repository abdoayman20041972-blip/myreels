import { render, fireEvent, act } from '@testing-library/react-native';
import { MoreSheet } from '../features/feed/MoreSheet';
import { useDecoyStore } from '../state/decoyStore';
import { strings } from '../ui/strings.ar';
import type { VideoRow } from '../data/types';

/**
 * 8.0.0 phase 1 — rename keyboard closing. The playing video's row is
 * rewritten about every 5s (watch-time save), so MoreSheet gets a NEW `video`
 * object with the same id. That must not close the rename field or clobber
 * the draft; a different video must still reseed it.
 */
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/Sheet', () => ({
  Sheet: ({ children, visible }: { children: React.ReactNode; visible: boolean }) =>
    visible ? <>{children}</> : null,
  SheetHandle: () => null,
}));
jest.mock('../ui/useAccent', () => ({
  useAccent: () => '#FF3B5C',
  withAlpha: (hex: string) => hex,
}));
jest.mock('../ui/haptics', () => ({ hapticSuccess: jest.fn() }));

const galleryVideo: VideoRow = {
  id: 'v1',
  uri: 'file:///gallery/v1.mp4',
  filename: 'v1.mp4',
  folder_id: 'f1',
  storage: 'gallery',
  duration_ms: 12_000,
  width: 1080,
  height: 1920,
  file_created_at: 1,
  file_modified_at: 1,
  added_to_library_at: 1,
  is_missing: 0,
  is_hidden: 0,
  is_private: 0,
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

function sheet(video: VideoRow, visible = true) {
  return (
    <MoreSheet
      visible={visible}
      video={video}
      folderName="f"
      onMarkUnseen={noop}
      onSpeed={noop}
      onToggleHidden={noop}
      onAddToFolder={noop}
      onMakeAppOnly={noop}
      onDelete={noop}
      onExportToGallery={noop}
      onRename={noop}
      onClose={noop}
    />
  );
}

describe('MoreSheet rename draft', () => {
  it('keeps the field open and the draft when the same video row is rewritten', async () => {
    const utils = await render(sheet(galleryVideo));
    await act(async () => {
      fireEvent.press(utils.getByLabelText(strings.renameVideo));
    });
    await act(async () => {
      fireEvent.changeText(utils.getByDisplayValue('v1.mp4'), 'my new na');
    });
    await utils.rerender(sheet({ ...galleryVideo, watched_ms: 5000 }));
    await utils.rerender(sheet({ ...galleryVideo, watched_ms: 10000 }));
    expect(utils.getByDisplayValue('my new na')).toBeTruthy();
  });

  it('reseeds and closes the field when a different video is shown', async () => {
    const utils = await render(sheet(galleryVideo));
    await act(async () => {
      fireEvent.press(utils.getByLabelText(strings.renameVideo));
    });
    await act(async () => {
      fireEvent.changeText(utils.getByDisplayValue('v1.mp4'), 'draft');
    });
    await utils.rerender(sheet({ ...galleryVideo, id: 'v2', filename: 'v2.mp4' }));
    expect(utils.queryByDisplayValue('draft')).toBeNull();
  });

  it('close then reopen reseeds from the row and leaves rename mode (C2)', async () => {
    const utils = await render(sheet(galleryVideo));
    await act(async () => {
      fireEvent.press(utils.getByLabelText(strings.renameVideo));
    });
    await act(async () => {
      fireEvent.changeText(utils.getByDisplayValue('v1.mp4'), 'abandoned');
    });
    await utils.rerender(sheet(galleryVideo, false));
    await utils.rerender(sheet(galleryVideo, true));
    expect(utils.queryByDisplayValue('abandoned')).toBeNull();
    // back in the menu: pressing rename again shows the file's own name
    await act(async () => {
      fireEvent.press(utils.getByLabelText(strings.renameVideo));
    });
    expect(utils.getByDisplayValue('v1.mp4')).toBeTruthy();
  });
});
