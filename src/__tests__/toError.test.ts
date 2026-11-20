import { toError } from '../domain/toError';

describe('toError (shared error normalizer)', () => {
  it('returns the SAME Error reference when given one', () => {
    const err = new Error('boom');
    expect(toError(err)).toBe(err);
  });

  it('preserves subclass instances (TypeError etc.)', () => {
    const err = new TypeError('not a function');
    expect(toError(err)).toBe(err);
    expect(toError(err)).toBeInstanceOf(TypeError);
  });

  it('wraps a plain string into an Error with that message', () => {
    const err = toError('disk full');
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('disk full');
  });

  it('stringifies non-string throwables (object, number, null, undefined)', () => {
    expect(toError({ code: 42 }).message).toBe('[object Object]');
    expect(toError(500).message).toBe('500');
    expect(toError(null).message).toBe('null');
    expect(toError(undefined).message).toBe('undefined');
  });

  it('matches the historical inline expression for every input kind', () => {
    // The extracted helper must be IDENTICAL to the ternary it replaced.
    const legacy = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));
    const cases: unknown[] = [
      new Error('a'),
      'b',
      3,
      null,
      undefined,
      { x: 1 },
      ['y'],
      Symbol('z'),
    ];
    for (const c of cases) {
      expect(toError(c).message).toBe(legacy(c).message);
      expect(toError(c).constructor).toBe(legacy(c).constructor);
    }
  });
});
