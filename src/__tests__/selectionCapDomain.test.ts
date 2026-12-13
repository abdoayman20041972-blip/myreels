import {
  DEFAULT_SELECTION_CAP,
  MAX_SELECTION_CAP,
  SELECTION_CAP_CHOICES,
  parseSelectionCap,
} from '@/domain/selectionCap';

describe('selectionCap', () => {
  it('offers the five choices with 20 as the default and 50 as the ceiling', () => {
    expect(SELECTION_CAP_CHOICES).toEqual([5, 10, 20, 40, 50]);
    expect(DEFAULT_SELECTION_CAP).toBe(20);
    expect(MAX_SELECTION_CAP).toBe(50);
  });

  it('accepts every offered value', () => {
    for (const n of SELECTION_CAP_CHOICES) {
      expect(parseSelectionCap(String(n))).toBe(n);
    }
  });

  it('falls back to the default for missing or junk values', () => {
    expect(parseSelectionCap(null)).toBe(20);
    expect(parseSelectionCap(undefined)).toBe(20);
    expect(parseSelectionCap('')).toBe(20);
    expect(parseSelectionCap('30')).toBe(20);
    expect(parseSelectionCap('500')).toBe(20);
    expect(parseSelectionCap('abc')).toBe(20);
  });
});
