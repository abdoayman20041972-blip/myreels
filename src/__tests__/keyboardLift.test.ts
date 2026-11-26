import { keyboardLiftFor } from '../domain/keyboardLift';

describe('keyboard lift', () => {
  it('lifts by the full keyboard extent when the panel ends at the screen bottom', () => {
    expect(keyboardLiftFor(320, 0, 0)).toBe(320);
    expect(keyboardLiftFor(320, 0, 8)).toBe(328);
  });
  it('is not fooled by a keyboard top that equals the screen bottom (screenY bug)', () => {
    // old formula: max(0, panelBottom - screenY) = 0 -> input hidden
    expect(keyboardLiftFor(320, 0, 0)).toBeGreaterThan(0);
  });
  it('cancels when the window already shrank by the keyboard', () => {
    expect(keyboardLiftFor(320, 320, 0)).toBe(0);
  });
  it('accounts for a panel that ends above the screen bottom', () => {
    expect(keyboardLiftFor(320, 80, 0)).toBe(240);
  });
  it('never goes negative', () => {
    expect(keyboardLiftFor(100, 500, 0)).toBe(0);
    expect(keyboardLiftFor(100, -5, 0)).toBe(100);
  });
});
