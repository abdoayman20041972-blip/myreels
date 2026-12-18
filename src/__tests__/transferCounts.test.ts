/**
 * 8.3.4 — the storage screen's two numbers measure different things:
 * `movedCount` is stored history, the encrypted census is live. The helper must
 * explain the gap in the only direction that means something, and never turn a
 * history counter into a claim about the library.
 */
import { describeTransferCounts } from '../domain/transferCounts';

const base = { movedCount: 263, movedBytes: 4_200_000_000 };

describe('describeTransferCounts', () => {
  it('reports the encrypted rows already outside as the live number', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 269, candidates: 0 });
    expect(counts.outside).toBe(269);
    expect(counts.moved).toBe(263);
  });

  it('explains six videos encrypted after the last move', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 269, candidates: 0 });
    expect(counts.afterLastMove).toBe(6);
    expect(counts.movedExceedsLive).toBe(false);
  });

  it('says nothing about a gap when the numbers agree', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 263, candidates: 0 });
    expect(counts.afterLastMove).toBe(0);
  });

  it('never reports a negative gap when the history counter is larger', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 250, candidates: 0 });
    expect(counts.outside).toBe(250);
    expect(counts.movedExceedsLive).toBe(true);
    // Deleted or decrypted files explain it; no gap is claimed.
    expect(counts.afterLastMove).toBeNull();
  });

  it('counts only what is still waiting as candidates', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 269, candidates: 4 });
    expect(counts.outside).toBe(265);
    expect(counts.afterLastMove).toBe(2);
  });

  it('leaves the live number unknown when the census could not be read', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: null, candidates: 0 });
    expect(counts.outside).toBeNull();
    expect(counts.afterLastMove).toBeNull();
    expect(counts.movedExceedsLive).toBe(false);
  });

  it('leaves the live number unknown when the candidate list could not be read', () => {
    const counts = describeTransferCounts({ ...base, encryptedPrivate: 269, candidates: null });
    expect(counts.outside).toBeNull();
  });

  it('treats junk counts as unknown instead of zero', () => {
    const counts = describeTransferCounts({
      ...base,
      encryptedPrivate: Number.NaN,
      candidates: 0,
    });
    expect(counts.outside).toBeNull();
  });

  it('handles a first run with no history at all', () => {
    const counts = describeTransferCounts({
      movedCount: 0,
      movedBytes: 0,
      encryptedPrivate: 12,
      candidates: 0,
    });
    expect(counts.moved).toBe(0);
    expect(counts.outside).toBe(12);
    expect(counts.afterLastMove).toBe(12);
  });
});
