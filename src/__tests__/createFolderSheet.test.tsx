import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Text as MockText } from 'react-native';
import { CreateFolderSheet } from '../features/folders/CreateFolderSheet';
import { useUserFoldersStore } from '../state/userFoldersStore';
import { useLibraryStore } from '../state/libraryStore';
import { pluralizeCount } from '../domain/arabicPlural';
import { strings } from '../ui/strings.ar';

/**
 * G-01 (phase-5 audit) — CreateFolderSheet is mounted ONCE (visible=false)
 * and opened later carrying the caller's preselected ids. The old code
 * captured `new Set(preselectedIds)` in useState at mount time (an EMPTY
 * set) and only ever CLEARED it while hidden, so the name step showed
 * «0 فيديو» and the created folder came out EMPTY. The open-sync effect
 * must adopt the ids on every visible flip — and must not wipe in-progress
 * picks when an unrelated parent re-render passes the SAME reference.
 */

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

jest.mock('../ui/Icon', () => ({ Icon: () => null }));

jest.mock('../ui/Sheet', () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SheetHandle: () => null,
}));

jest.mock('../ui/useAccent', () => ({
  useAccent: () => '#FF3B5C',
}));

jest.mock('../ui/haptics', () => ({
  hapticSuccess: jest.fn(),
}));

jest.mock('../features/folders/VideoGrid', () => ({
  VideoGrid: ({ onVideoPress }: { onVideoPress: (id: string) => void }) => (
    <MockText onPress={() => onVideoPress('v3')}>grid-toggle</MockText>
  ),
}));

jest.mock('../features/folders/FolderMetaSheet', () => ({
  FolderMetaForm: ({ onSubmit }: { onSubmit: (name: string, icon: string) => void }) => (
    <MockText onPress={() => onSubmit('مجلدي', 'heart')}>meta-submit</MockText>
  ),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const createUserFolder = jest.fn(async () => 'uf_test');

describe('CreateFolderSheet — preselected ids (G-01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
    useUserFoldersStore.setState({
      hydrated: true,
      userFolders: [],
      createUserFolder,
    });
  });

  it('adopts preselectedIds when opened after mount and seeds createUserFolder with them', async () => {
    const onClose = jest.fn();
    const screen = await render(
      <CreateFolderSheet visible={false} preselectedIds={[]} startAtNameStep onClose={onClose} />,
    );
    // Mounted hidden: nothing renders.
    expect(screen.queryByText(strings.createFolderTitle)).toBeNull();

    await screen.rerender(
      <CreateFolderSheet visible preselectedIds={['v1', 'v2']} startAtNameStep onClose={onClose} />,
    );

    // The open-sync effect hops through setTimeout(0): the name-step counter
    // adopts the two preselected videos (it used to stay «0 فيديو» forever,
    // and the folder was created empty).
    await waitFor(() => {
      expect(screen.getByText(pluralizeCount(2, strings.videosCountForms))).toBeTruthy();
    });

    fireEvent.press(screen.getByText('meta-submit'));
    await waitFor(() => {
      expect(createUserFolder).toHaveBeenCalledWith('مجلدي', 'heart', ['v1', 'v2']);
    });
  });

  it('re-opening with different ids adopts the new set (no stale selection)', async () => {
    const screen = await render(
      <CreateFolderSheet visible preselectedIds={['a']} startAtNameStep onClose={() => {}} />,
    );
    await waitFor(() => {
      expect(screen.getByText(pluralizeCount(1, strings.videosCountForms))).toBeTruthy();
    });

    await screen.rerender(
      <CreateFolderSheet
        visible={false}
        preselectedIds={['a']}
        startAtNameStep
        onClose={() => {}}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByText(strings.createFolderTitle)).toBeNull();
    });

    await screen.rerender(
      <CreateFolderSheet
        visible
        preselectedIds={['b', 'c', 'd']}
        startAtNameStep
        onClose={() => {}}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(pluralizeCount(3, strings.videosCountForms))).toBeTruthy();
    });

    fireEvent.press(screen.getByText('meta-submit'));
    await waitFor(() => {
      expect(createUserFolder).toHaveBeenCalledWith('مجلدي', 'heart', ['b', 'c', 'd']);
    });
  });

  it('keeps in-sheet picks when the parent re-renders with the same reference (pick mode)', async () => {
    const ids = ['v1', 'v2'];
    // Mount hidden, then open carrying the seeds: the counter can only read
    // «فيديوهان» AFTER the open-sync timeout has fired, so the press below
    // can never race the sync (mounting directly with visible=true would
    // show the same count from the useState initializer BEFORE the sync).
    const screen = await render(
      <CreateFolderSheet visible={false} preselectedIds={[]} onClose={() => {}} />,
    );
    await screen.rerender(<CreateFolderSheet visible preselectedIds={ids} onClose={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText(pluralizeCount(2, strings.videosCountForms))).toBeTruthy();
    });

    // The user checks a third video through the grid...
    await fireEvent.press(screen.getByText('grid-toggle'));
    await waitFor(() => {
      expect(screen.getByText(pluralizeCount(3, strings.videosCountForms))).toBeTruthy();
    });

    // ...and an unrelated parent re-render (SAME reference) must not reset
    // the picks back to the seed set.
    await screen.rerender(<CreateFolderSheet visible preselectedIds={ids} onClose={() => {}} />);
    expect(screen.getByText(pluralizeCount(3, strings.videosCountForms))).toBeTruthy();
  });
});
