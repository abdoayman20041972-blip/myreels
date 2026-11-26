import { act, render } from '@testing-library/react-native';
import { ProgressBar } from '../features/feed/ProgressBar';
import type { VideoPlayer } from 'expo-video';

jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return { ...actual, GestureDetector: ({ children }: { children: React.ReactNode }) => children };
});
jest.mock('../data/db', () => ({ openDatabase: jest.fn(async () => ({})) }));

type L = (e: { currentTime: number }) => void;
function fake(duration: number) {
  const ls: L[] = [];
  return {
    duration,
    currentTime: 0,
    addListener: (_e: string, cb: L) => {
      ls.push(cb);
      return { remove: () => ls.splice(ls.indexOf(cb), 1) };
    },
    emit: (t: number) => ls.forEach((cb) => cb({ currentTime: t })),
  };
}

it('a replaced player starts the bar at 0, not at the old fill', async () => {
  const a = fake(100);
  const b = fake(100);
  const screen = await render(<ProgressBar player={a as unknown as VideoPlayer} fallbackDurationMs={100000} />);
  await act(async () => a.emit(50));
  expect(screen.getByTestId('progress-fill').props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ width: '50%' })]),
  );
  await screen.rerender(<ProgressBar player={b as unknown as VideoPlayer} fallbackDurationMs={100000} />);
  expect(screen.getByTestId('progress-fill').props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ width: '0%' })]),
  );
});
