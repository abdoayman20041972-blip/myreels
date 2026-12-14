/**
 * 8.2.0 — the ⋮ rename entry point on a folder CARD.
 *
 * He asked for the rename where he sees the folder, and then could not find
 * it on the device (system) folder cards. This pins the wiring: a card with
 * `onMenuPress` renders a pressable ⋮ with its own accessibility label, and
 * the two presses never collide (the ⋮ must not open the folder).
 */
import { render, fireEvent, screen } from '@testing-library/react-native';
import { FolderCard } from '@/features/folders/FolderCard';
import { strings } from '@/ui/strings.ar';

jest.mock('@/ui/errorLog', () => ({ appendErrorLog: jest.fn() }));
// The real Icon pulls the Ionicons font through expo-asset (no registry in
// jest); the ⋮'s pressability is what this test is about.
jest.mock('@/ui/Icon', () => ({ Icon: () => null }));
jest.mock('@/services/thumbnails', () => ({ getThumbnail: jest.fn(async () => null) }));

const counts = { total: 9, unseen: 2 };

describe('FolderCard ⋮', () => {
  it('renders the rename entry point for a device folder card', async () => {
    const onMenuPress = jest.fn();
    const onPress = jest.fn();
    await render(
      <FolderCard
        title="إنستجرام"
        counts={counts}
        variant="folder"
        onMenuPress={onMenuPress}
        onPress={onPress}
      />,
    );
    const menu = screen.getByLabelText(`${strings.renameFolder}: إنستجرام`);
    fireEvent.press(menu);
    expect(onMenuPress).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled(); // the ⋮ never opens the folder
  });

  it('renders no ⋮ when the card has no rename action', async () => {
    await render(<FolderCard title="المعجب بها" counts={counts} variant="liked" onPress={jest.fn()} />);
    expect(screen.queryByLabelText(`${strings.renameFolder}: المعجب بها`)).toBeNull();
  });
});
