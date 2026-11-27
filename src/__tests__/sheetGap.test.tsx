import { Dimensions, Keyboard } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { SHEET_GAP_CHECK_MS, useFloatingKeyboard, useSheetGap } from '../ui/useSheetGap';

/**
 * 8.0.2: the sheet container (inline notes sheet) ends above the screen
 * bottom (tab-bar slot); the keyboard lift is measured from the SCREEN bottom.
 * Sheet adds the measured gap to the sticky offset and paints the band.
 */

type Measure = (cb: (x: number, y: number, w: number, h: number) => void) => void;
let measureImpl: Measure;
let handlers: Record<string, () => void>;
let metrics: { height: number; screenY: number } | undefined;

beforeEach(() => {
  handlers = {};
  metrics = undefined;
  measureImpl = (cb) => cb(0, 0, 400, 1155);
  jest.useFakeTimers();
  jest.spyOn(Dimensions, 'get').mockImplementation(((k: string) =>
    k === 'screen' ? { width: 576, height: 1280, scale: 1, fontScale: 1 } : { width: 576, height: 1280, scale: 1, fontScale: 1 }) as never);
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

  it('works when the keyboard is already open (no show event)', async () => {
    metrics = { height: 300, screenY: 980 };
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    expect(result.current).toBe(125);
  });

  it('re-measures when the keyboard shows or hides', async () => {
    const { result } = await renderHook(() => useSheetGap(fakeRef() as never, true));
    await flush();
    measureImpl = (cb) => cb(0, 0, 400, 1100);
    const show = handlers.keyboardDidShow ?? handlers.keyboardWillShow;
    await act(async () => {
      show();
    });
    await flush();
    expect(result.current).toBe(180);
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
  const ev = (height: number) => ({ endCoordinates: { height, screenY: 0 } }) as never;
  it('true only while a show event has height 0; reset on hide and on disable', async () => {
    const { result, rerender } = await renderHook((p: { on: boolean }) => useFloatingKeyboard(p.on), {
      initialProps: { on: true },
    });
    const show = (): ((e: never) => void) =>
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow) as never;
    const hide = (): (() => void) => (handlers.keyboardDidHide ?? handlers.keyboardWillHide) as never;
    expect(result.current).toBe(false);
    await act(async () => show()(ev(300)));
    expect(result.current).toBe(false);
    await act(async () => show()(ev(0)));
    expect(result.current).toBe(true);
    await act(async () => hide()());
    expect(result.current).toBe(false);
    await act(async () => show()(ev(0)));
    await rerender({ on: false });
    expect(result.current).toBe(false);
  });
});
