import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useSettingsStore } from '@/state/settingsStore';
import { useAccent } from '@/ui/useAccent';
import { colors, fonts, feedLayout, spacing } from '@/ui/theme';
import { hapticLight } from '@/ui/haptics';

/**
 * Side action column (v2.1 redesign): every action is a 44dp translucent
 * circle with the icon and, BELOW it, a small label (Cairo semiBold 11 with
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
  /** Enter native fullscreen. Null/omitted hides the action — portrait
   * videos already fill the screen, so only landscape items pass it. */
  onFullscreen?: (() => void) | null;
};

function ActionButton({
  icon,
  label,
  onPress,
  a11yLabel,
  flipX,
}: {
  icon: IconName;
  label: string | null;
  onPress: () => void;
  a11yLabel: string;
  /** v6.8.2 — mirrors directional glyphs (share) under RTL. */
  flipX?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      onPress={onPress}
      style={styles.action}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
    >
      <View style={styles.circle}>
        <Icon name={icon} size={26} flipX={flipX} />
      </View>
      {label ? (
        <Text numberOfLines={1} style={styles.label}>{label}</Text>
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
  onFullscreen,
}: SideActionsProps): React.JSX.Element {
  const showLabels = useSettingsStore((s) => s.showActionLabels);
  const accent = useAccent();
  const scale = useRef(new Animated.Value(1)).current;
  // v6.8 — the 6-button variant (fullscreen mounted for landscape videos)
  // tightens its rhythm so the column never stretches toward mid-screen.
  const columnGap = onFullscreen ? 8 : 14;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.35, duration: 90, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
  }, [liked, scale]);

  const likeLabel = liked ? strings.actionLiked : strings.actionLike;

  return (
    <View style={[styles.column, { bottom: bottomOffset, gap: columnGap }]}>
      <Pressable
        onPress={() => {
          hapticLight();
          onLike();
        }}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={liked ? strings.a11yUnlikeButton : strings.a11yLikeButton}
      >
        <View style={styles.circle}>
          <Animated.View style={{ transform: [{ scale }] }}>
            <Icon
              name={liked ? 'heart' : 'heart-outline'}
              size={26}
              color={liked ? accent : colors.text}
            />
          </Animated.View>
        </View>
        {showLabels ? <Text numberOfLines={1} style={styles.label}>{likeLabel}</Text> : null}
      </Pressable>

      <Pressable
        onPress={onComments}
        style={styles.action}
        accessibilityRole="button"
        accessibilityLabel={strings.a11yCommentsButton}
      >
        <View style={styles.circle}>
          <Icon name="chatbubble-outline" size={26} />
          {commentCount > 0 ? (
            <View style={[styles.countBadge, { backgroundColor: accent }]}>
              <Text style={styles.countText}>{commentCount > 99 ? '99+' : commentCount}</Text>
            </View>
          ) : null}
        </View>
        {showLabels ? (
          <Text numberOfLines={1} style={styles.label}>{strings.actionComments}</Text>
        ) : null}
      </Pressable>

      <ActionButton
        icon="arrow-redo-outline"
        label={showLabels ? strings.actionShare : null}
        onPress={onShare}
        a11yLabel={strings.a11yShareButton}
        flipX
      />

      {onFullscreen ? (
        <ActionButton
          icon="expand"
          label={showLabels ? strings.actionFullscreen : null}
          onPress={onFullscreen}
          a11yLabel={strings.a11yFullscreenButton}
        />
      ) : null}

      <ActionButton
        icon="eye-off-outline"
        label={showLabels ? strings.actionCleanMode : null}
        onPress={onCleanMode}
        a11yLabel={strings.a11yCleanModeButton}
      />

      <ActionButton
        icon="ellipsis-vertical"
        label={showLabels ? strings.actionMore : null}
        onPress={onMore}
        a11yLabel={strings.a11yMoreButton}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  column: {
    position: 'absolute',
    end: spacing.md,
    gap: 14, // overridden inline by the 6-button variant (v6.8)
    alignItems: 'center',
    width: feedLayout.actionsWidth,
  },
  action: {
    alignItems: 'center',
    minHeight: 48, // whole item is the touch target
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    // v6.7 — 0.35 → 0.45: the rail's upper buttons sit above the bottom
    // scrim on bright footage; a deeper chip keeps the glyph readable there.
    backgroundColor: 'rgba(0,0,0,0.45)',
    // v6.8 — a light frame (same treatment as the TopBar chips): the glyph
    // reads as a tappable button, not a watermark floating on the video.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.20)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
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
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 11,
    // v6.8.2 — a RELATIVE line box (1.8× = 19.8dp) that fits the fixed
    // 20dp badge under every family (Cairo's natural box is 20.6 — the old
    // pinned 20 clipped it with font padding on).
    lineHeight: 11 * 1.8,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
