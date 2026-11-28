import { Dimensions, Keyboard } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { SHEET_GAP_CHECK_MS, SHEET_GAP_HIDE_CHECK_MS, useFloatingKeyboard, useSheetGap } from '../ui/useSheetGap';

/**
 * 8.0.2: the sheet container (inline notes sheet) ends above the screen
 * bottom (tab-bar slot); the keyboard lift is measured from the SCREEN bottom.
 * Sheet adds the measured gap to the sticky offset and paints the band.
 */

const mockKcHandlers: Record<string, (e: { height?: number }) => void> = {};
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardEvents: {
    addListener: (evt: string, fn: (e: { height?: number }) => void) => {
      mockKcHandlers[evt] = fn;
      return { remove: () => { delete mockKcHandlers[evt]; } };
    },
  },
}));

type Measure = (cb: (x: number, y: number, w: number, h: number) => void) => void;
let measureImpl: Measure;
let handlers: Record<string, () => void>;
let metrics: { height: number; screenY: number } | undefined;

beforeEach(() => {
  handlers = {};
  metrics = undefined;
  measureImpl = (cb) => cb(0, 0, 400, 1155);
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockImplementation((() => ({ width: 576, height: 1280, scale: 1, fontScale: 1 })) as never);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((evt: string, fn: () => void) => {
    handlers[evt] = fn;
    return { remove: () => { delete handlers[evt]; } };
  }) as never);
  jest.spyOn(Keyboard, 'metrics').mockImplementation((() => metrics) as never);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const mockRef = { current: { measureInWindow: (cb: never) => measureImpl(cb) } };
const fakeRef = () => mockRef;
const flush = async (): Promise<void> => {
  await act(async () => {
    jest.advanceTimersByTime(SHEET_GAP_CHECK_MS[SHEET_GAP_CHECK_MS.length - 1] + 5);
  });
};

describe('useSheetGap (tested by tests; the real band needs his device)', () => {
  it('measures the band below the container (125)', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
  });

  it('is 0 when the container reaches the screen bottom', async () => {
    measureImpl = (cb) => cb(0, 0, 400, 1280);
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(0);
  });

  it('measures with offset coordinates (container y > 0)', async () => {
    measureImpl = (cb) => cb(0, 60, 400, 1000);
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(220);
  });

  it('keyboard already open at open, no translate source: no reading (cannot undo the lift), then hide gives the value', async () => {
    metrics = { height: 300, screenY: 980 };
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    measureImpl = (cb) => cb(0, 0, 400, 1000);
    await flush();
    expect(result.current).toBe(0);
    const hide = handlers.keyboardDidHide ?? handlers.keyboardWillHide;
    await act(async () => hide());
    await flush();
    expect(result.current).toBe(280);
  });

  it('M2 (8.0.4): keyboard already up (autofocus): the live sticky translate is subtracted, resting distance recovered', async () => {
    metrics = { height: 300, screenY: 980 };
    // panel measured lifted: bottom 1000 with translate -155 -> rest bottom 1155 -> gap 125
    measureImpl = (cb) => cb(0, 0, 400, 1000);
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true, () => -155));
    await flush();
    expect(result.current).toBe(125);
  });

  it('M2 (8.0.4): once a value is held, lifted readings are ignored while the keyboard is up', async () => {
    let translate = 0;
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true, () => translate));
    await flush();
    expect(result.current).toBe(125);
    const show = (handlers.keyboardDidShow ?? handlers.keyboardWillShow) as unknown as (e: object) => void;
    await act(async () => show({ endCoordinates: { height: 300 } }));
    translate = -263;
    measureImpl = (cb) => cb(0, 0, 400, 892); // lifted panel, a stable but polluted reading
    await flush();
    expect(result.current).toBe(125);
  });

  it('M1 (8.0.4): a Modal sliding in never latches a mid-slide value; the settled one wins', async () => {
    let bottom = 1500; // off-screen: rejected
    measureImpl = (cb) => cb(0, 0, 400, bottom);
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true, () => 0));
    for (const b of [1500, 1350, 1250, 1200, 1170]) {
      bottom = b; // moving: every reading differs
      await act(async () => {
        jest.advanceTimersByTime(130);
      });
    }
    expect(result.current).toBe(0);
    bottom = 1155; // arrived
    await flush();
    expect(result.current).toBe(125);
  });

  it('M1 (8.0.4): keyboard starts DURING the slide (autofocus): settled lifted reading corrected by the translate', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true, () => -263));
    await act(async () => mockKcHandlers.keyboardWillShow({ height: 300 }));
    measureImpl = (cb) => cb(0, 0, 400, 892); // 1155 - 263
    await flush();
    expect(result.current).toBe(125);
  });

  it('M1: holds the closed-state value while the keyboard is up, re-measures on hide', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
    const show = (handlers.keyboardDidShow ?? handlers.keyboardWillShow) as unknown as (e: object) => void;
    const hide = (handlers.keyboardDidHide ?? handlers.keyboardWillHide) as unknown as () => void;
    await act(async () => show({ endCoordinates: { height: 300 } }));
    // the window shrank with the keyboard: a rejected (huge gap) and a different reading
    measureImpl = (cb) => cb(0, 0, 400, 500);
    await flush();
    expect(result.current).toBe(125);
    measureImpl = (cb) => cb(0, 0, 400, 1100);
    await flush();
    expect(result.current).toBe(125);
    await act(async () => hide());
    await flush();
    expect(result.current).toBe(180);
  });

  it('8.0.4: after a keyboard hide only settled readings count (the panel is still sliding back)', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
    const show = (handlers.keyboardDidShow ?? handlers.keyboardWillShow) as unknown as (e: object) => void;
    const hide = (handlers.keyboardDidHide ?? handlers.keyboardWillHide) as unknown as () => void;
    await act(async () => show({ endCoordinates: { height: 300 } }));
    await act(async () => hide());
    measureImpl = (cb) => cb(0, 0, 400, 1000); // mid-slide: panel still high (gap 280)
    await act(async () => {
      jest.advanceTimersByTime(SHEET_GAP_HIDE_CHECK_MS[0] - 10);
    });
    expect(result.current).toBe(125); // nothing measured yet
    measureImpl = (cb) => cb(0, 0, 400, 1155); // settled
    await act(async () => {
      jest.advanceTimersByTime(20);
    });
    expect(result.current).toBe(125);
  });

  it('M1: a rejected reading never replaces a good value (no wipe to 0)', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
    measureImpl = (cb) => cb(0, 0, 400, 100); // gap 1180 > 25%
    const hide = handlers.keyboardDidHide ?? handlers.keyboardWillHide;
    await act(async () => hide());
    await flush();
    expect(result.current).toBe(125);
  });

  it('M2: split-screen uses the window height as the reference', async () => {
    jest.spyOn(Dimensions, 'get').mockImplementation((() => ({ width: 576, height: 1280, scale: 1, fontScale: 1 })) as never);
    const rn = require('react-native');
    jest.spyOn(rn, 'useWindowDimensions').mockReturnValue({ width: 576, height: 640, scale: 1, fontScale: 1 });
    measureImpl = (cb) => cb(0, 0, 400, 560); // window 640 -> gap 80; screen would give 720 (rejected)
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(80);
  });

  it('L1: re-measures when the window size changes (rotation)', async () => {
    const rn = require('react-native');
    const spy = jest.spyOn(rn, 'useWindowDimensions').mockReturnValue({ width: 576, height: 1280, scale: 1, fontScale: 1 });
    const { result, rerender } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
    measureImpl = (cb) => cb(0, 0, 400, 1200);
    spy.mockReturnValue({ width: 576, height: 1281, scale: 1, fontScale: 1 });
    await rerender({});
    await flush();
    expect(result.current).toBe(80);
  });

  it('N1: keyboardWillShow (keyboard-controller) before the first reading blocks latching a mid-animation value', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await act(async () => mockKcHandlers.keyboardWillShow({ height: 300 }));
    measureImpl = (cb) => cb(0, 0, 400, 1000);
    await flush();
    expect(result.current).toBe(0);
    const hide = handlers.keyboardDidHide ?? handlers.keyboardWillHide;
    measureImpl = (cb) => cb(0, 0, 400, 1155);
    await act(async () => hide());
    await flush();
    expect(result.current).toBe(125);
  });

  it('is 0 and stays 0 when disabled; resets to 0 when closed', async () => {
    const off = await renderHook(() => useSheetGap(fakeRef() as never, false));
    await flush();
    expect(off.result.current).toBe(0);
    const { result, rerender } = await renderHook((p: { on: boolean }) => useSheetGap(fakeRef() as never, p.on), {
      initialProps: { on: true },
    });
    await flush();
    expect(result.current).toBe(125);
    await rerender({ on: false });
    expect(result.current).toBe(0);
    await rerender({ on: true });
    expect(result.current).toBe(0);
  });
});


describe('useFloatingKeyboard (tested by tests)', () => {
  it('uses keyboard-controller height: true only for height 0; missing height keeps the lift', async () => {
    const { result, rerender } = await renderHook((p: { on: boolean }) => useFloatingKeyboard(p.on), {
      initialProps: { on: true },
    });
    expect(result.current).toBe(false);
    await act(async () => mockKcHandlers.keyboardDidShow({ height: 300 }));
    expect(result.current).toBe(false);
    await act(async () => mockKcHandlers.keyboardDidShow({}));
    expect(result.current).toBe(false);
    await act(async () => mockKcHandlers.keyboardDidShow({ height: 0 }));
    expect(result.current).toBe(true);
    await act(async () => mockKcHandlers.keyboardDidHide({}));
    expect(result.current).toBe(false);
    await act(async () => mockKcHandlers.keyboardDidShow({ height: 0 }));
    await rerender({ on: false });
    expect(result.current).toBe(false);
  });
});
