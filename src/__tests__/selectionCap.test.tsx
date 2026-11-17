import { renderHook, act } from '@testing-library/react-native';
import { MAX_SELECTION, useVideoSelection } from '../features/folders/useVideoSelection';

/** v3.0 — the 20-per-batch selection cap (bulk performance guard). */
describe('useVideoSelection — 20 cap', () => {
  it('exposes the cap as 20', () => {
    expect(MAX_SELECTION).toBe(20);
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
    for (let i = 1; i < MAX_SELECTION; i += 1) {
      await act(async () => {
        result.current.onToggle(`v${i}`);
      });
    }
    expect(result.current.count).toBe(MAX_SELECTION);

    // One more tap: rejected, count unchanged, flag raised.
    await act(async () => {
      result.current.onToggle('overflow');
    });
    expect(result.current.count).toBe(MAX_SELECTION);
    expect(result.current.isSelected('overflow')).toBe(false);
    expect(result.current.limitReached).toBe(true);

    // De-selecting still works while the flag is up.
    await act(async () => {
      result.current.onToggle('v0');
    });
    expect(result.current.count).toBe(MAX_SELECTION - 1);
  });

  it('clearLimitReached resets the flag', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(Array.from({ length: MAX_SELECTION + 5 }, (_, i) => `x${i}`));
    });
    expect(result.current.limitReached).toBe(true);
    await act(async () => {
      result.current.clearLimitReached();
    });
    expect(result.current.limitReached).toBe(false);
  });

  it('selectAll caps the set at 20 (keeps the first 20)', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    const ids = Array.from({ length: 57 }, (_, i) => `id${i}`);
    await act(async () => {
      result.current.selectAll(ids);
    });
    expect(result.current.count).toBe(MAX_SELECTION);
    expect(result.current.isSelected('id0')).toBe(true);
    expect(result.current.isSelected('id19')).toBe(true);
    expect(result.current.isSelected('id20')).toBe(false);
    expect(result.current.limitReached).toBe(true);
  });

  it('selectAll under the cap selects everything without the flag', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(['a', 'b', 'c']);
    });
    expect(result.current.count).toBe(3);
    expect(result.current.limitReached).toBe(false);
  });

  it('enter and exit reset the flag along with the set', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(Array.from({ length: 40 }, (_, i) => `y${i}`));
    });
    expect(result.current.limitReached).toBe(true);
    await act(async () => {
      result.current.exit();
    });
    expect(result.current.count).toBe(0);
    expect(result.current.limitReached).toBe(false);
    await act(async () => {
      result.current.enter('z');
    });
    expect(result.current.count).toBe(1);
    expect(result.current.limitReached).toBe(false);
  });

  it('re-toggling an un-selected id after the flag still respects the cap', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.selectAll(Array.from({ length: 25 }, (_, i) => `q${i}`));
    });
    // The set is at 20; the flag is up; clearing the flag must NOT open the gate.
    await act(async () => {
      result.current.clearLimitReached();
    });
    await act(async () => {
      result.current.onToggle('extra');
    });
    expect(result.current.count).toBe(MAX_SELECTION);
    expect(result.current.isSelected('extra')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// v6.3 — ANCHOR (request #3): the long-pressed video is remembered so
// "تحديد الكل" can fill the batch from ITS section first.
// ---------------------------------------------------------------------------

describe('useVideoSelection — anchor (v6.3)', () => {
  it('enter(id) records the anchor; exit() clears it', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter('p5');
    });
    expect(result.current.anchorId).toBe('p5');
    await act(async () => {
      result.current.exit();
    });
    expect(result.current.anchorId).toBeNull();
  });

  it('enter() without an id leaves the anchor empty', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter();
    });
    expect(result.current.anchorId).toBeNull();
  });

  it('the anchor survives toggles (it is the section context, not the selection)', async () => {
    const { result } = await renderHook(() => useVideoSelection());
    await act(async () => {
      result.current.enter('p1');
    });
    await act(async () => {
      result.current.onToggle('r1');
      result.current.onToggle('r2');
    });
    expect(result.current.anchorId).toBe('p1');
    // Even un-toggling the anchor keeps the context — the user STARTED there.
    await act(async () => {
      result.current.onToggle('p1');
    });
    expect(result.current.anchorId).toBe('p1');
    expect(result.current.isSelected('p1')).toBe(false);
  });
});
