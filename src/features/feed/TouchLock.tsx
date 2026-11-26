import { useEffect, useRef } from 'react';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { useUiStore } from '@/state/uiStore';
import { TOUCH_UNLOCK_HOLD_MS } from '@/domain/playerChrome';
import { hapticLight } from '@/ui/haptics';
import { playerColors as colors, fonts, fontSizes, overlay, spacing } from '@/ui/theme';

/**
 * Touch lock (prompt 2.2): a small floating button. Pressing it locks the
 * screen: an invisible layer swallows every touch (gestures, buttons, swipes),
 * while playback and sound carry on. Holding the lock button for two seconds
 * unlocks it, with a visible progress bar while you hold.
 */
export function TouchLock({ hidden }: { hidden: boolean }): React.JSX.Element | null {
  const insets = useSafeAreaInsets();
  const locked = useUiStore((s) => s.touchLocked);
  const progress = useRef(new Animated.Value(0)).current;

  // The system back key must not walk out of a locked screen.
  useEffect(() => {
    if (!locked) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [locked]);

  // Never leave the lock on when the feed goes away.
  useEffect(
    () => () => {
      useUiStore.getState().setTouchLocked(false);
    },
    [],
  );

  if (hidden && !locked) {
    return null;
  }

  const startHold = (): void => {
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: TOUCH_UNLOCK_HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
  };
  const cancelHold = (): void => {
    progress.stopAnimation();
    progress.setValue(0);
  };

  return (
    <>
      {locked ? (
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents="auto"
          onStartShouldSetResponder={() => true}
        />
      ) : null}
      <View style={[styles.wrap, { top: insets.top + spacing.lg }]} pointerEvents="box-none">
        {locked ? (
          <Pressable
            style={styles.button}
            delayLongPress={TOUCH_UNLOCK_HOLD_MS}
            onPressIn={startHold}
            onPressOut={cancelHold}
            onLongPress={() => {
              cancelHold();
              hapticLight();
              useUiStore.getState().setTouchLocked(false);
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.a11yTouchUnlock}
          >
            <Icon name="lock-closed" size={20} color={colors.text} />
          </Pressable>
        ) : (
          <Pressable
            style={styles.button}
            onPress={() => {
              hapticLight();
              useUiStore.getState().setTouchLocked(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={strings.a11yTouchLock}
          >
            <Icon name="lock-open-outline" size={20} color={colors.text} />
          </Pressable>
        )}
        {locked ? (
          <View style={styles.hintBox}>
            <Text style={styles.hint}>{strings.touchLockedHint}</Text>
            <View style={styles.track}>
              <Animated.View
                style={[
                  styles.fill,
                  {
                    width: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0%', '100%'],
                    }),
                  },
                ]}
              />
            </View>
          </View>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    // Physical top-LEFT: the mute button owns the physical top-right, and
    // `start` resolves to the right edge under RTL (the lock covered it), and
    // a plain `left` is ALSO flipped to the right by React Native's RTL
    // left/right swap. So: a full-width row (symmetric, swap-proof) with
    // direction 'ltr', and the button aligned to the start of that LTR row,
    // exactly how TopBar pins the mute button to the physical right.
    left: 0,
    right: 0,
    paddingHorizontal: spacing.lg,
    direction: 'ltr',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: overlay.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: overlay.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintBox: { width: 110, gap: 4 },
  hint: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    includeFontPadding: false,
    textShadowColor: overlay.shadowText,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  track: { height: 4, borderRadius: 999, backgroundColor: overlay.ringSoft, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.accent },
});
