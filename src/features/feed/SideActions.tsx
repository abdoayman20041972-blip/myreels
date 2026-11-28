import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { speedLabel } from '@/domain/playerChrome';
import { strings } from '@/ui/strings.ar';
import { useAccent } from '@/ui/useAccent';
import { playerColors as colors, fonts, feedLayout, overlay, spacing } from '@/ui/theme';
import { hapticLight } from '@/ui/haptics';
import { motionMs, motionSpring } from '@/ui/reduceMotion';

/**
 * Side action column (v2.1 redesign): every action is a 44dp translucent
 * circle with the icon and, BELOW it, a small label (semiBold 11 with
 * a text shadow). Labels are controlled by the showActionLabels setting.
 *
 * The column sits on the END side above the progress bar — the same physical
 * side as the like/share column today under the RTL layout.
 *
 * v2.2 — `bottomOffset` raises the whole column so its LAST action (المزيد)
 * meets the folder-name chip row at the bottom (like Instagram, where the
 * action column ends at the caption area). VideoItem measures the info
 * block and passes the exact offset.
 *
 * v2.2 — labels are one-line, centered under their icon: the label box is
 * wider than the 64dp column (actionsLabelWidth) so «إخفاء الواجهة» no
 * longer wraps into two staggered lines — it stays exactly under the eye.
 *
 * v6.8 — RAIL DISCIPLINE: (1) with the fullscreen action mounted the column
 * runs SIX buttons — the vertical gap drops 14→8 for that tall variant so
 * the rail stops reaching toward mid-screen; (2) every circle gains a
 * hairline border (matching the TopBar chips), so the glyphs read as framed
 * BUTTONS instead of blending into bright footage like watermarks.
 *
 * v6.10.x (تقرير المرحلة 4، V-01) — LABEL + BADGE SURVIVAL:
 * - the comment count badge moved OUT of the clipped circle into a
 *   `circleWrap` sleeve — the circle's `overflow: 'hidden'` used to cut the
 *   badge's outer edge (the "99+" pill lost its rim on the far side);
 * - labels cap font scaling at 1.1× and drop to 10px in the six-button
 *   variant, so an Android fontScale of 1.3 no longer clips
 *   «ملء الشاشة» into "- الشاشة";
 * - the whole rail compacts (44→40dp circles, 23dp glyphs) when the
 *   fullscreen button is mounted, keeping the six-button column below the
 *   horizontal video's mid-screen band. The Pressable keeps its 48dp
 *   minHeight, so the touch targets never shrink.
 */
type SideActionsProps = {
  liked: boolean;
  commentCount: number;
  /** Distance from the item bottom to the column's bottom edge (dp). */
  bottomOffset: number;
  onLike: () => void;
  onComments: () => void;
  onShare: () => void;
  onCleanMode: () => void;
  onMore: () => void;
  /** Effective playback rate and the tap-to-cycle handler (design phase 2). */
  speed: number;
  onSpeed: () => void;
  /** Enter native fullscreen. Null/omitted hides the action — portrait
   * videos already fill the screen, so only landscape items pass it. */
  onFullscreen?: (() => void) | null;
  /** 8.0.1 — touch lock: every button is dead except the hide (clean mode) one. */
  locked?: boolean;
};

function ActionButton({
  icon,
  label,
  onPress,
  a11yLabel,
  flipX,
  compact = false,
  disabled = false,
}: {
  icon: IconName;
  label: string | null;
  onPress: () => void;
  a11yLabel: string;
  /** v6.8.2 — mirrors directional glyphs (share) under RTL. */
  flipX?: boolean;
  /** v6.10.x (V-01) — the six-button (fullscreen) variant's compact circle. */
  compact?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={styles.action}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
    >
      <View style={[styles.circle, compact && styles.circleCompact]}>
        <Icon name={icon} size={compact ? 23 : 26} color={colors.text} flipX={flipX} />
      </View>
      {label ? (
        <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.label}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function SideActions({
  liked,
  commentCount,
  bottomOffset,
  onLike,
  onComments,
  onShare,
  onCleanMode,
  onMore,
  speed,
  onSpeed,
  onFullscreen,
  locked = false,
}: SideActionsProps): React.JSX.Element {
  // Phase 2: icon-only column — the labels setting no longer shows text here.
  const showLabels = false;
  const accent = useAccent();
  const scale = useRef(new Animated.Value(1)).current;
  // v6.8 — the 6-button variant (fullscreen mounted for landscape videos)
  // tightens its rhythm so the column never stretches toward mid-screen.
  // v6.10.x (V-01) — it also compacts every circle (44→40dp) so the tall
  // rail stays clear of a landscape video's mid-screen band.
  const compact = onFullscreen != null;
  const columnGap = compact ? 8 : 14;
  const glyphSize = compact ? 23 : 26;

  // The pop belongs to a LIKE TOGGLE only: on mount (every feed item mounts
  // one as the pager scrolls) prevLiked.current === liked, so nothing plays.
  const prevLiked = useRef(liked);
  useEffect(() => {
    if (prevLiked.current === liked) {
      return;
    }
    prevLiked.current = liked;
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.35, duration: motionMs(90), useNativeDriver: true }),
      motionSpring(scale, 1, 4),
    ]).start();
  }, [liked, scale]);

  const likeLabel = liked ? strings.actionLiked : strings.actionLike;

  return (
    <View style={[styles.column, { bottom: bottomOffset, gap: columnGap }]}>
      <Pressable
        disabled={locked}
        onPress={() => {
          hapticLight();
          onLike();
        }}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={liked ? strings.a11yUnlikeButton : strings.a11yLikeButton}
      >
        <View style={styles.circleWrap}>
          <View style={[styles.circle, compact && styles.circleCompact]}>
            <Animated.View style={{ transform: [{ scale }] }}>
              <Icon
                name={liked ? 'heart' : 'heart-outline'}
                size={glyphSize}
                color={liked ? accent : colors.text}
              />
            </Animated.View>
          </View>
        </View>
        {showLabels ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.label}>
            {likeLabel}
          </Text>
        ) : null}
      </Pressable>

      <Pressable
        disabled={locked}
        onPress={onComments}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={strings.a11yCommentsButton}
      >
        {/* v6.10.x (V-01) — the badge sits on the WRAP, not inside the
            circle: the circle's overflow:hidden clipped its outer rim. */}
        <View style={styles.circleWrap}>
          <View style={[styles.circle, compact && styles.circleCompact]}>
            <Icon name="chatbubble-outline" size={glyphSize} color={colors.text} />
          </View>
          {commentCount > 0 ? (
            <View style={[styles.countBadge, { backgroundColor: accent }]}>
              <Text allowFontScaling={false} style={styles.countText}>
                {commentCount > 99 ? '99+' : commentCount}
              </Text>
            </View>
          ) : null}
        </View>
        {showLabels ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={styles.label}>
            {strings.actionComments}
          </Text>
        ) : null}
      </Pressable>

      <ActionButton
        icon="arrow-redo-outline"
        label={showLabels ? strings.actionShare : null}
        onPress={onShare}
        disabled={locked}
        a11yLabel={strings.a11yShareButton}
        flipX
        compact={compact}
      />

      {onFullscreen ? (
        <ActionButton
          icon="expand"
          label={showLabels ? strings.actionFullscreen : null}
          onPress={onFullscreen}
          disabled={locked}
          a11yLabel={strings.a11yFullscreenButton}
          compact
        />
      ) : null}

      <ActionButton
        icon="eye-off-outline"
        label={showLabels ? strings.actionCleanMode : null}
        onPress={onCleanMode}
        a11yLabel={strings.a11yCleanModeButton}
        compact={compact}
      />

      <Pressable
        disabled={locked}
        onPress={() => {
          hapticLight();
          onSpeed();
        }}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={`${strings.a11ySpeedChip} ${speedLabel(speed)}`}
      >
        <View style={[styles.circle, compact && styles.circleCompact]}>
          <Text allowFontScaling={false} style={styles.speedText}>
            {speedLabel(speed)}
          </Text>
        </View>
      </Pressable>

      <ActionButton
        icon="ellipsis-vertical"
        label={showLabels ? strings.actionMore : null}
        onPress={onMore}
        disabled={locked}
        a11yLabel={strings.a11yMoreButton}
        compact={compact}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  column: {
    position: 'absolute',
    end: feedLayout.actionsEndInset,
    gap: 14, // overridden inline by the 6-button variant (v6.8)
    alignItems: 'center',
    width: feedLayout.actionsWidth,
  },
  action: {
    alignItems: 'center',
    minHeight: 48, // whole item is the touch target — survives the compact circle
  },
  /** v6.10.x (V-01) — an UNclipped sleeve the badge can overflow safely. */
  circleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    // v6.7 — 0.35 → 0.45: the rail's upper buttons sit above the bottom
    // scrim on bright footage; a deeper chip keeps the glyph readable there.
    backgroundColor: overlay.glass,
    // v6.8 — a light frame (same treatment as the TopBar chips): the glyph
    // reads as a tappable button, not a watermark floating on the video.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: overlay.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  /** v6.10.x (V-01) — the six-button variant's compact circle (40dp): the
   *  tall rail stays below a landscape video's mid-screen band. */
  circleCompact: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  speedText: {
    direction: 'ltr',
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
    includeFontPadding: false,
  },
  label: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    marginTop: 4,
    includeFontPadding: false,
    // Wider than the 64dp column: the centered box overflows it
    // symmetrically, so long labels stay on ONE line, exactly under the
    // icon, instead of wrapping into two staggered lines.
    width: feedLayout.actionsLabelWidth,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  countBadge: {
    position: 'absolute',
    bottom: -4,
    end: -10,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    color: colors.onAccent,
    fontFamily: fonts.bold,
    fontSize: 11,
    // v6.8.2 — a RELATIVE line box (1.8× = 19.8dp) that fits the fixed
    // 20dp badge at any size (the natural box is 20.6 — the old
    // pinned 20 clipped it with font padding on).
    lineHeight: 11 * 1.8,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
