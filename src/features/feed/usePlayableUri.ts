import { useEffect, useState } from 'react';
import type { VideoRow } from '@/data/types';
import { appendErrorLog } from '@/ui/errorLog';
import { privateFileExists } from '@/services/privateStore';
import {
  decryptVideoForPlayback,
  deletePlaybackFile,
  markPlaybackInUse,
} from '@/services/videoCrypto';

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
};

/**
 * Prompt 6 — what the player should open for a row.
 *  - plain row: its own uri, synchronously (the old path, untouched);
 *  - encrypted row: nothing until this item is the ACTIVE one and the app is
 *    unlocked, then a decrypted temp copy. The temp copy is deleted when the
 *    item stops being active, the video changes, or the item unmounts.
 */
export function usePlayableUri(
  video: VideoRow | null,
  isActive: boolean,
  locked: boolean,
): Playable {
  const encrypted = video?.is_encrypted === 1;
  const encUri = encrypted ? (video?.uri ?? null) : null;
  const videoId = video?.id ?? null;
  const [state, setState] = useState<Playable>({ uri: null, phase: 'idle', progress: 0 });

  useEffect(() => {
    if (!encUri || !videoId || !isActive || locked) {
      setState((s) =>
        s.uri == null && s.phase === 'idle' ? s : { uri: null, phase: 'idle', progress: 0 },
      );
      return;
    }
    let cancelled = false;
    let produced: string | null = null;
    setState({ uri: null, phase: 'decrypting', progress: 0 });
    void decryptVideoForPlayback(encUri, videoId, {
      shouldCancel: () => cancelled,
      onProgress: (done, total) => {
        if (!cancelled && total > 0) {
          setState((s) => (s.phase === 'decrypting' ? { ...s, progress: done / total } : s));
        }
      },
    }).then((res) => {
      if (res.ok) {
        produced = res.uri;
        if (cancelled) {
          deletePlaybackFile(produced);
          return;
        }
        markPlaybackInUse(res.uri);
        setState({ uri: res.uri, phase: 'ready', progress: 1 });
      } else if (!cancelled && res.reason !== 'cancelled') {
        appendErrorLog({
          message: `[playback] decrypt failed: reason=${res.reason} message=${res.message ?? '-'} exists=${privateFileExists(encUri)}`,
          at: Date.now(),
        });
        setState({
          uri: null,
          phase: 'error',
          progress: 0,
          lost: !privateFileExists(encUri),
          detail: `decrypt: ${res.reason}${res.message ? ` — ${res.message}` : ''}`,
        });
      }
    });
    return () => {
      cancelled = true;
      deletePlaybackFile(produced);
    };
  }, [encUri, videoId, isActive, locked]);

  if (!encrypted) {
    return { uri: video?.uri ?? null, phase: 'plain', progress: 1 };
  }
  return state;
}
