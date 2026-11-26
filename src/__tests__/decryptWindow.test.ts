import { windowIndices } from '../domain/decryptWindow';

describe('windowIndices', () => {
  it('current first, then next, previous, next+1, previous-1', () => {
    expect(windowIndices(10, 5)).toEqual([5, 6, 4, 7, 3]);
  });
  it('clips at both ends', () => {
    expect(windowIndices(10, 0)).toEqual([0, 1, 2]);
    expect(windowIndices(10, 9)).toEqual([9, 8, 7]);
    expect(windowIndices(2, 1)).toEqual([1, 0]);
  });
  it('is empty for an empty or out-of-range queue', () => {
    expect(windowIndices(0, 0)).toEqual([]);
    expect(windowIndices(3, 7)).toEqual([]);
  });
});
