import { render } from '@testing-library/react-native';
import { FolderCard } from '../features/folders/FolderCard';

jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));

it('shows one count only: the total, no unseen badge number', async () => {
  const screen = await render(
    <FolderCard title="أفلام" counts={{ total: 4, unseen: 3 } as never} onPress={() => {}} />,
  );
  expect(screen.queryByText('3')).toBeNull();
  expect(screen.getByText(/4/)).toBeTruthy();
});
