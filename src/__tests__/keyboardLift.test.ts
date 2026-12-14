import {
  sheetMaxHeight, keyboardLiftFor } from '../domain/keyboardLift';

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

describe('sheetGapFor (8.0.2, tested by tests)', () => {
  const { sheetGapFor } = require('../domain/keyboardLift') as typeof import('../domain/keyboardLift');
  it('is 0 when the container reaches the screen bottom', () => {
    expect(sheetGapFor(1280, 0, 1280)).toBe(0);
    expect(sheetGapFor(1280, 100, 1180)).toBe(0);
  });
  it('is the band between the container bottom and the screen bottom', () => {
    expect(sheetGapFor(1280, 0, 1155)).toBe(125);
    expect(sheetGapFor(1280, 40, 1000.4)).toBe(240);
  });
  it('ignores wild readings: overlap, NaN, zero height, huge gaps', () => {
    expect(sheetGapFor(1280, 0, 1400)).toBe(0);
    expect(sheetGapFor(1280, Number.NaN, 1000)).toBe(0);
    expect(sheetGapFor(1280, 0, 0)).toBe(0);
    expect(sheetGapFor(1280, 0, 300)).toBe(0);
    expect(sheetGapFor(0, 0, 100)).toBe(0);
  });
  it('the offset cancels exactly the double lift (keyboardLiftFor)', () => {
    expect(keyboardLiftFor(320, 125, 0) + 125).toBe(320);
  });
});

describe('sheetGapReading / sheetReferenceHeight (8.0.2 review, tested by tests)', () => {
  const k = require('../domain/keyboardLift') as typeof import('../domain/keyboardLift');
  it('null = rejected, 0 = real zero', () => {
    expect(k.sheetGapReading(1280, 0, 1155)).toBe(125);
    expect(k.sheetGapReading(1280, 0, 1280)).toBe(0);
    expect(k.sheetGapReading(1280, 0, 1280.4)).toBe(0);
    expect(k.sheetGapReading(1280, 0, 1400)).toBeNull();
    expect(k.sheetGapReading(1280, 0, 300)).toBeNull();
    expect(k.sheetGapReading(1280, Number.NaN, 100)).toBeNull();
  });
  it('reference height: screen normally, window in split-screen', () => {
    expect(k.sheetReferenceHeight(1280, 1280, 48)).toBe(1280);
    expect(k.sheetReferenceHeight(1280, 1240, 48)).toBe(1280); // window minus the nav bar
    expect(k.sheetReferenceHeight(1280, 640, 48)).toBe(640);
    expect(k.sheetReferenceHeight(1280, Number.NaN, 48)).toBe(1280);
  });
});

describe('8.0.3 device readings (realme C25Y, Android 11, dp; tested by tests)', () => {
  const { sheetGapReading, keyboardLiftFor } =
    require('../domain/keyboardLift') as typeof import('../domain/keyboardLift');
  it('panel bottom to screen bottom: password, notes, more', () => {
    expect(sheetGapReading(800, 535.5, 217)).toBe(48); // 47.5
    expect(sheetGapReading(800, 369.5, 353)).toBe(78); // 77.5
    expect(sheetGapReading(800, 144, 538)).toBe(118);
  });
  it('lift undershoot was resting distance minus the 40 dp base offset', () => {
    // sticky translate = -kbHeight + opened; panel bottom lands at kbTop + 40 - (opened - 40 - D)
    const base = 24 + 16; // padding 24 + nav inset 16, KEYBOARD_PADDING 0
    for (const [d, kb] of [[47.5, 332], [77.5, 303]] as const) {
      const oldBottom = 800 - d - kb + base;
      expect(800 - kb - oldBottom).toBeCloseTo(d - base, 5); // observed panel-to-keyboard gaps 7.5 and 37.5
      const newBottom = 800 - d - kb + (base + d);
      expect(newBottom - base).toBeCloseTo(800 - kb, 5); // content ends on the keyboard top
    }
    expect(keyboardLiftFor(303, 0, 0)).toBe(303);
  });
});


/**
 * 8.2.0 — the keyboard-lifted sheet's height cap. StickyView sets position
 * only, so the cap is what keeps the last row (the «تأكيد» button, or the name
 * field under it) on screen instead of hanging off the top.
 */
describe('sheetMaxHeight', () => {
  it('uses the usual 82% when the keyboard is closed', () => {
    expect(sheetMaxHeight({ rootHeight: 800, keyboardHeight: 0 })).toBeCloseTo(656);
  });

  it('shrinks to the space above the keyboard, minus a top margin', () => {
    expect(sheetMaxHeight({ rootHeight: 800, keyboardHeight: 300 })).toBe(476);
  });

  it('never grows past 82% just because the keyboard is small', () => {
    expect(sheetMaxHeight({ rootHeight: 800, keyboardHeight: 50 })).toBeCloseTo(656);
  });

  it('keeps a usable floor in a tiny window (the body scrolls instead)', () => {
    expect(sheetMaxHeight({ rootHeight: 400, keyboardHeight: 380 })).toBe(160);
  });

  it('has no opinion before the root has been measured', () => {
    expect(sheetMaxHeight({ rootHeight: 0, keyboardHeight: 300 })).toBeNull();
  });

  it('treats a junk keyboard height as closed', () => {
    expect(sheetMaxHeight({ rootHeight: 800, keyboardHeight: Number.NaN })).toBeCloseTo(656);
  });
});
