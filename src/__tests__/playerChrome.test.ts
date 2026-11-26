import { playerBottomLift, railBottomAlignedToChip, nextSpeed, speedLabel } from '@/domain/playerChrome';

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
  it('lifts player content just above the docked bar', () => {
    // inset + 64dp bar + 2dp clearance: the bar fills the black band, the
    // progress bar sits a touch lower than before.
    expect(playerBottomLift(0)).toBe(66);
    expect(playerBottomLift(20)).toBe(86);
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
