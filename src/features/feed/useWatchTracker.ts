import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { useLibraryStore } from '@/state/libraryStore';
import { isCountableDelta } from '@/domain/seenRules';

/**
 * Watch tracker (plan 5.4). Adds watch-time deltas ONLY when:
 * the video is active, status is playing, app is foreground, and
 * 0 < delta <= 1500 ms. Persists every 5 s of accumulated time and on
 * pause / leaving the item / app background.
 */
const PERSIST_INTERVAL_MS = 5000;

export function useWatchTracker(
  videoId: string | null,
  player: VideoPlayer | null,
  isActive: boolean,
): void {
  const accumulatedRef = useRef(0);

  useEffect(() => {
    if (!player || !videoId || !isActive) {
      return;
    }

    let lastTime = player.currentTime;
    let isPlaying = player.playing;
    // v2.4: private rows can be created without a duration (metadata probe
    // failed) — the live player knows it, so back-fill it exactly once.
    let durationBackfilled = player.duration > 0 && useLibraryStore.getState().videos.get(videoId)?.duration_ms !== 0;

    const flush = (): void => {
      const buffered = accumulatedRef.current;
      accumulatedRef.current = 0;
      if (buffered > 0) {
        void useLibraryStore.getState().addWatchTime(videoId, buffered);
      }
    };

    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      if (!durationBackfilled && player.duration > 0) {
        durationBackfilled = true;
        if (useLibraryStore.getState().videos.get(videoId)?.duration_ms === 0) {
          void useLibraryStore
            .getState()
            .backfillDuration(videoId, Math.round(player.duration * 1000));
        }
      }
      const deltaMs = Math.round((currentTime - lastTime) * 1000);
      lastTime = currentTime;
      if (!isPlaying || AppState.currentState !== 'active') {
        return;
      }
      if (!isCountableDelta(deltaMs)) {
        return;
      }
      accumulatedRef.current += deltaMs;
      if (accumulatedRef.current >= PERSIST_INTERVAL_MS) {
        flush();
      }
    });

    const playingSub = player.addListener('playingChange', ({ isPlaying: playing }) => {
      isPlaying = playing;
      if (!playing) {
        flush();
      }
    });

    const appSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        flush();
      }
    });

    return () => {
      flush();
      timeSub.remove();
      playingSub.remove();
      appSub.remove();
    };
  }, [player, videoId, isActive]);
}
