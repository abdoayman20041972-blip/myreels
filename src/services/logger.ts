/**
 * Small dev-only logger wrapper (plan 7). No user data leaves the device.
 */
function log(...args: unknown[]): void {
  if (__DEV__) {
    console.log('[MyReels]', ...args);
  }
}

function warn(...args: unknown[]): void {
  if (__DEV__) {
    console.warn('[MyReels]', ...args);
  }
}

export const logger = { log, warn };
