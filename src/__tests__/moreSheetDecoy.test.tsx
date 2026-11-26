import { render } from '@testing-library/react-native';
import { MoreSheet } from '../features/feed/MoreSheet';
import { useDecoyStore } from '../state/decoyStore';
import { strings } from '../ui/strings.ar';
import type { VideoRow } from '../data/types';

/**
 * Decoy session — the feed's three-dots menu (MoreSheet) must not show the
 * entries that reveal the app's private-storage features:
 *   - «نقل إلى المجلد الخفي» (move to the hidden folder)
 *   - «خاص بالتطبيق» (make app-only)
 * Real sessions keep both rows.
 */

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

function renderSheet() {
  return render(
    <MoreSheet
      visible
      video={galleryVideo}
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

describe('MoreSheet in a decoy session', () => {
  afterEach(() => {
    useDecoyStore.getState().setActive(false);
  });

  it('real session: shows the hidden-folder and app-only rows', async () => {
    useDecoyStore.getState().setActive(false);
    const screen = await renderSheet();
    expect(screen.queryByText(strings.moveToHidden)).not.toBeNull();
    expect(screen.queryByText(strings.makeAppOnly)).not.toBeNull();
  });

  it('decoy session: hides both rows, keeps the neutral actions', async () => {
    useDecoyStore.getState().setActive(true);
    const screen = await renderSheet();
    expect(screen.queryByText(strings.moveToHidden)).toBeNull();
    expect(screen.queryByText(strings.unhide)).toBeNull();
    expect(screen.queryByText(strings.makeAppOnly)).toBeNull();
    // The rest of the menu is unchanged.
    expect(screen.queryByText(strings.markUnseen)).not.toBeNull();
    expect(screen.queryByText(strings.renameVideo)).not.toBeNull();
    expect(screen.queryByText(strings.addToFolder)).not.toBeNull();
    expect(screen.queryByText(strings.deleteFromDevice)).not.toBeNull();
    expect(screen.queryByText(strings.speed)).not.toBeNull();
  });
});
