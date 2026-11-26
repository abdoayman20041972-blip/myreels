import type { VideoPlayer } from 'expo-video';

/**
 * Retry after a player error. A player that reached the 'error' status keeps
 * failing on the same source, so seeking to 0 and play() did nothing: the
 * source is REPLACED (a fresh load of the same uri) before playing again.
 */
export function retryPlayback(player: VideoPlayer | null, uri: string | null): void {
  if (!player) {
    return;
  }
  if (uri) {
    player.replace({ uri });
  }
  player.currentTime = 0;
  void player.play();
}
