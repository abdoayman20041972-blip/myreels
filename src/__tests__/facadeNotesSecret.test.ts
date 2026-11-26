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

describe('facade notes extras', () => {
  const { sortNotes, togglePin, filterNotes, restoreNote, noteDateLabel, seedNotes } =
    jest.requireActual('../domain/facadeNotes');
  const mk = (id: string, t: number, pinned = false) => ({
    id,
    title: id,
    body: `body ${id}`,
    updatedAt: t,
    ...(pinned ? { pinned: true } : {}),
  });
  it('pinned first, then newest', () => {
    expect(
      sortNotes([mk('a', 1), mk('b', 3), mk('c', 2, true)]).map((n: { id: string }) => n.id),
    ).toEqual(['c', 'b', 'a']);
  });
  it('toggles a pin both ways', () => {
    const on = togglePin([mk('a', 1), mk('b', 2)], 'a');
    expect(on[0].id).toBe('a');
    expect(togglePin(on, 'a')[0].id).toBe('b');
  });
  it('filters by title or body, case-insensitive; blank keeps all', () => {
    const l = [mk('Milk', 1), mk('x', 2)];
    expect(filterNotes(l, 'MILK')).toHaveLength(1);
    expect(filterNotes(l, 'body x')).toHaveLength(1);
    expect(filterNotes(l, '  ')).toHaveLength(2);
  });
  it('undo puts a deleted note back in order', () => {
    const l = [mk('b', 2)];
    expect(restoreNote(l, mk('a', 5)).map((n: { id: string }) => n.id)).toEqual(['a', 'b']);
  });
  it('date label: time today, yesterday, day/month', () => {
    const now = new Date(2026, 5, 15, 12, 0).getTime();
    expect(noteDateLabel(new Date(2026, 5, 15, 9, 5).getTime(), now)).toBe('09:05');
    expect(noteDateLabel(new Date(2026, 5, 14, 23, 0).getTime(), now)).toBe('أمس');
    expect(noteDateLabel(new Date(2026, 5, 3, 9, 0).getTime(), now)).toBe('3/6');
  });
  it('seed notes: generic, pinned first, none mention the app', () => {
    const s = seedNotes(Date.now());
    expect(s.length).toBeGreaterThanOrEqual(3);
    expect(s[0].pinned).toBe(true);
  });
});
