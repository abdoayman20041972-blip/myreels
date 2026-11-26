import type { VideoPlayer } from 'expo-video';

/** Shared feed types. Lives apart from FeedList so a layer that only needs
 *  the TYPE (PowerGestureLayer) does not import the whole list module. */

/** Players of the mounted items, keyed by queue index. Owned by FeedScreen. */
export type PlayerRegistry = Map<number, VideoPlayer>;
