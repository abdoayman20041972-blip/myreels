import { NAV_AUTO_HIDE_MS, playerBottomLift, railBottomAlignedToChip, isNavVisible, nextSpeed, speedLabel } from '@/domain/playerChrome';

describe('playerChrome', () => {
  it('cycles 1 → 1.25 → 1.5 → 2 → 1', () => {
    expect(nextSpeed(1)).toBe(1.25);
    expect(nextSpeed(1.25)).toBe(1.5);
    expect(nextSpeed(1.5)).toBe(2);
    expect(nextSpeed(2)).toBe(1);
  });
  it('steps slow rates up into the loop', () => {
    expect(nextSpeed(0.5)).toBe(1);
    expect(nextSpeed(0.75)).toBe(1);
  });
  it('labels speeds', () => {
    expect(speedLabel(1)).toBe('1x');
    expect(speedLabel(1.25)).toBe('1.25x');
  });
  it('auto-hides only in the player', () => {
    expect(NAV_AUTO_HIDE_MS).toBe(3000);
    expect(isNavVisible(true, true)).toBe(false);
    expect(isNavVisible(true, false)).toBe(true);
    expect(isNavVisible(false, true)).toBe(true);
  });
  it('lifts player content above the capsule', () => {
    expect(playerBottomLift(0)).toBe(72);
    expect(playerBottomLift(20)).toBe(92);
  });
});

describe('railBottomAlignedToChip', () => {
  it('centres the last rail item on the chip', () => {
    const base = 100;
    const blockH = 60;
    const chipH = 28;
    const itemH = 48;
    const rail = railBottomAlignedToChip(base, blockH, chipH, itemH);
    const chipBottom = base + (blockH - chipH);
    expect(rail + itemH / 2).toBe(chipBottom + chipH / 2);
  });
});
