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
 */
type SideActionsProps = {
  liked: boolean;
  commentCount: number;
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
}: {
  icon: IconName;
  label: string | null;
  onPress: () => void;
  a11yLabel: string;
}): React.JSX.Element {
  return (
    <Pressable onPress={onPress} style={styles.action} accessibilityLabel={a11yLabel}>
      <View style={styles.circle}>
        <Icon name={icon} size={26} />
      </View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </Pressable>
  );
}

export function SideActions({
  liked,
  commentCount,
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

  useEffect(() => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.35, duration: 90, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
  }, [liked, scale]);

  const likeLabel = liked ? strings.actionLiked : strings.actionLike;

  return (
    <View style={styles.column}>
      <Pressable
        onPress={() => {
          hapticLight();
          onLike();
        }}
        style={styles.action}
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
        {showLabels ? <Text style={styles.label}>{likeLabel}</Text> : null}
      </Pressable>

      <Pressable
        onPress={onComments}
        style={styles.action}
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
        {showLabels ? <Text style={styles.label}>{strings.actionComments}</Text> : null}
      </Pressable>

      <ActionButton
        icon="arrow-redo-outline"
        label={showLabels ? strings.actionShare : null}
        onPress={onShare}
        a11yLabel={strings.a11yShareButton}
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
    bottom: feedLayout.bottomBarClearance + 24,
    gap: 14,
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
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  label: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 11,
    marginTop: 4,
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
    lineHeight: 20,
    textAlign: 'center',
  },
});
