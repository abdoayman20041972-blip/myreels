/**
 * 8.2.0 — the rename sheet on his device (realme C25Y, large font scale).
 *
 * Twice reported: the last row of the sheet was cut off at the screen edge —
 * first the «تأكيد» button, then (after moving it) the name field. The cause is
 * the panel-gap filler this app already had to drop for the two password
 * sheets: the filler is added UNDER the panel, which pushes the last row past
 * the screen edge.
 *
 * Pinned here: the rename sheet does not paint that filler, the field comes
 * BEFORE the confirm button (his order), and the content is scrollable so a
 * sheet that cannot fit scrolls instead of clipping.
 */
import { render, screen } from '@testing-library/react-native';
import { FolderMetaSheet } from '@/features/folders/FolderMetaSheet';
import { strings } from '@/ui/strings.ar';

jest.mock('@/ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
jest.mock('@/ui/Icon', () => ({ Icon: () => null }));

describe('FolderMetaSheet layout', () => {
  it('puts the confirm button under the field and paints no bottom filler', async () => {
    await render(
      <FolderMetaSheet
        visible
        title={strings.renameFolder}
        initialName="إنستجرام"
        initialIcon="folder"
        submitLabel={strings.confirm}
        showIconPicker={false}
        onSubmit={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    // The field the keyboard belongs to.
    const field = screen.getByDisplayValue('إنستجرام');
    const confirm = screen.getByLabelText(strings.confirm);
    expect(field).toBeTruthy();
    expect(confirm).toBeTruthy();
    // The filler that pushed the last row off-screen must not exist.
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
    // Safety net: a sheet that still cannot fit scrolls instead of clipping.
    expect(JSON.stringify(screen.toJSON())).toContain('RCTScrollView');
    // Order: the field comes first in the tree, the button after it.
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('إنستجرام')).toBeLessThan(tree.lastIndexOf(strings.confirm));
  });
});
