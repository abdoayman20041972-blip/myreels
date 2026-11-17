import { View } from 'react-native';

/**
 * v2.1 — bottom scrim behind the feed info block (folder chip + filename).
 * A stepped gradient (no dependency): each band is slightly darker, so
 * light video frames cannot wash out the overlay text.
 *
 * v6.7 — DESIGN-SYSTEM SCRIM PASS (the "bright footage" complaint): the
 * bottom scrim grew taller (320dp) and deeper (0.66 base) so the side-action
 * rail's upper buttons and their labels keep contrast too, and a mirrored
 * TopScrim now shades the mute/speed chips under the status bar. Both stay
 * dependency-free stepped bands — 16 steps read as a smooth ramp at feed
 * scale.
 */
export function BottomScrim({ height = 320 }: { height?: number }): React.JSX.Element {
  const steps = 16;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}>
      {Array.from({ length: steps }).map((_, i) => (
        <View
          key={i}
          style={{ flex: 1, backgroundColor: `rgba(0,0,0,${(0.66 * (i + 1)) / steps})` }}
        />
      ))}
    </View>
  );
}

/**
 * v6.7 — the mirrored top scrim: darkest right under the status bar (where
 * the mute + speed chips float) and fading to nothing below them, so white
 * glyphs survive bright skies without dimming the whole frame. Rendered
 * under the TopBar, above the video surface.
 */
export function TopScrim({ height = 150 }: { height?: number }): React.JSX.Element {
  const steps = 10;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}>
      {Array.from({ length: steps }).map((_, i) => (
        <View
          key={i}
          style={{ flex: 1, backgroundColor: `rgba(0,0,0,${(0.55 * (steps - i)) / steps})` }}
        />
      ))}
    </View>
  );
}
