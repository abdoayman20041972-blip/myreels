import { withSystemDialogGuard, useUiStore } from '../state/uiStore';

/**
 * v3.0 — withSystemDialogGuard: every call that can pop a system dialog
 * (MediaLibrary delete/export confirm) runs inside this guard so closing the
 * dialog never re-engages the app lock. Pure store-level contract:
 * - flag up while running, down when done
 * - a grace window is armed on exit (covers the trailing 'active' event)
 * - flag comes down even when the guarded call throws
 */
describe('withSystemDialogGuard', () => {
  beforeEach(() => {
    useUiStore.setState({
      systemDialogActive: false,
      lockSuppressedUntil: 0,
    });
  });

  it('raises the flag while the guarded call runs and arms grace on exit', async () => {
    let observedInside = false;
    await withSystemDialogGuard(async () => {
      observedInside = useUiStore.getState().systemDialogActive;
    });
    expect(observedInside).toBe(true);
    const s = useUiStore.getState();
    expect(s.systemDialogActive).toBe(false);
    expect(s.lockSuppressedUntil).toBeGreaterThan(Date.now() - 100);
    expect(s.lockSuppressedUntil).toBeLessThanOrEqual(Date.now() + 2500);
  });

  it('returns the guarded value', async () => {
    const out = await withSystemDialogGuard(async () => 42);
    expect(out).toBe(42);
  });

  it('clears the flag even when the guarded call throws', async () => {
    await expect(
      withSystemDialogGuard(async () => {
        throw new Error('dialog denied');
      }),
    ).rejects.toThrow('dialog denied');
    const s = useUiStore.getState();
    expect(s.systemDialogActive).toBe(false);
    expect(s.lockSuppressedUntil).toBeGreaterThan(0);
  });

  it('grace window expires (lock may re-engage later on a REAL stint)', async () => {
    await withSystemDialogGuard(async () => {});
    const until = useUiStore.getState().lockSuppressedUntil;
    expect(until - Date.now()).toBeLessThanOrEqual(2500);
    expect(until - Date.now()).toBeGreaterThan(0);
  });
});
