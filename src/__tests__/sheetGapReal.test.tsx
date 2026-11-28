import { act, render } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import { Sheet, KEYBOARD_PADDING } from '../ui/Sheet';

/**
 * 8.0.2 review L4: the REAL useSheetGap inside the REAL Sheet. The host
 * View's measureInWindow is replaced; the sticky offset is read from the
 * KeyboardStickyView mock.
 */
const mockSticky: { offset?: { closed?: number; opened?: number } }[] = [];
jest.mock('react-native-keyboard-controller', () => {
  const { View: RNView } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (props: { children: React.ReactNode; offset?: object }) => {
      mockSticky.push(props as never);
      return <RNView testID="keyboard-sticky">{props.children}</RNView>;
    },
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  };
});

let mockBottom = 1155;
const protoView = (View as unknown as { prototype: Record<string, unknown> }).prototype;
const origMeasure = protoView.measureInWindow;
afterAll(() => {
  protoView.measureInWindow = origMeasure;
});
beforeEach(() => {
  mockSticky.length = 0;
  mockBottom = 1155;
  jest.useFakeTimers();
  jest.spyOn(require('react-native').Dimensions, 'get').mockReturnValue({ width: 576, height: 1280, scale: 1, fontScale: 1 });
  jest.spyOn(require('react-native').useWindowDimensions ? require('react-native') : {}, 'useWindowDimensions' as never).mockReturnValue({ width: 576, height: 1280, scale: 1, fontScale: 1 } as never);
  const proto = (View as unknown as { prototype: Record<string, unknown> }).prototype;
  proto.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 0, 400, mockBottom);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const last = () => mockSticky[mockSticky.length - 1]?.offset;

describe('Sheet + real useSheetGap (tested by tests)', () => {
  it('inline: offset = base + measured gap, filler present', async () => {
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(last()?.opened).toBe(24 - KEYBOARD_PADDING + 125);
    expect(last()?.closed).toBe(0);
    expect(screen.getByTestId('sheet-bottom-fill')).toBeTruthy();
  });

  it('inline reaching the screen bottom: base offset, no filler', async () => {
    mockBottom = 1280;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(last()?.opened).toBe(24 - KEYBOARD_PADDING);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });

  it('Modal sheets are measured again (8.0.4 behaviour) unless measureGap is false', async () => {
    mockBottom = 1155;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(last()?.opened).toBe(24 - KEYBOARD_PADDING + 125);
    expect(screen.getByTestId('sheet-bottom-fill')).toBeTruthy();
  });

  it('measureGap={false}: a Modal sheet is not measured and has no filler', async () => {
    mockBottom = 1155;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift measureGap={false}>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(last()?.opened).toBe(24 - KEYBOARD_PADDING);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });

  it('Modal panel that reaches the screen bottom: base offset, no filler', async () => {
    mockBottom = 1280;
    const screen = await render(
      <Sheet visible onClose={() => {}} keyboardLift>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(last()?.opened).toBe(24 - KEYBOARD_PADDING);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });

  it('a sheet without keyboardLift is not measured and has no filler', async () => {
    const screen = await render(
      <Sheet visible onClose={() => {}}>
        <Text>n</Text>
      </Sheet>,
    );
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockSticky).toHaveLength(0);
    expect(screen.queryByTestId('sheet-bottom-fill')).toBeNull();
  });
});
