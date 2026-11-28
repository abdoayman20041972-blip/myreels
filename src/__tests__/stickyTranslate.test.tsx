import { renderHook } from '@testing-library/react-native';
import { useStickyTranslate } from '../ui/useSheetGap';

/** 8.0.4: the live sticky translate = height + interpolated offset (tested by tests). */
const mockShared = { height: { value: -303 }, progress: { value: 1 } };
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
  useReanimatedKeyboardAnimation: () => mockShared,
}));

describe('useStickyTranslate', () => {
  it('open: height plus the opened offset', async () => {
    mockShared.height.value = -303;
    mockShared.progress.value = 1;
    const opened = { current: 117.5 };
    const { result } = await renderHook(() => useStickyTranslate(opened));
    expect(result.current()).toBeCloseTo(-185.5, 5);
  });

  it('closed: zero', async () => {
    mockShared.height.value = 0;
    mockShared.progress.value = 0;
    const { result } = await renderHook(() => useStickyTranslate({ current: 117.5 }));
    expect(result.current()).toBe(0);
  });

  it('mid animation: interpolated and clamped', async () => {
    mockShared.height.value = -150;
    mockShared.progress.value = 0.5;
    const { result } = await renderHook(() => useStickyTranslate({ current: 100 }));
    expect(result.current()).toBeCloseTo(-100, 5);
    mockShared.progress.value = 3;
    expect(result.current()).toBeCloseTo(-50, 5);
  });

  it('a non-finite value is unknown (null)', async () => {
    mockShared.height.value = Number.NaN;
    mockShared.progress.value = 1;
    const { result } = await renderHook(() => useStickyTranslate({ current: 40 }));
    expect(result.current()).toBeNull();
  });
});
