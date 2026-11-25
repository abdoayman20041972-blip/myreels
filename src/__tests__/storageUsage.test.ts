import { usedFraction } from '@/domain/storageUsage';

describe('usedFraction', () => {
  it('computes used share', () => {
    expect(usedFraction(100, 25)).toBeCloseTo(0.75);
  });
  it('is null for bad input', () => {
    expect(usedFraction(0, 0)).toBeNull();
    expect(usedFraction(100, 200)).toBeNull();
    expect(usedFraction(100, -1)).toBeNull();
  });
});
