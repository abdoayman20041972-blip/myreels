import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/ui/Icon';
import { strings } from '@/ui/strings.ar';
import { brandViolet, colors, fonts, radius, spacing } from '@/ui/theme';

type PinKeypadProps = {
  /** Locked out or verifying: every key ignores touches. */
  disabled: boolean;
  /** The 4th digit is in: the check key lights up and accepts touches. */
  canConfirm: boolean;
  /** Nothing to erase: the backspace key ignores touches. */
  deleteDisabled: boolean;
  onDigit: (d: string) => void;
  onDelete: () => void;
  onConfirm: () => void;
};

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * The one PIN keypad: the lock screen (AppLockGate) and the settings PIN
 * sheet (PinPadSheet) render the same keys.
 *
 * Every key registers on press-IN, not on release: onPress waits for the
 * finger to lift without the touch having moved or been taken over, and a
 * slight drift (or a parent claiming the move) silently CANCELLED the tap —
 * the «الأرقام لا تستجيب» report. A real keypad answers at touch-down.
 * hitSlop 8 widens each 80dp key halfway across the 16dp gaps.
 */
export function PinKeypad({
  disabled,
  canConfirm,
  deleteDisabled,
  onDigit,
  onDelete,
  onConfirm,
}: PinKeypadProps): React.JSX.Element {
  return (
    <View style={styles.keypad}>
      {DIGITS.map((d) => (
        <Pressable
          key={d}
          style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
          onPressIn={() => onDigit(d)}
          disabled={disabled}
          hitSlop={8}
          accessibilityLabel={d}
        >
          <Text style={styles.keyText}>{d}</Text>
        </Pressable>
      ))}
      <Pressable
        style={({ pressed }) => [
          styles.key,
          canConfirm ? styles.keyConfirm : styles.keyGhost,
          pressed && styles.keyPressed,
        ]}
        onPressIn={onConfirm}
        disabled={!canConfirm}
        hitSlop={8}
        accessibilityLabel={strings.appPinUnlock}
        accessibilityRole="button"
      >
        <Icon
          name="checkmark"
          size={26}
          color={canConfirm ? colors.onInk : colors.textSecondary}
        />
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
        onPressIn={() => onDigit('0')}
        disabled={disabled}
        hitSlop={8}
        accessibilityLabel="0"
      >
        <Text style={styles.keyText}>0</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
        onPressIn={onDelete}
        disabled={disabled || deleteDisabled}
        hitSlop={8}
        accessibilityLabel={strings.appPinDeleteDigit}
      >
        <Icon name="backspace-outline" size={26} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 276,
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.xs,
    // v7.0.1 — the user wants 1 on the RIGHT (3-2-1 across): RTL on purpose.
    direction: 'rtl',
  },
  key: {
    width: 80,
    height: 80,
    borderRadius: radius.pill,
    // Light identity: plain numerals, no circles around the keys.
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyPressed: {
    backgroundColor: colors.washPressed,
    transform: [{ scale: 0.94 }],
  },
  keyConfirm: {
    // v6.7 — the ACTIVE confirm key wears the brand violet (the one
    // activation color), matching every switch track and primary CTA.
    backgroundColor: brandViolet,
    borderColor: brandViolet,
  },
  keyGhost: {
    backgroundColor: 'transparent',
  },
  keyText: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 26,
    // v6.8.2 — digits center optically under every family.
    includeFontPadding: false,
  },
});
