import { View } from 'react-native';
import { render } from '@testing-library/react-native';
import type { VideoPlayer } from 'expo-video';
import { ZoomableVideo } from '../features/feed/ZoomableVideo';
import { createFeedStore, FeedStoreContext } from '../state/feedStore';

let mockCaptured: unknown = null;
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual('react-native-gesture-handler');
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: React.ReactNode }) => {
      mockCaptured = gesture;
      return <>{children}</>;
    },
  };
});
jest.mock('expo-video', () => ({
  VideoView: () => {
    const RN = jest.requireActual('react-native');
    return <RN.View testID="video-view" />;
  },
}));

type G = { config: { enabled?: boolean }; gestures?: G[] };

function allEnabled(): (boolean | undefined)[] {
  const root = mockCaptured as G;
  const [taps, pinch, pan] = root.gestures as G[];
  const [doubleTap, singleTap] = taps.gestures as G[];
  return [doubleTap, singleTap, pinch, pan].map((g) => g.config.enabled);
}

describe('ZoomableVideo touch lock (8.0.1, tested by tests)', () => {
  const player = { muted: false } as unknown as VideoPlayer;
  const store = createFeedStore();
  const el = (locked: boolean) => (
    <FeedStoreContext.Provider value={store}>
    <ZoomableVideo
      player={player}
      contentFit="cover"
      onSingleTap={() => {}}
      onDoubleTap={() => {}}
      videoKey="v1"
      locked={locked}
    />
    </FeedStoreContext.Provider>
  );

  it('taps, double tap, pinch and pan are all off while locked', async () => {
    const utils = await render(el(true));
    expect(allEnabled().every((e) => e === false)).toBe(true);
    await utils.rerender(el(false));
    const open = allEnabled();
    // taps and pinch are live; pan only exists while zoomed
    expect(open.slice(0, 3).every((e) => e !== false)).toBe(true);
    expect(View).toBeTruthy();
  });
});
