import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { VideoItem } from './VideoItem';
import { EndOfFeedCard, EmptyScopeCard } from './EndOfFeedCard';
import { useFeedStore } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { strings } from '@/ui/strings.ar';

/**
 * Vertical paging feed (plan 6.2):
 * - snapToInterval = item height (measured via onLayout; never assume window height),
 * - activeIndex set in onMomentumScrollEnd (not viewability),
 * - at most ~3 mounted items via windowSize 3 + batching knobs,
 * - frozen queue; EndOfFeedCard after the last item.
 */
const END_SENTINEL = '__end_of_feed__';

type FeedListProps = {
  emptyMessage: string;
  onBack: (() => void) | null;
};

/** Registry so FeedScreen can pause/resume the active player for sheets. */
export const feedPlayerRegistry: { current: Map<number, VideoPlayer> | null } = { current: null };

export function FeedList({ emptyMessage, onBack }: FeedListProps): React.JSX.Element {
  const queue = useFeedStore((s) => s.queue);
  const activeIndex = useFeedStore((s) => s.activeIndex);
  const seed = useFeedStore((s) => s.seed);
  const scrollEnabled = useFeedStore((s) => s.scrollEnabled);
  const scope = useFeedStore((s) => s.scope);
  const foldersMap = useLibraryStore((s) => s.folders);
  const videosMap = useLibraryStore((s) => s.videos);

  const [itemHeight, setItemHeight] = useState(0);
  const listRef = useRef<FlatList<string> | null>(null);
  const playersRef = useRef(new Map<number, VideoPlayer>());

  const registerPlayer = useCallback((index: number, player: VideoPlayer | null) => {
    if (player) {
      playersRef.current.set(index, player);
    } else {
      playersRef.current.delete(index);
    }
  }, []);

  // Expose the players map for sheet pause/resume control.
  useEffect(() => {
    feedPlayerRegistry.current = playersRef.current;
    return () => {
      if (feedPlayerRegistry.current === playersRef.current) {
        feedPlayerRegistry.current = null;
      }
    };
  }, []);

  // New seed (start over) -> jump back to the first item.
  useEffect(() => {
    if (itemHeight > 0 && listRef.current) {
      listRef.current.scrollToOffset({ offset: 0, animated: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const data = useMemo(() => (queue.length > 0 ? [...queue, END_SENTINEL] : []), [queue]);

  const sourceLabelFor = useCallback(
    (videoId: string): string | null => {
      if (scope === 'liked') {
        return strings.liked;
      }
      const video = videosMap.get(videoId);
      if (!video) {
        return null;
      }
      return foldersMap.get(video.folder_id)?.display_name ?? null;
    },
    [scope, foldersMap, videosMap],
  );

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (itemHeight <= 0) {
        return;
      }
      const index = Math.round(event.nativeEvent.contentOffset.y / itemHeight);
      const maxVideoIndex = Math.max(0, queue.length - 1);
      useFeedStore.getState().setActiveIndex(Math.min(index, maxVideoIndex));
    },
    [itemHeight, queue.length],
  );

  const handleSkip = useCallback(() => {
    const next = Math.min(useFeedStore.getState().activeIndex + 1, Math.max(0, queue.length - 1));
    useFeedStore.getState().setActiveIndex(next);
    if (itemHeight > 0) {
      listRef.current?.scrollToIndex({ index: next, animated: true });
    }
  }, [itemHeight, queue.length]);

  const renderItem = useCallback(
    ({ item, index }: { item: string; index: number }) => {
      if (item === END_SENTINEL) {
        return (
          <View style={{ height: itemHeight, width: '100%' }}>
            <EndOfFeedCard
              onStartOver={() => useFeedStore.getState().rebuild()}
              onBack={onBack ?? (() => {})}
            />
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
    [itemHeight, activeIndex, handleSkip, onBack, registerPlayer, sourceLabelFor],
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
        <EmptyScopeCard message={emptyMessage} />
      </View>
    );
  }

  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        if (h > 0 && h !== itemHeight) {
          setItemHeight(h);
        }
      }}
    >
      {itemHeight > 0 ? (
        <FlatList
          ref={listRef}
          data={data}
          keyExtractor={(item) => (item === END_SENTINEL ? END_SENTINEL : item)}
          renderItem={renderItem}
          getItemLayout={getItemLayout}
          pagingEnabled
          snapToInterval={itemHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          removeClippedSubviews
          showsVerticalScrollIndicator={false}
          scrollEnabled={scrollEnabled}
          onMomentumScrollEnd={onMomentumScrollEnd}
          initialScrollIndex={Math.min(useFeedStore.getState().activeIndex, data.length - 1)}
          style={{ backgroundColor: '#000000' }}
          extraData={activeIndex}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({
              offset: info.index * itemHeight,
              animated: false,
            });
          }}
        />
      ) : null}
    </View>
  );
}
