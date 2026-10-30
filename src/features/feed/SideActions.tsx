import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { colors, fonts, hitTarget, iconSize, spacing, feedLayout } from '@/ui/theme';
import { hapticLight } from '@/ui/haptics';

/**
 * Right side action column (ALWAYS on the physical right edge, bottom-aligned,
 * 20dp gap per plan 6.2) — Like, Comments (+count), Share, Fullscreen
 * (landscape videos only), Clean mode, More.
 */
type SideActionsProps = {
  liked: boolean;
  commentCount: number;
  onLike: () => void;
  onComments: () => void;
  onShare: () => void;
  onCleanMode: () => void;
  onMore: () => void;
  /** Enter native fullscreen (Phase 3). Null/omitted hides the action —
   * portrait videos already fill the screen, so only landscape items pass it. */
  onFullscreen?: (() => void) | null;
};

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
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.35, duration: 90, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
  }, [liked, scale]);

  return (
    <View style={styles.column}>
      <Pressable
        onPress={() => {
          hapticLight();
          onLike();
        }}
        style={styles.button}
        accessibilityLabel={liked ? strings.a11yUnlikeButton : strings.a11yLikeButton}
      >
        <Animated.View style={{ transform: [{ scale }] }}>
          <Icon
            name={liked ? 'heart' : 'heart-outline'}
            size={iconSize}
            color={liked ? colors.accent : colors.text}
          />
        </Animated.View>
      </Pressable>

      <Pressable
        onPress={onComments}
        style={styles.button}
        accessibilityLabel={strings.a11yCommentsButton}
      >
        <Icon name="chatbubble-outline" size={iconSize} />
        {commentCount > 0 ? <Text style={styles.count}>{commentCount}</Text> : null}
      </Pressable>

      <Pressable
        onPress={onShare}
        style={styles.button}
        accessibilityLabel={strings.a11yShareButton}
      >
        <Icon name="arrow-redo-outline" size={iconSize} />
      </Pressable>

      {onFullscreen ? (
        <Pressable
          onPress={onFullscreen}
          style={styles.button}
          accessibilityLabel={strings.a11yFullscreenButton}
        >
          <Icon name="expand" size={iconSize} />
        </Pressable>
      ) : null}

      <Pressable
        onPress={onCleanMode}
        style={styles.button}
        accessibilityLabel={strings.a11yCleanModeButton}
      >
        <Icon name="eye-off-outline" size={iconSize} />
      </Pressable>

      <Pressable
        onPress={onMore}
        style={styles.button}
        accessibilityLabel={strings.a11yMoreButton}
      >
        <Icon name="ellipsis-vertical" size={iconSize} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  column: {
    position: 'absolute',
    right: spacing.sm,
    bottom: 120,
    gap: feedLayout.sideColumnGap, // plan 6.2: 20dp
    alignItems: 'center',
  },
  button: {
    width: hitTarget,
    height: hitTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: 12,
    marginTop: 2,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});
