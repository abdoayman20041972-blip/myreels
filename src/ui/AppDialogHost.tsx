import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { currentDialog, resolveDialog, subscribeDialog, type DialogRequest } from '@/ui/appDialog';
import { colors, fonts, fontSizes, radius, softShadow, spacing } from '@/ui/theme';

/** Mount once in the root layout. Opens a fresh Modal per dialog so it sits
 *  above any bottom sheet that is already open. */
export function AppDialogHost(): React.JSX.Element | null {
  const [req, setReq] = useState<DialogRequest | null>(currentDialog());
  useEffect(() => {
    setReq(currentDialog());
    return subscribeDialog(() => setReq(currentDialog()));
  }, []);
  if (!req) {
    return null;
  }
  const cancel = req.buttons.find((b) => b.style === 'cancel') ?? null;
  return (
    <Modal transparent animationType="fade" visible statusBarTranslucent onRequestClose={() => resolveDialog(req.id, cancel)}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title}>{req.title}</Text>
          {req.message ? <Text style={styles.message}>{req.message}</Text> : null}
          <View style={styles.actions}>
            {req.buttons.map((b, i) => {
              const destructive = b.style === 'destructive';
              const isCancel = b.style === 'cancel';
              return (
                <Pressable
                  key={`${b.text}-${i}`}
                  style={[
                    styles.button,
                    destructive ? styles.buttonDanger : isCancel ? styles.buttonCancel : styles.buttonPrimary,
                  ]}
                  onPress={() => resolveDialog(req.id, b)}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.buttonText,
                      destructive ? styles.textOnDanger : isCancel ? styles.textCancel : styles.textOnInk,
                    ]}
                  >
                    {b.text}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.sheetBackdrop,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.sheet,
    padding: spacing.xl,
    gap: spacing.md,
    ...softShadow,
  },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: fontSizes.lg, includeFontPadding: false },
  message: { color: colors.textSecondary, fontFamily: fonts.regular, fontSize: fontSizes.md },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  button: { minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  buttonPrimary: { backgroundColor: colors.text },
  buttonCancel: { backgroundColor: colors.elevated },
  buttonDanger: { backgroundColor: colors.danger },
  buttonText: { fontFamily: fonts.bold, fontSize: fontSizes.md, includeFontPadding: false },
  textOnInk: { color: colors.onInk },
  textCancel: { color: colors.text },
  textOnDanger: { color: colors.onInk },
});
