import { classifyHeld, isDeletable, needsStrongConfirm } from '../domain/heldReview';

const row = (o: Partial<Parameters<typeof classifyHeld>[0]['row'] & object> = {}) => ({
  storage: 'private',
  currentFileExists: true,
  rowEncrypted: true,
  usesHeldFile: false,
  ...o,
});

describe('classifyHeld', () => {
  it('replaced: the current file exists and is the other kind', () => {
    expect(classifyHeld({ heldEncrypted: false, row: row(), trashed: false })).toBe('replaced');
    expect(classifyHeld({ heldEncrypted: true, row: row({ rowEncrypted: false }), trashed: false })).toBe('replaced');
  });
  it('trash wins over everything', () => {
    expect(classifyHeld({ heldEncrypted: false, row: row(), trashed: true })).toBe('in-trash');
    expect(classifyHeld({ heldEncrypted: false, row: null, trashed: true })).toBe('in-trash');
  });
  it('only-copy, in-use, same kind, gallery row and no row', () => {
    expect(classifyHeld({ heldEncrypted: false, row: row({ currentFileExists: false }), trashed: false })).toBe('only-copy');
    expect(classifyHeld({ heldEncrypted: false, row: row({ usesHeldFile: true }), trashed: false })).toBe('in-use');
    expect(classifyHeld({ heldEncrypted: true, row: row(), trashed: false })).toBe('unverifiable');
    expect(classifyHeld({ heldEncrypted: false, row: row({ storage: 'gallery' }), trashed: false })).toBe('unverifiable');
    expect(classifyHeld({ heldEncrypted: false, row: null, trashed: false })).toBe('no-video');
  });
  it('only replaced and no-video are ever offered; only no-video needs the strong confirm', () => {
    expect((['replaced', 'no-video', 'in-trash', 'only-copy', 'in-use', 'unverifiable'] as const).filter(isDeletable)).toEqual(['replaced', 'no-video']);
    expect(needsStrongConfirm('no-video')).toBe(true);
    expect(needsStrongConfirm('replaced')).toBe(false);
  });
});
