import { render, screen, act } from '@testing-library/react-native';
import { CommentsSheet } from '../features/feed/CommentsSheet';
import { strings } from '../ui/strings.ar';

/**
 * The input sits at the TOP of the notes sheet, above the list, and the list
 * has a fixed height, so adding notes pushes the list down and never moves
 * the input. The list shows the newest note first, right under the input.
 */
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));
jest.mock('../data/commentsRepo', () => ({
  listForVideo: jest.fn(async () => [
    { id: 1, video_id: 'v', body: 'first note', position_ms: null, created_at: 1000 },
    { id: 2, video_id: 'v', body: 'second note', position_ms: null, created_at: 2000 },
  ]),
  add: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
}));
jest.mock('../ui/Icon', () => ({ Icon: () => null }));
jest.mock('../ui/IconChip', () => ({ IconChip: () => null }));
jest.mock('../ui/Sheet', () => {
  const RN = jest.requireActual('react-native');
  return {
    Sheet: ({ children }: { children: React.ReactNode }) => <RN.View>{children}</RN.View>,
    SheetHandle: () => null,
  };
});

describe('CommentsSheet layout', () => {
  it('input above the list, newest first, list height fixed', async () => {
    await render(
      <CommentsSheet visible videoId="v" onClose={jest.fn()} getPositionMs={() => null} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const json = JSON.stringify(screen.toJSON());
    const iInput = json.indexOf(strings.commentPlaceholder);
    const iNew = json.indexOf('second note');
    const iOld = json.indexOf('first note');
    expect(iInput).toBeGreaterThan(-1);
    expect(iInput).toBeLessThan(iNew);
    expect(iNew).toBeLessThan(iOld);
    const list = screen.root!.queryAll((n) => n.props?.keyboardShouldPersistTaps === 'handled')[0];
    const flat = Object.assign({}, ...[list.props.style].flat(5));
    expect(flat.height).toBe(240);
    expect(flat.maxHeight).toBeUndefined();
  });
});
