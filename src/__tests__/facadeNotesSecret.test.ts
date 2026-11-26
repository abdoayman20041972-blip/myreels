import { noteSecretCandidate, secretCandidate } from '../domain/facadeSecret';
import { isBlankNote, parseNotes, removeNote, upsertNote } from '../domain/facadeNotes';

describe('facade secret shapes', () => {
  it('pin: only four digits', () => {
    expect(secretCandidate('pin', '1234')).toBe('1234');
    expect(secretCandidate('pin', '12345')).toBeNull();
    expect(secretCandidate('pin', 'abcd')).toBeNull();
  });
  it('password: trimmed single line up to 64; pattern/biometric/none never', () => {
    expect(secretCandidate('password', '  hunter2 ')).toBe('hunter2');
    expect(secretCandidate('password', 'a\nb')).toBeNull();
    expect(secretCandidate('password', 'x'.repeat(65))).toBeNull();
    expect(secretCandidate('pattern', '1234')).toBeNull();
    expect(secretCandidate('biometric', 'x')).toBeNull();
    expect(secretCandidate(null, '1234')).toBeNull();
  });
  it('notepad: only an empty body makes the title a candidate', () => {
    expect(noteSecretCandidate('pin', '1234', '')).toBe('1234');
    expect(noteSecretCandidate('pin', '1234', 'milk')).toBeNull();
  });
});

describe('facade notes data', () => {
  it('upserts newest first, removes, drops blanks, survives bad json', () => {
    let l = upsertNote([], { id: 'a', title: 'A', body: '', updatedAt: 1 });
    l = upsertNote(l, { id: 'b', title: 'B', body: '', updatedAt: 2 });
    l = upsertNote(l, { id: 'a', title: 'A2', body: '', updatedAt: 3 });
    expect(l.map((n) => n.id + n.title)).toEqual(['aA2', 'bB']);
    expect(removeNote(l, 'a')).toHaveLength(1);
    expect(isBlankNote(' ', '\n')).toBe(true);
    expect(parseNotes('{oops')).toEqual([]);
    expect(parseNotes(JSON.stringify(l))).toEqual(l);
  });
});
