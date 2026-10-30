import { View } from 'react-native';

/**
 * v2.1 — bottom scrim behind the feed info block (folder chip + filename).
 * A stepped gradient (no dependency): each of the 14 bands is slightly
 * darker, so light video frames cannot wash out the overlay text.
 */
export function BottomScrim({ height = 260 }: { height?: number }): React.JSX.Element {
  const steps = 14;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
      {Array.from({ length: steps }).map((_, i) => (
        <View
          key={i}
          style={{ flex: 1, backgroundColor: `rgba(0,0,0,${(0.6 * (i + 1)) / steps})` }}
        />
      ))}
    </View>
  );
}
