import { Keyboard, Platform, Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Sheet } from '../ui/Sheet';

/**
 * v7.0.6 — keyboard lift regression tests.
 *
 * Under Expo 58 / RN 0.88 edge-to-edge a Modal's Dialog window never resizes
 * for the soft keyboard, so a bottom sheet must translate itself up by
 * EXACTLY the keyboard extent (event height + nav-bar inset — RN's Android
 * event height is ime.bottom − systemBars.bottom). These tests pin that
 * contract: the sheet stays a BOTTOM sheet that rides on the keyboard, never
 * the v7.0.1 dock-to-the-top, and never a covered field.
 */

jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native');
  return {
    GestureHandlerRootView: (props: object) => <View testID="gesture-root" {...props} />,
  };
});

type Handler = (e: unknown) => void;
const handlers = new Map<string, Handler[]>();

beforeAll(() => {
  jest.spyOn(Keyboard, 'addListener').mockImplementation(
    ((event: string, handler: Handler) => {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
      return { remove: jest.fn() } as unknown as ReturnType<typeof Keyboard.addListener>;
    }) as unknown as typeof Keyboard.addListener,
  );
  // The hook is Android-first (keyboardDidShow + nav-bar compensation); the
  // jest-expo default platform is iOS, so force the Android branch.
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true, writable: true });
});

afterAll(() => {
  (Keyboard.addListener as unknown as jest.Mock).mockRestore();
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true, writable: true });
});

const fire = async (event: string, height: number) => {
  await act(async () => {
    for (const handler of handlers.get(event) ?? []) {
      handler({
        endCoordinates: { height, screenX: 0, screenY: 900 - height, width: 412 },
      });
    }
  });
};

/** The panel's translateY (undefined when the sheet is not lifted). */
const translateYOf = (screen: Awaited<ReturnType<typeof render>>): number | undefined => {
  const style = screen.getByTestId('sheet-panel').props.style as unknown[];
  const entry = style.find(
    (s): s is { transform: { translateY: number }[] } =>
      typeof s === 'object' && s !== null && 'transform' in s,
  );
  return entry?.transform[0]?.translateY;
};

describe('Sheet keyboard lift (v7.0.6)', () => {
  it('lifts the panel by the exact keyboard extent while the keyboard is up', async () => {
    const screen = await render(
      <Sheet visible onClose={() => undefined} keyboardLift>
        <Text>body</Text>
      </Sheet>,
    );
    // No keyboard yet: the sheet stays docked at the bottom, no transform.
    expect(translateYOf(screen)).toBeUndefined();

    await fire('keyboardDidShow', 281.6);
    expect(translateYOf(screen)).toBe(-282);

    // A later hide event brings the panel back down — the listeners stay
    // attached for the sheet's whole life, so the event is never missed.
    await fire('keyboardDidHide', 0);
    expect(translateYOf(screen)).toBeUndefined();

    // And a second show lifts again (stale state must not stick).
    await fire('keyboardDidShow', 281.6);
    expect(translateYOf(screen)).toBe(-282);
  });

  it('adds the nav-bar inset on top of the event height (flush with the keyboard top)', async () => {
    const screen = await render(
      <SafeAreaInsetsContext.Provider
        value={{ top: 0, bottom: 48, left: 0, right: 0 }}
      >
        <Sheet visible onClose={() => undefined} keyboardLift>
          <Text>body</Text>
        </Sheet>
      </SafeAreaInsetsContext.Provider>,
    );
    await fire('keyboardDidShow', 281.6);
    // 282 (rounded event height) + 48 (nav bar) = the full extent from the
    // screen bottom to the keyboard's top edge.
    expect(translateYOf(screen)).toBe(-330);
  });

  it('never moves sheets that do not opt in', async () => {
    const screen = await render(
      <Sheet visible onClose={() => undefined}>
        <Text>body</Text>
      </Sheet>,
    );
    await fire('keyboardDidShow', 281.6);
    expect(translateYOf(screen)).toBeUndefined();
  });
});

describe('Sheet inline (v7.0.8) — no Modal window for the comments keyboard', () => {
  it('renders without a Modal and still shows its children and panel', async () => {
    const r = await render(
      <Sheet visible inline keyboardLift onClose={() => undefined}>
        <Text>inside</Text>
      </Sheet>,
    );
    expect(r.getByText('inside')).toBeTruthy();
    expect(r.getByTestId('sheet-panel')).toBeTruthy();
  });
});

describe('Sheet bottom padding with the keyboard (v7.2.0)', () => {
  const paddingOf = (screen: Awaited<ReturnType<typeof render>>): number | undefined => {
    const style = screen.getByTestId('sheet-panel').props.style as unknown[];
    const entry = [...style].reverse().find(
      (s): s is { paddingBottom: number } =>
        typeof s === 'object' && s !== null && 'paddingBottom' in s,
    );
    return entry?.paddingBottom;
  };

  it('drops the system-inset padding while lifted so no blank band sits above the keyboard', async () => {
    const screen = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 40 }}>
        <Sheet visible onClose={() => undefined} keyboardLift>
          <Text>body</Text>
        </Sheet>
      </SafeAreaInsetsContext.Provider>,
    );
    const resting = paddingOf(screen);
    expect(resting).toBeGreaterThanOrEqual(24);
    await fire('keyboardDidShow', 300);
    expect(paddingOf(screen)).toBeLessThan(resting as number);
    expect(paddingOf(screen)).toBeLessThanOrEqual(12);
    await fire('keyboardDidHide', 0);
    expect(paddingOf(screen)).toBe(resting);
  });
});
