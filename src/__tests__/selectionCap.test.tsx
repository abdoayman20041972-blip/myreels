import { renderHook, act } from '@testing-library/react-native';
import { MAX_SELECTION, useVideoSelection } from '../features/folders/useVideoSelection';
import { useSelectionCapStore } from '../state/selectionCapStore';

/**
 * v3.0 — the per-batch selection cap (bulk performance guard).
 * 8.2.0 — the cap is the USER's now (Settings > المكتبة, default 20, ceiling
 * 50), so this suite drives it through the store instead of the constant.
 */
describe('useVideoSelection — configurable cap', () => {
  beforeEach(() => {
    useSelectionCapStore.setState({ hydrated: true, cap: 20 });
  });

  it('exposes 50 as the hard ceiling and 20 as the default cap', async () => {
    expect(MAX_SELECTION).toBe(50);
    const { result } = await renderHook(() => useVideoSelection());
    expect(result.current.maxCount).toBe(20);
  });

  it('toggles normally below the cap', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter('a');
    });
    await act(async () => {
      result.current.onToggle('b');
    });
    expect(result.current.count).toBe(2);
    expect(result.current.isSelected('a')).toBe(true);
    expect(result.current.isSelected('b')).toBe(true);
    expect(result.current.limitReached).toBe(false);
  });

  it('rejects a new selection at the cap and raises limitReached', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter('v0');
    });
    for (let i = 1; i < result.current.maxCount; i += 1) {
      await act(async () => {
        result.current.onToggle(`v${i}`);
      });
    }
    expect(result.current.count).toBe(result.current.maxCount);

    // One more tap: rejected, count unchanged, flag raised.
    await act(async () => {
      result.current.onToggle('overflow');
    });
    expect(result.current.count).toBe(result.current.maxCount);
    expect(result.current.isSelected('overflow')).toBe(false);
    expect(result.current.limitReached).toBe(true);

    // De-selecting still works while the flag is up.
    await act(async () => {
      result.current.onToggle('v0');
    });
    expect(result.current.count).toBe(result.current.maxCount - 1);
  });

  it('selectAll takes exactly the cap and says nothing (no limit flag)', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(Array.from({ length: 45 }, (_, i) => `x${i}`));
    });
    expect(result.current.count).toBe(20);
    expect(result.current.isSelected('x19')).toBe(true);
    expect(result.current.isSelected('x20')).toBe(false);
    expect(result.current.limitReached).toBe(false);
  });

  it('selectAll under the cap selects everything without the flag', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(['a', 'b', 'c']);
    });
    expect(result.current.count).toBe(3);
    expect(result.current.limitReached).toBe(false);
  });

  it('follows a changed cap immediately', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      useSelectionCapStore.setState({ cap: 5 });
    });
    expect(result.current.maxCount).toBe(5);
    await act(async () => {
      result.current.selectAll(Array.from({ length: 12 }, (_, i) => `y${i}`));
    });
    expect(result.current.count).toBe(5);
    expect(result.current.isSelected('y4')).toBe(true);
    expect(result.current.isSelected('y5')).toBe(false);
  });

  it('enter and exit reset the flag along with the set', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter('a');
    });
    await act(async () => {
      result.current.onToggle('b');
    });
    await act(async () => {
      result.current.exit();
    });
    expect(result.current.active).toBe(false);
    expect(result.current.count).toBe(0);
    expect(result.current.limitReached).toBe(false);
  });
});
