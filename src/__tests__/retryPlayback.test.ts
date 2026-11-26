import { retryPlayback } from '../domain/retryPlayback';
import type { VideoPlayer } from 'expo-video';

function fake() {
  return { replace: jest.fn(), play: jest.fn(async () => {}), currentTime: 9 };
}

describe('retryPlayback', () => {
  it('reloads the source, rewinds and plays', () => {
    const p = fake();
    retryPlayback(p as unknown as VideoPlayer, 'file:///a.mp4');
    expect(p.replace).toHaveBeenCalledWith({ uri: 'file:///a.mp4' });
    expect(p.currentTime).toBe(0);
    expect(p.play).toHaveBeenCalledTimes(1);
  });
  it('without a uri it still rewinds and plays, never replaces', () => {
    const p = fake();
    retryPlayback(p as unknown as VideoPlayer, null);
    expect(p.replace).not.toHaveBeenCalled();
    expect(p.play).toHaveBeenCalledTimes(1);
  });
  it('does nothing without a player', () => {
    expect(() => retryPlayback(null, 'file:///a.mp4')).not.toThrow();
  });
});
