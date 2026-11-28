import { playFailureText } from '../features/feed/playFailureText';
import { strings } from '../ui/strings.ar';

describe('playFailureText', () => {
  it('no-space names the megabytes needed, rounded up', () => {
    expect(playFailureText({ kind: 'no-space', neededBytes: 1.5 * 1024 * 1024, freeBytes: 0 })).toBe(
      strings.playNoSpace(2),
    );
    expect(playFailureText({ kind: 'no-space', neededBytes: 5, freeBytes: 0 })).toBe(
      strings.playNoSpace(1),
    );
  });
  it('key problem and no cause', () => {
    expect(playFailureText({ kind: 'key-unavailable' })).toBe(strings.playKeyUnavailable);
    expect(playFailureText(undefined)).toBeUndefined();
  });
});
