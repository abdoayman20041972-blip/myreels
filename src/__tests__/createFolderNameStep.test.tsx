/**
 * 8.2.0 — CreateFolderSheet's NAME step carried the same latent keyboard bug
 * the rename sheet was fixed for in 123: its keyboard-lifted Sheet was a
 * Modal, and a Modal's keyboard belongs to the main window, so the lift never
 * saw it. Whatever sat at the bottom of the panel (the field, then the button)
 * went under the keyboard.
 *
 * Pinned here on the REAL Sheet: the name step renders INLINE (no dialog
 * window), the name field comes first with «إنشاء المجلد» directly under it,
 * the body is the sheet's own scroll area so a sheet that cannot fit scrolls
 * instead of clipping, and the panel paints no bottom filler. The picker step
 * is untouched: it stays a Modal sheet with its fixed height.
 */
import { render, screen } from '@testing-library/react-native';
import { CreateFolderSheet } from '@/features/folders/CreateFolderSheet';
import { strings } from '@/ui/strings.ar';
import { useLibraryStore } from '@/state/libraryStore';
import { useUserFoldersStore } from '@/state/userFoldersStore';

jest.mock('@/data/db', () => ({ openDatabase: jest.fn(async () => ({ __fakeDb: true })) }));
jest.mock('@/services/permissions', () => ({ hasVideoPermission: jest.fn(async () => true) }));
jest.mock('@/ui/Icon', () => ({ Icon: () => null }));
jest.mock('@/features/folders/VideoGrid', () => ({ VideoGrid: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('CreateFolderSheet name step (8.2.0)', () => {
  beforeEach(() => {
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
    } as never);
    useUserFoldersStore.setState({ hydrated: true, userFolders: [] } as never);
  });

  it('renders inline, field first, button directly under it, inside the scroll body', async () => {
    await render(<CreateFolderSheet visible preselectedIds={['v1']} startAtNameStep onClose={() => {}} />);

    const field = screen.getByPlaceholderText(strings.createFolderNamePlaceholder);
    const submit = screen.getByLabelText(strings.createFolderDone);
    expect(field).toBeTruthy();
    expect(submit).toBeTruthy();

    expect(screen.getByTestId('sheet-panel')).toBeTruthy();

    // The filler that pushed the rename sheet's last row off-screen.
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();

    const tree = JSON.stringify(screen.toJSON());
    // Inline: the sheet lives in the app window, not in a Modal dialog window
    // (a Modal's keyboard is what the lift never saw).
    expect(tree).not.toContain('"type":"Modal"');
    // Safety net: the sheet scrolls instead of clipping.
    expect(tree).toContain('RCTScrollView');
    // His order: the field, then the button.
    expect(tree.indexOf(strings.createFolderNamePlaceholder)).toBeLessThan(
      tree.lastIndexOf(strings.createFolderDone),
    );
  });

  it('leaves the picker step a Modal sheet (name step only)', async () => {
    await render(<CreateFolderSheet visible preselectedIds={['v1']} onClose={() => {}} />);
    // Unchanged: the picker is still a Modal sheet (fixed 80% panel).
    expect(JSON.stringify(screen.toJSON())).toContain('"type":"Modal"');
  });
});
