import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import {
  isPageAligned,
  SWIPE_COMMIT_FRACTION,
  SWIPE_RELEASE_FRACTION,
  swipeProgress,
} from '@/domain/pageAligned';
import { clampPageIndex } from '@/domain/pagerClamp';
import { LegacyFlatList as RNGHFlatList } from 'react-native-gesture-handler';
import type { VideoPlayer } from 'expo-video';
import type { PlayerRegistry } from './types';
import { VideoItem } from './VideoItem';
import { EndOfFeedCard, EmptyScopeCard } from './EndOfFeedCard';
import { PowerGestureLayer } from './PowerGestureLayer';
import { useSettingsStore } from '@/state/settingsStore';
import { useFeedStore, useFeedStoreInstance } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { useUiStore } from '@/state/uiStore';
import { feedLayout } from '@/ui/theme';
import { windowIndices } from '@/domain/decryptWindow';
import { getPlaybackBounds, subscribePlaybackConfig } from '@/services/playbackWindow';
import { folderDisplayName } from '@/domain/folderOverrides';
import { useFolderOverridesStore } from '@/state/folderOverridesStore';
import { newWindowOwner, setWindow } from '@/services/playbackWindow';

/**
 * Vertical paging feed (plan 6.2):
 * - snapToInterval = item height (measured via onLayout; never assume window height),
 * - activeIndex set in onMomentumScrollEnd (not viewability),
 * - at most ~3 mounted items via windowSize = feedLayout.maxMountedPlayers
 *   (lower the constant to 2 on weak devices),
 * - frozen queue; EndOfFeedCard after the last item.
 *
 * v3.6 — the pager is RNGH's LegacyFlatList. It used to WAIT for the power
 * layer's edge drag (waitFor); v8.1.1 removed the edge brightness/volume
 * control, so nothing waits any more. The wrapper itself stays: swapping the
 * pager out is a separate change with its own scroll behaviour to test.
 */
const END_SENTINEL = '__end_of_feed__';

/** 8.0.0 — how long after a drag ends (with no momentum starting) the swipe
 * mute is undone anyway. */
const SWIPE_MUTE_GUARD_MS = 400;

// PlayerRegistry lives in ./types (type-only consumers must not import the
// list module); re-exported here for the existing call sites.
export type { PlayerRegistry } from './types';

type FeedListProps = {
  emptyMessage: string;
  onBack: (() => void) | null;
  /** Screen-local player registry (sheet pause/resume + focus pause/resume). */
  players: PlayerRegistry;
  /** v6.10.x (V-08) — identity-guarded unregister (see VideoItem). */
  registerPlayer: (
    index: number,
    player: VideoPlayer | null,
    expected?: VideoPlayer | null,
  ) => void;
  /** v6.0 — pull-to-refresh state + handler (library rescan + queue rebuild). */
  refreshing: boolean;
  onRefresh: () => void;
  /** v6.0 — optional action on the empty-state card (home: rescan). */
  emptyAction?: { label: string; onPress: () => void } | null;
};

export function FeedList({
  emptyMessage,
  onBack,
  players,
  registerPlayer,
  refreshing,
  onRefresh,
  emptyAction = null,
}: FeedListProps): React.JSX.Element {
  const store = useFeedStoreInstance();
  const queue = useFeedStore((s) => s.queue);
  const activeIndex = useFeedStore((s) => s.activeIndex);
  const seed = useFeedStore((s) => s.seed);
  const feedScrollEnabled = useFeedStore((s) => s.scrollEnabled);
  // 8.0.1 — the touch lock freezes the pager too (swipes used to scroll through the lock).
  const touchLocked = useUiStore((s) => s.touchLocked);
  const scrollEnabled = feedScrollEnabled && !touchLocked;
  const foldersMap = useLibraryStore((s) => s.folders);
  // 8.2.0 — the user's device-folder names follow into the feed's folder chip.
  const folderNames = useFolderOverridesStore((s) => s.names);
  const videosMap = useLibraryStore((s) => s.videos);

  const screenFocused = useFeedStore((s) => s.screenFocused);
  // Decrypt window: the current video plus the configured neighbours (8.3.0:
  // 0/1 by default, user-selectable in Settings); an unfocused feed releases
  // its window. The bounds are live, so a new preset applies without a relaunch.
  const [bounds, setBounds] = useState(getPlaybackBounds);
  useEffect(() => subscribePlaybackConfig(() => setBounds(getPlaybackBounds())), []);
  const windowOwner = useRef(0);
  if (windowOwner.current === 0) {
    windowOwner.current = newWindowOwner();
  }
  useEffect(() => {
    const items: { id: string; encUri: string }[] = [];
    if (screenFocused) {
      for (const i of windowIndices(queue.length, activeIndex, bounds)) {
        const row = videosMap.get(queue[i]);
        if (row && row.is_encrypted === 1 && row.uri) {
          items.push({ id: row.id, encUri: row.uri });
        }
      }
    }
    setWindow(windowOwner.current, items);
  }, [queue, activeIndex, videosMap, screenFocused, bounds]);
  useEffect(() => {
    const owner = windowOwner.current;
    return () => setWindow(owner, []);
  }, []);

  const [itemHeight, setItemHeight] = useState(0);
  const listRef = useRef<RNGHFlatList<string> | null>(null);

  // New seed (start over) -> jump back to the first item.
  useEffect(() => {
    if (itemHeight > 0 && listRef.current) {
      listRef.current.scrollToOffset({ offset: 0, animated: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  // v6.10.x (V-04) — queue-shrink scroll sync: deleting or hiding the LAST
  // item slides the END_SENTINEL into the current offset while
  // removeFromQueue pulls activeIndex back — without this re-sync the pager
  // kept showing the EndOfFeedCard while the PREVIOUS video played audibly
  // behind it. animated:false both avoids a visible flash (mid-list deletes
  // land on the same offset anyway) and skips onMomentumScrollEnd noise.
  const prevQueueLenRef = useRef(queue.length);
  useEffect(() => {
    const prevLen = prevQueueLenRef.current;
    prevQueueLenRef.current = queue.length;
    if (itemHeight > 0 && queue.length > 0 && queue.length < prevLen) {
      const target = store.getState().activeIndex;
      listRef.current?.scrollToOffset({ offset: target * itemHeight, animated: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.length]);

  const data = useMemo(() => (queue.length > 0 ? [...queue, END_SENTINEL] : []), [queue]);

  const sourceLabelFor = useCallback(
    (videoId: string): string | null => {
      // v2.1: the label now means "which folder this video is from" — the
      // REAL folder display name, also inside the liked feed.
      const video = videosMap.get(videoId);
      if (!video) {
        return null;
      }
      const folder = foldersMap.get(video.folder_id);
      return folder ? folderDisplayName(folder.id, folder.display_name, folderNames) : null;
    },
    [foldersMap, videosMap, folderNames],
  );

  // Page the current drag started on (null for programmatic scrolls, which
  // are never clamped). One page per swipe: a hard fling may not pass it.
  const dragStartRef = useRef<number | null>(null);
  // 8.0.0 — swipe mute. The player muted once a swipe commits (8.1.3: not at
  // drag start), and the timer that restores it when a drag ends WITHOUT a momentum phase (a slow release, a
  // pull-to-refresh at the top, a drag the system cancels).
  const swipeMutedRef = useRef<{ player: { muted: boolean }; index: number } | null>(null);
  // 8.1.3 — the page the current swipe started on and whether the finger is down.
  const swipeArmedRef = useRef<{ index: number; down: boolean } | null>(null);
  const swipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSwipeTimer = useCallback(() => {
    if (swipeTimerRef.current != null) {
      clearTimeout(swipeTimerRef.current);
      swipeTimerRef.current = null;
    }
  }, []);
  const restoreSwipeMute = useCallback(() => {
    clearSwipeTimer();
    const held = swipeMutedRef.current;
    swipeMutedRef.current = null;
    swipeArmedRef.current = null;
    // E1 — the player may have been released (window recycle, feed switch)
    // while a drag or the guard timer was pending: only write to a player the
    // registry still holds at the same slot, and never let a native error
    // escape.
    if (held && players.get(held.index) === held.player) {
      try {
        held.player.muted = useSettingsStore.getState().muted;
      } catch (e) {
        console.warn('swipe mute restore failed', e);
      }
    }
  }, [clearSwipeTimer, players]);
  useEffect(() => restoreSwipeMute, [restoreSwipeMute]);

  // 8.1.3 — the swipe mute is armed at drag start but only APPLIED once the
  // drag has travelled SWIPE_COMMIT_FRACTION of a page (a flick covers that in
  // a frame or two of momentum). A small drag that returns to the same video
  // never touches the sound; a real swipe still silences the outgoing video
  // well before the page settles, so it cannot bleed into the next one.

  const onScrollBeginDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (itemHeight > 0) {
        const page = Math.round(event.nativeEvent.contentOffset.y / itemHeight);
        dragStartRef.current = page;
        // Muse low 2 (400e94f review) — a drag the system cancelled while
        // muted left swipeMutedRef stale: the next drag re-armed but the
        // apply branch needs !held, so the outgoing video never muted. A
        // fresh drag first restores whatever the last one left.
        restoreSwipeMute();
        swipeArmedRef.current = { index: page, down: true };
      }
    },
    [itemHeight, restoreSwipeMute],
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const armed = swipeArmedRef.current;
      if (!armed || itemHeight <= 0) {
        return;
      }
      const y = event.nativeEvent.contentOffset.y;
      if (y < 0) {
        // Pull-to-refresh overscroll at the top never changes the video.
        return;
      }
      const progress = swipeProgress(y, armed.index, itemHeight);
      const held = swipeMutedRef.current;
      if (!held && progress >= SWIPE_COMMIT_FRACTION) {
        const outgoing = players.get(armed.index);
        if (outgoing) {
          try {
            outgoing.muted = true;
            swipeMutedRef.current = { player: outgoing, index: armed.index };
          } catch (e) {
            console.warn('swipe mute failed', e);
          }
        }
      } else if (held && armed.down && progress < SWIPE_RELEASE_FRACTION) {
        // Finger still down and back near the start: not a swipe after all.
        // Take the mute back but stay armed for the rest of this drag.
        // Muse low 1 (400e94f review) — same registry guard as
        // restoreSwipeMute: the player may have been recycled mid-drag.
        swipeMutedRef.current = null;
        if (players.get(held.index) === held.player) {
          try {
            held.player.muted = useSettingsStore.getState().muted;
          } catch (e) {
            console.warn('swipe mute restore failed', e);
          }
        }
      }
    },
    [itemHeight, players],
  );

  // A page-aligned drag end gets no momentum event: undo the mute now. Any
  // other drag end waits briefly for momentum to begin; if none does, the
  // timer restores the mute (stuck-mute guard).
  const onScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (swipeArmedRef.current) {
        swipeArmedRef.current.down = false;
      }
      if (isPageAligned(event.nativeEvent.contentOffset.y, itemHeight)) {
        restoreSwipeMute();
        return;
      }
      clearSwipeTimer();
      swipeTimerRef.current = setTimeout(restoreSwipeMute, SWIPE_MUTE_GUARD_MS);
    },
    [itemHeight, restoreSwipeMute, clearSwipeTimer],
  );

  const onMomentumScrollBegin = useCallback(() => {
    clearSwipeTimer();
  }, [clearSwipeTimer]);

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (itemHeight <= 0) {
        return;
      }
      let index = Math.round(event.nativeEvent.contentOffset.y / itemHeight);
      // 8.0.0 — undo the swipe mute. A newly active video re-applies the
      // setting itself on activation; this covers swiping back to the same
      // page. The outgoing player stays paused, and is re-set when reactivated.
      const settled = players.get(index);
      if (swipeMutedRef.current && swipeMutedRef.current.player !== settled) {
        // The page changed: leave the outgoing player muted (it is about to
        // be paused; activation re-applies the setting if it comes back).
        clearSwipeTimer();
        swipeMutedRef.current = null;
      }
      restoreSwipeMute();
      if (settled) {
        try {
          settled.muted = useSettingsStore.getState().muted;
        } catch (e) {
          console.warn('swipe mute restore failed', e);
        }
      }
      const start = dragStartRef.current;
      dragStartRef.current = null;
      if (start != null) {
        const clamped = clampPageIndex(start, index, queue.length);
        if (clamped !== index) {
          // A fling carried it past the neighbouring page: bring it back.
          index = clamped;
          listRef.current?.scrollToOffset({ offset: clamped * itemHeight, animated: true });
        }
      }
      const maxVideoIndex = Math.max(0, queue.length - 1);
      store.getState().setActiveIndex(Math.min(index, maxVideoIndex));
    },
    [itemHeight, players, queue.length, store, restoreSwipeMute, clearSwipeTimer],
  );

  // Come back to the feed (tab refocus) or a new page height: snap to the
  // active page. The list can be left mid-scroll while its tab is detached
  // (no momentum-end ever fires), and a changed height strands the old
  // offset between two pages.
  useEffect(() => {
    if (itemHeight > 0 && screenFocused && queue.length > 0) {
      const target = Math.min(store.getState().activeIndex, queue.length - 1);
      listRef.current?.scrollToOffset({ offset: target * itemHeight, animated: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenFocused, itemHeight]);

  const handleSkip = useCallback(() => {
    const next = Math.min(store.getState().activeIndex + 1, Math.max(0, queue.length - 1));
    store.getState().setActiveIndex(next);
    if (itemHeight > 0) {
      listRef.current?.scrollToIndex({ index: next, animated: true });
    }
  }, [itemHeight, queue.length, store]);

  const renderItem = useCallback(
    ({ item, index }: { item: string; index: number }) => {
      if (item === END_SENTINEL) {
        return (
          <View
            style={{ height: itemHeight, width: '100%' }}
            pointerEvents={touchLocked ? 'none' : 'auto'}
          >
            {/* v5.6 — onBack stays null on the home tab: the card then hides
                its back button instead of rendering a dead control. */}
            <EndOfFeedCard onStartOver={() => store.getState().rebuild()} onBack={onBack} />
          </View>
        );
      }
      return (
        <VideoItem
          videoId={item}
          index={index}
          isActive={index === activeIndex}
          itemHeight={itemHeight}
          sourceLabel={sourceLabelFor(item)}
          onSkip={handleSkip}
          registerPlayer={registerPlayer}
        />
      );
    },
    [
      itemHeight,
      activeIndex,
      handleSkip,
      onBack,
      registerPlayer,
      sourceLabelFor,
      store,
      touchLocked,
    ],
  );

  const getItemLayout = useCallback(
    (_data: ArrayLike<string> | null | undefined, index: number) => ({
      length: itemHeight,
      offset: itemHeight * index,
      index,
    }),
    [itemHeight],
  );

  if (queue.length === 0) {
    return (
      <View style={{ flex: 1 }} onLayout={(e) => setItemHeight(e.nativeEvent.layout.height)}>
        <EmptyScopeCard
          message={emptyMessage}
          actionLabel={emptyAction?.label}
          onAction={emptyAction?.onPress}
        />
      </View>
    );
  }

  return (
    <View
      style={{ flex: 1 }}
      testID="feed-list-root"
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (h > 0 && h !== itemHeight) {
          setItemHeight(h);
        }
      }}
    >
      {itemHeight > 0 ? (
        <PowerGestureLayer players={players}>
          <RNGHFlatList
            ref={listRef}
            data={data}
            keyExtractor={(item) => (item === END_SENTINEL ? END_SENTINEL : item)}
            renderItem={renderItem}
            getItemLayout={getItemLayout}
            pagingEnabled
            snapToInterval={itemHeight}
            snapToAlignment="start"
            decelerationRate="fast"
            disableIntervalMomentum
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={feedLayout.maxMountedPlayers}
            removeClippedSubviews
            showsVerticalScrollIndicator={false}
            scrollEnabled={scrollEnabled}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor="#FFFFFF"
                colors={['#FFFFFF']}
                progressBackgroundColor="#1C1C22"
                progressViewOffset={12}
              />
            }
            onScroll={onScroll}
            scrollEventThrottle={16}
            onScrollBeginDrag={onScrollBeginDrag}
            onScrollEndDrag={onScrollEndDrag}
            onMomentumScrollBegin={onMomentumScrollBegin}
            onMomentumScrollEnd={onMomentumScrollEnd}
            initialScrollIndex={Math.min(store.getState().activeIndex, data.length - 1)}
            style={{ backgroundColor: '#000000' }}
            extraData={activeIndex}
            onScrollToIndexFailed={(info) => {
              listRef.current?.scrollToOffset({
                offset: info.index * itemHeight,
                animated: false,
              });
            }}
          />
        </PowerGestureLayer>
      ) : null}
    </View>
  );
}
