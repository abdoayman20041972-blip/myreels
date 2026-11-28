import { judgeCopy } from '../domain/copyIntegrity';

describe('judgeCopy (8.0.0 F5)', () => {
  it('accepts an equal size with no duration signal', () => {
    expect(judgeCopy({ copyBytes: 100, sourceBytes: 100, probeMs: 0, expectedMs: 0 }).ok).toBe(true);
  });
  it('rejects a size mismatch even when the duration matches', () => {
    expect(judgeCopy({ copyBytes: 50, sourceBytes: 100, probeMs: 5000, expectedMs: 5000 }).ok).toBe(false);
  });
  it('accepts a matching duration when the source size is unknown (content://)', () => {
    expect(judgeCopy({ copyBytes: 50, sourceBytes: null, probeMs: 10000, expectedMs: 10500 }).ok).toBe(true);
  });
  it('rejects a duration mismatch when both are known', () => {
    expect(judgeCopy({ copyBytes: 50, sourceBytes: null, probeMs: 3000, expectedMs: 10000 }).ok).toBe(false);
  });
  it('rejects when nothing can be verified, even for a short video', () => {
    expect(judgeCopy({ copyBytes: 50, sourceBytes: null, probeMs: 0, expectedMs: 2000 }).ok).toBe(false);
    expect(judgeCopy({ copyBytes: 50, sourceBytes: 0, probeMs: 0, expectedMs: 0 }).ok).toBe(false);
  });
  it('rejects a zero-size source-less probe-less copy', () => {
    expect(judgeCopy({ copyBytes: 0, sourceBytes: null, probeMs: 0, expectedMs: 90000 }).ok).toBe(false);
  });
});
