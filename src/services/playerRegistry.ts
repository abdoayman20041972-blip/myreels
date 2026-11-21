import type { VideoPlayer } from 'expo-video';

/**
 * v7.0.0 — process-wide set of every live feed player.
 *
 * Each FeedScreen keeps its own index→player map, and that map is cleared when
 * the screen unmounts; the root layout (which is always mounted) had no way to
 * reach a player. The background sweep needs exactly that: «pause whatever
 * could still be making sound, wherever it lives».
 */
const live = new Set<VideoPlayer>();

/** Track a player; returns the matching untrack function. */
export function trackPlayer(player: VideoPlayer): () => void {
  live.add(player);
  return () => {
    live.delete(player);
  };
}

/** Pause every tracked player. A released/dead one throws — drop it. */
export function pauseAllPlayers(): void {
  for (const p of Array.from(live)) {
    try {
      p.pause();
    } catch {
      live.delete(p);
    }
  }
}

/** Test hook. */
export function trackedPlayerCount(): number {
  return live.size;
}
