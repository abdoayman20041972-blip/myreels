import { deleteToastText } from '../domain/deleteToast';

const s = { done: 'DONE', denied: 'DENIED', failed: 'FAILED', partial: 'P %1/%2' };

describe('deleteToastText (L13 — real counts)', () => {
  it('a full delete shows the real count, none for a single video', () => {
    expect(deleteToastText({ outcome: 'ok', deleted: 5, total: 5 }, s)).toBe('DONE (5)');
    expect(deleteToastText({ outcome: 'ok', deleted: 1, total: 1 }, s)).toBe('DONE');
  });
  it('some moved and some kept is a partial toast with both numbers', () => {
    expect(deleteToastText({ outcome: 'error', deleted: 2, total: 3 }, s)).toBe('P 2/3');
  });
  it('skipped ids make the count smaller than the selection, never equal to it', () => {
    expect(deleteToastText({ outcome: 'ok', deleted: 1, total: 4 }, s)).toBe('P 1/4');
  });
  it('nothing deleted is failed, a denial is denied', () => {
    expect(deleteToastText({ outcome: 'error', deleted: 0, total: 3 }, s)).toBe('FAILED');
    expect(deleteToastText({ outcome: 'ok', deleted: 0, total: 3 }, s)).toBe('FAILED');
    expect(deleteToastText({ outcome: 'denied', deleted: 0, total: 3 }, s)).toBe('DENIED');
  });
});
