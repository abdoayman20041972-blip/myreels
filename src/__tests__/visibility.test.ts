import { isLibraryVisible, isInHiddenFolder } from '../domain/visibility';

/** v2.1 — the two visibility pools. */
describe('visibility rules', () => {
  it('visible = not missing AND not hidden', () => {
    expect(isLibraryVisible({ is_missing: 0, is_hidden: 0 })).toBe(true);
    expect(isLibraryVisible({ is_missing: 1, is_hidden: 0 })).toBe(false);
    expect(isLibraryVisible({ is_missing: 0, is_hidden: 1 })).toBe(false);
    expect(isLibraryVisible({ is_missing: 1, is_hidden: 1 })).toBe(false);
  });

  it('hidden folder = not missing AND hidden', () => {
    expect(isInHiddenFolder({ is_missing: 0, is_hidden: 1 })).toBe(true);
    expect(isInHiddenFolder({ is_missing: 0, is_hidden: 0 })).toBe(false);
    expect(isInHiddenFolder({ is_missing: 1, is_hidden: 1 })).toBe(false);
  });
});
