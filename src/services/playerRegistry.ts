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
/** v7.0.1 — per-player «may this be audible right now?» check. */
const allowedBy = new Map<VideoPlayer, () => boolean>();

/** Track a player; returns the matching untrack function. */
export function trackPlayer(player: VideoPlayer, isAllowed?: () => boolean): () => void {
  live.add(player);
  if (isAllowed) {
    allowedBy.set(player, isAllowed);
  }
  return () => {
    live.delete(player);
    allowedBy.delete(player);
  };
}

/**
 * v7.0.1 — the WATCHDOG. Runs on a timer, independent of every event: any
 * tracked player that is playing while its owner says it must be silent is
 * paused. It exists because three rounds of event-based guards still let
 * sound through on the user's phone — a timer cannot be bypassed by a race.
 * Returns how many players it had to silence (for tests / diagnostics).
 */
export function enforceAudioPolicy(): number {
  let silenced = 0;
  for (const p of Array.from(live)) {
    const allowed = allowedBy.get(p);
    if (!allowed) {
      continue;
    }
    try {
      if (p.playing && !allowed()) {
        p.pause();
        silenced += 1;
      }
    } catch {
      live.delete(p);
      allowedBy.delete(p);
    }
  }
  return silenced;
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
