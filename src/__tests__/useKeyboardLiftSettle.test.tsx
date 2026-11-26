import { Dimensions, Keyboard } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useKeyboardLift } from '../ui/useKeyboardLift';

describe('useKeyboardLift settles after the window resizes', () => {
  it('re-measures: a stale early overlap is corrected once the window shrank', async () => {
    jest.useFakeTimers();
    const handlers: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((
      evt: string,
      cb: (e: unknown) => void,
    ) => {
      handlers[evt] = cb;
      return { remove: () => undefined };
    }) as never);
    // The wrapper's bottom edge: 800 before the window resizes, 500 after.
    const screenH = Dimensions.get('screen').height;
    let bottom = screenH;
    const ref = {
      current: {
        measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
          cb(0, 0, 360, bottom),
      },
    };
    const { result } = await renderHook(() => useKeyboardLift(ref as never, true, 0));
    await act(async () => {
      (handlers.keyboardDidShow ?? handlers.keyboardWillShow)({
        endCoordinates: { screenY: 500, height: 300 },
      });
    });
    expect(result.current).toBe(300); // early: window not resized yet
    bottom = screenH - 300; // the window then shrinks by the keyboard
    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(result.current).toBe(0); // no double lift, no gap
    await act(async () => {
      (handlers.keyboardDidHide ?? handlers.keyboardWillHide)({});
    });
    expect(result.current).toBe(0);
    jest.useRealTimers();
  });
});
