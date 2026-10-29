import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { VideoPlayer } from 'expo-video';
import { VideoItem } from './VideoItem';
import { EndOfFeedCard, EmptyScopeCard } from './EndOfFeedCard';
import { useFeedStore, useFeedStoreInstance } from '@/state/feedStore';
import { useLibraryStore } from '@/state/libraryStore';
import { feedLayout } from '@/ui/theme';
import { strings } from '@/ui/strings.ar';

/**
 * Vertical paging feed (plan 6.2):
 * - snapToInterval = item height (measured via onLayout; never assume window height),
 * - activeIndex set in onMomentumScrollEnd (not viewability),
 * - at most ~3 mounted items via windowSize = feedLayout.maxMountedPlayers
 *   (lower the constant to 2 on weak devices),
 * - frozen queue; EndOfFeedCard after the last item.
 */
const END_SENTINEL = '__end_of_feed__';

/** Players of the mounted items, keyed by queue index. Owned by FeedScreen. */
export type PlayerRegistry = Map<number, VideoPlayer>;

type FeedListProps = {
  emptyMessage: string;
  onBack: (() => void) | null;
  /** Screen-local player registry (sheet pause/resume + focus pause/resume). */
  players: PlayerRegistry;
  registerPlayer: (index: number, player: VideoPlayer | null) => void;
};

export function FeedList({
  emptyMessage,
  onBack,
  players,
  registerPlayer,
}: FeedListProps): React.JSX.Element {
  const store = useFeedStoreInstance();
  const queue = useFeedStore((s) => s.queue);
  const activeIndex = useFeedStore((s) => s.activeIndex);
  const seed = useFeedStore((s) => s.seed);
  const scrollEnabled = useFeedStore((s) => s.scrollEnabled);
  const scope = useFeedStore((s) => s.scope);
  const foldersMap = useLibraryStore((s) => s.folders);
  const videosMap = useLibraryStore((s) => s.videos);

  const [itemHeight, setItemHeight] = useState(0);
  const listRef = useRef<FlatList<string> | null>(null);
  void players; // registry is mutated imperatively by VideoItem/FeedScreen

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
      store.getState().setActiveIndex(Math.min(index, maxVideoIndex));
    },
    [itemHeight, queue.length, store],
  );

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
          <View style={{ height: itemHeight, width: '100%' }}>
            <EndOfFeedCard
              onStartOver={() => store.getState().rebuild()}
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
    [itemHeight, activeIndex, handleSkip, onBack, registerPlayer, sourceLabelFor, store],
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
          windowSize={feedLayout.maxMountedPlayers}
          removeClippedSubviews
          showsVerticalScrollIndicator={false}
          scrollEnabled={scrollEnabled}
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
      ) : null}
    </View>
  );
}
