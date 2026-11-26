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

import { keepVisibleLift, keyboardTopFor } from '../domain/keyboardLift';

describe('keyboardTopFor (v7.2.1)', () => {
  it('uses the extent estimate when the event screenY is just the screen bottom', () => {
    expect(keyboardTopFor(2000, 800, 2000)).toBe(1200);
  });
  it('prefers a HIGHER keyboard top reported by the event', () => {
    expect(keyboardTopFor(2000, 700, 1100)).toBe(1100);
  });
  it('ignores a missing/zero screenY', () => {
    expect(keyboardTopFor(2000, 800, 0)).toBe(1200);
  });
});

describe('keepVisibleLift (v7.2.1)', () => {
  it('raises the lift until the field clears the keyboard', () => {
    // row bottom at 1900, keyboard top 1200, margin 12 → needs 712
    expect(keepVisibleLift(0, 1900, 1200, 12)).toBe(712);
  });
  it('is stable once the field is where it should be', () => {
    // already lifted 712: row now ends at 1188 = keyboardTop - margin
    expect(keepVisibleLift(712, 1188, 1200, 12)).toBe(712);
  });
  it('never goes negative', () => {
    expect(keepVisibleLift(0, 500, 1200, 12)).toBe(0);
  });
});
