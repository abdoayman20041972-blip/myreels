/**
 * v6.4 — the verify WATCHDOG: no verify flow may strand the UI in
 * «جارٍ التحقق…» forever, whatever the device does to the KDF's scheduling.
 */
import { VerifyTimeoutError, withVerifyTimeout } from '../domain/verifyWatchdog';

describe('withVerifyTimeout (v6.4)', () => {
  it('passes a fast promise straight through', async () => {
    await expect(withVerifyTimeout(Promise.resolve(42), 500)).resolves.toBe(42);
  });

  it('forwards a rejection untouched (the error path still works)', async () => {
    await expect(
      withVerifyTimeout(Promise.reject(new Error('boom')), 500),
    ).rejects.toThrow('boom');
  });

  it('rejects with VerifyTimeoutError when the promise overstays the deadline', async () => {
    const never = new Promise<number>(() => {});
    await expect(withVerifyTimeout(never, 30)).rejects.toBeInstanceOf(VerifyTimeoutError);
  });

  it('the timeout error carries a diagnosable message', async () => {
    const never = new Promise<number>(() => {});
    await expect(withVerifyTimeout(never, 25)).rejects.toThrow(
      /did not finish within 25ms/,
    );
  });

  it('a late resolve after the deadline is ignored (no unhandled rejection)', async () => {
    let resolveLate!: (v: number) => void;
    const late = new Promise<number>((resolve) => {
      resolveLate = resolve;
    });
    const raced = withVerifyTimeout(late, 20);
    await expect(raced).rejects.toBeInstanceOf(VerifyTimeoutError);
    // The underlying promise settling AFTER the race must not blow up.
    resolveLate(7);
    await new Promise((r) => setTimeout(r, 5));
  });
});
