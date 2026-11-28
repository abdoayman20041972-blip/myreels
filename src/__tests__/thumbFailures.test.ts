import {
  THUMB_FAIL_RETRY_MS,
  THUMB_FAIL_VERSION,
  isFailureActive,
  parseThumbFailures,
  serializeThumbFailures,
} from '../domain/thumbFailures';

describe('thumbFailures', () => {
  it('round-trips and tolerates junk', () => {
    const items = { a: { t: 5, v: THUMB_FAIL_VERSION, r: 'no-frame' } };
    expect(parseThumbFailures(serializeThumbFailures(items))).toEqual(items);
    expect(parseThumbFailures('not json')).toEqual({});
    expect(parseThumbFailures(null)).toEqual({});
    expect(parseThumbFailures('{"items":{"a":{"t":"x"},"b":{"t":1,"v":1,"r":"z"}}}')).toEqual({
      b: { t: 1, v: 1, r: 'z' },
    });
  });
  it('is active for the same version until the retry time, then retries', () => {
    const e = { t: 1000, v: THUMB_FAIL_VERSION, r: 'too-large' };
    expect(isFailureActive(e, 1000 + THUMB_FAIL_RETRY_MS - 1)).toBe(true);
    expect(isFailureActive(e, 1000 + THUMB_FAIL_RETRY_MS)).toBe(false);
  });
  it('a different (older or newer) version retries; no entry is not active; a future time is not trusted', () => {
    expect(isFailureActive({ t: 1000, v: THUMB_FAIL_VERSION - 1, r: 'x' }, 2000)).toBe(false);
    expect(isFailureActive(undefined, 2000)).toBe(false);
    expect(isFailureActive({ t: 5000, v: THUMB_FAIL_VERSION, r: 'x' }, 2000)).toBe(false);
  });
});
