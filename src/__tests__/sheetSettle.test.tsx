import { Dimensions, Keyboard, Text } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { Sheet } from '../ui/Sheet';
import { settleCorrectionFor, SETTLE_MAX } from '../domain/keyboardLift';
import { SETTLE_CHECK_MS, useSheetSettle } from '../ui/useSheetSettle';

jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native');
  return { GestureHandlerRootView: (props: object) => <View {...props} /> };
});
const mockSticky: { offset?: { opened?: number } }[] = [];
jest.mock('react-native-keyboard-controller', () => {
  const { View } = jest.requireActual('react-native');
  return {
    KeyboardStickyView: (props: { children: React.ReactNode; offset?: object }) => {
      mockSticky.push(props as never);
      return <View>{props.children}</View>;
    },
  };
});

describe('settleCorrectionFor (tested by tests)', () => {
  it('raises the lift by the gap above the keyboard', () => {
    expect(settleCorrectionFor(0, 1140, 1200)).toBe(60);
  });
  it('trims a previous correction when the panel overlaps, but never goes below 0', () => {
    expect(settleCorrectionFor(60, 1210, 1200)).toBe(50);
    expect(settleCorrectionFor(0, 1300, 1200)).toBe(0);
  });
  it('is stable inside 1 dp and clamped', () => {
    expect(settleCorrectionFor(7, 1199.5, 1200)).toBe(7);
    expect(settleCorrectionFor(0, 0, 5000)).toBe(SETTLE_MAX);
    expect(settleCorrectionFor(0, 5000, 0)).toBe(0);
    expect(settleCorrectionFor(3, Number.NaN, 10)).toBe(3);
  });
});

describe('useSheetSettle (tested by tests; the real gap needs his device)', () => {
  const setup = (panelBottom: () => number) => {
    const handlers: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      evt: string,
      cb: (e: unknown) => void,
    ) => {
      handlers[evt] = cb;
      return { remove: () => undefined };
    }) as never);
    const ref = {
      current: {
        measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
          cb(0, 0, 360, panelBottom()),
      },
    };
    return { handlers, ref };
  };

  it('closes a measured gap once the keyboard has settled, and resets on hide', async () => {
    jest.useFakeTimers();
    const screenH = Dimensions.get('screen').height;
    const kbTop = screenH - 300;
    let bottom = kbTop - 60; // 60 dp of video showing above the keyboard
    const { handlers, ref } = setup(() => bottom);
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    expect(result.current).toBe(0);
    await act(async () => {
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow)({ endCoordinates: { screenY: kbTop, height: 300 } });
    });
    await act(async () => {
      jest.advanceTimersByTime(SETTLE_CHECK_MS[0] + 5);
    });
    expect(result.current).toBe(60);
    bottom = kbTop; // the correction moved the panel flush: stable
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current).toBe(60);
    await act(async () => {
      (handlers.keyboardDidHide ?? handlers.keyboardWillHide)({});
    });
    expect(result.current).toBe(0);
    jest.useRealTimers();
  });

  it('does nothing when already flush, or when disabled', async () => {
    jest.useFakeTimers();
    const screenH = Dimensions.get('screen').height;
    const { handlers, ref } = setup(() => screenH - 300);
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    await act(async () => {
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow)({ endCoordinates: { screenY: screenH - 300, height: 300 } });
      jest.advanceTimersByTime(2000);
    });
    expect(result.current).toBe(0);
    const off = await renderHook(() => useSheetSettle(ref as never, false));
    expect(off.result.current).toBe(0);
    jest.useRealTimers();
  });
});

describe('useSheetSettle robustness (M2, L1, L2)', () => {
  const mk = (panelBottom: () => number) => {
    const handlers: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      evt: string,
      cb: (e: unknown) => void,
    ) => {
      handlers[evt] = cb;
      return { remove: () => undefined };
    }) as never);
    const ref = {
      current: {
        // measured in WINDOW coordinates with a 24 dp offset (status bar)
        measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
          cb(0, 24, 360, panelBottom() - 24),
      },
    };
    return { handlers, ref };
  };
  const show = (h: Record<string, (e: unknown) => void>, y: number, height: number) =>
    (h.keyboardDidShow ?? h.keyboardWillShow)({ endCoordinates: { screenY: y, height } });

  it('an offset coordinate system adds y + height correctly', async () => {
    jest.useFakeTimers();
    const kbTop = Dimensions.get('screen').height - 300;
    const { handlers, ref } = mk(() => kbTop - 40);
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    await act(async () => {
      show(handlers, kbTop, 300);
      jest.advanceTimersByTime(SETTLE_CHECK_MS[0] + 5);
    });
    expect(result.current).toBe(40);
    jest.useRealTimers();
  });

  it('a panel that overlaps the keyboard never gets lowered (correction stays 0)', async () => {
    jest.useFakeTimers();
    const kbTop = Dimensions.get('screen').height - 300;
    const { handlers, ref } = mk(() => kbTop + 80);
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    await act(async () => {
      show(handlers, kbTop, 300);
      jest.advanceTimersByTime(2000);
    });
    expect(result.current).toBe(0);
    jest.useRealTimers();
  });

  it('a huge bogus gap is clamped, not applied', async () => {
    jest.useFakeTimers();
    const kbTop = Dimensions.get('screen').height - 300;
    const { handlers, ref } = mk(() => kbTop - 900);
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    await act(async () => {
      show(handlers, kbTop, 300);
      jest.advanceTimersByTime(400);
    });
    expect(result.current).toBe(SETTLE_MAX);
    jest.useRealTimers();
  });

  it('L1: a closed (disabled) sheet drops the correction, a reopened one starts at 0', async () => {
    jest.useFakeTimers();
    const kbTop = Dimensions.get('screen').height - 300;
    const { handlers, ref } = mk(() => kbTop - 50);
    const { result, rerender } = await renderHook(
      (p: { on: boolean }) => useSheetSettle(ref as never, p.on),
      { initialProps: { on: true } },
    );
    await act(async () => {
      show(handlers, kbTop, 300);
      jest.advanceTimersByTime(400);
    });
    expect(result.current).toBe(50);
    await rerender({ on: false });
    expect(result.current).toBe(0);
    await rerender({ on: true });
    expect(result.current).toBe(0);
    jest.useRealTimers();
  });

  it('L2: a keyboard that is already open when the sheet appears is corrected too', async () => {
    jest.useFakeTimers();
    const kbTop = Dimensions.get('screen').height - 300;
    const { ref } = mk(() => kbTop - 30);
    (Keyboard as unknown as { metrics: () => unknown }).metrics = () => ({
      screenX: 0,
      screenY: kbTop,
      width: 360,
      height: 300,
    });
    const { result } = await renderHook(() => useSheetSettle(ref as never, true));
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current).toBe(30);
    delete (Keyboard as unknown as { metrics?: unknown }).metrics;
    jest.useRealTimers();
  });
});

describe('Sheet wiring', () => {
  it('the opened offset starts at the rest padding (no correction while closed)', async () => {
    mockSticky.length = 0;
    await render(
      <Sheet visible onClose={() => {}} keyboardLift inline>
        <Text>notes</Text>
      </Sheet>,
    );
    expect(mockSticky[0]?.offset?.opened).toBe(24);
  });
});
