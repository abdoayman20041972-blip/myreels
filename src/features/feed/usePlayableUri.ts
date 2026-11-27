import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { VideoRow } from '@/data/types';
import {
  demand,
  getWindowSnapshot,
  subscribeWindow,
  type PlayFailure,
} from '@/services/playbackWindow';

type PlayablePhase = 'plain' | 'idle' | 'decrypting' | 'ready' | 'error';

type Playable = {
  /** The uri the player may open; null while there is nothing to play yet. */
  uri: string | null;
  phase: PlayablePhase;
  /** 0..1 while decrypting. */
  progress: number;
  /** Error only: the encrypted file itself is gone from disk (not recoverable). */
  lost?: boolean;
  /** Error only: the short technical reason, shown on the error card. */
  detail?: string;
  /** Error only: a specific readable cause (no space, key unavailable). */
  failure?: PlayFailure;
  /** Re-demand the decrypt after an error (a failed entry resets and runs
   *  again); a no-op for plain rows and non-error phases. */
  retry: () => void;
};

/**
 * What the player should open for a row.
 *  - plain row: its own uri, synchronously (the old path, untouched);
 *  - encrypted row: the decrypted temp copy kept by the playback window
 *    (services/playbackWindow): the ACTIVE item demands its copy at once,
 *    the neighbours (2 before, 2 after) are decrypted in the background, so a
 *    swipe usually lands on a ready copy. Locked: nothing.
 */
export function usePlayableUri(
  video: VideoRow | null,
  isActive: boolean,
  locked: boolean,
): Playable {
  const encrypted = video?.is_encrypted === 1;
  const encUri = encrypted ? (video?.uri ?? null) : null;
  const videoId = video?.id ?? null;

  // Retry after a decrypt error: bumping the nonce re-runs the demand
  // effect, and demand() resets an error entry to 'queued' so the decrypt
  // runs again (the player-level retryPlayback cannot help — it would feed
  // the ENCRYPTED bytes to the player and fail again).
  const [retryNonce, setRetryNonce] = useState(0);
  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);

  useEffect(() => {
    if (!encUri || !videoId || !isActive || locked) {
      return;
    }
    return demand(videoId, encUri);
  }, [encUri, videoId, isActive, locked, retryNonce]);

  const subscribe = useCallback((cb: () => void) => subscribeWindow(videoId, cb), [videoId]);
  const snap = useSyncExternalStore(
    subscribe,
    () => getWindowSnapshot(videoId),
    () => getWindowSnapshot(videoId),
  );

  if (!encrypted) {
    return { uri: video?.uri ?? null, phase: 'plain', progress: 1, retry };
  }
  if (locked) {
    return { uri: null, phase: 'idle', progress: 0, retry };
  }
  return { ...snap, retry };
}
