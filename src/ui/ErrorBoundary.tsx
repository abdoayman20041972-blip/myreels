import { Component, type ErrorInfo, type PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, fontSizes, spacing } from './theme';
import { strings } from './strings.ar';
import { appendErrorLog, formatCapturedError, shareErrorLog, type StampedError } from './errorLog';

type Props = PropsWithChildren<{
  onReset?: () => void;
}>;

type State = {
  hasError: boolean;
  details: string | null;
  /** 8.1.2 — the raw trace is collapsed until the small details tap. */
  showDetails: boolean;
};

/**
 * Root error boundary (plan 7): recovers instead of crashing.
 *
 * 8.1.2 — the copy is its own, not the player's: it used to say «تعذر تشغيل
 * هذا الفيديو» + «جارٍ التهيئة…» (the video error card's words) for every
 * error in the tree, and the second line never finished. It now says what
 * happened (an unexpected error), what to do (close and reopen), and what to
 * send if it repeats.
 *
 * It still captures the actual error (message + stack + component stack) and
 * appends it to a shareable log file. Reason: release-only render errors on a
 * physical device cannot be reproduced in Jest (native layer is mocked there),
 * so the boundary itself must surface the evidence. The raw trace sits behind
 * a small details tap now instead of filling the screen.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, details: null, showDetails: false };

  static getDerivedStateFromError(): State {
    return { hasError: true, details: null, showDetails: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // A class lifecycle method (never render scope) — stamping here is fine.
    const entry: StampedError = {
      message: `${error?.name ?? 'Error'}: ${error?.message ?? '(no message)'}`,
      stack: error?.stack ?? undefined,
      componentStack: info?.componentStack ?? undefined,
      at: Date.now(),
    };
    appendErrorLog(entry);
    this.setState({ details: formatCapturedError(entry) });
    if (__DEV__) {
      console.error('[MyReels] Uncaught error:', error, info.componentStack);
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, details: null, showDetails: false });
    this.props.onReset?.();
  };

  private toggleDetails = (): void => {
    this.setState((s) => ({ showDetails: !s.showDetails }));
  };

  private handleShare = (): void => {
    void shareErrorLog();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <Text style={styles.title}>{strings.errorUnexpectedTitle}</Text>
        <Text style={styles.body}>{strings.errorUnexpectedBody}</Text>
        <Pressable style={styles.button} onPress={this.handleReset} hitSlop={8}>
          <Text style={styles.buttonText}>{strings.retry}</Text>
        </Pressable>
        {this.state.details ? (
          <Pressable onPress={this.toggleDetails} hitSlop={8} accessibilityRole="button">
            <Text style={styles.detailsToggle}>
              {this.state.showDetails ? strings.errorDetailsHide : strings.errorDetailsShow}
            </Text>
          </Pressable>
        ) : null}
        {this.state.details && this.state.showDetails ? (
          <>
            <Text style={styles.detailsLabel}>{strings.errorDetails}</Text>
            <ScrollView style={styles.detailsScroll} contentContainerStyle={styles.detailsContent}>
              <Text selectable style={styles.detailsText}>
                {this.state.details}
              </Text>
            </ScrollView>
            <Pressable style={styles.shareButton} onPress={this.handleShare} hitSlop={8}>
              <Text style={styles.shareButtonText}>{strings.sendErrorLog}</Text>
            </Pressable>
          </>
        ) : null}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: fontSizes.xl,
    textAlign: 'center',
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  button: {
    backgroundColor: colors.elevated,
    borderRadius: 12,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.md,
  },
  detailsToggle: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textDecorationLine: 'underline',
    paddingVertical: spacing.sm,
  },
  detailsLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.xs,
    marginTop: spacing.md,
  },
  detailsScroll: {
    width: '100%',
    maxHeight: 320,
    backgroundColor: colors.surface,
    borderRadius: 8,
  },
  detailsContent: {
    padding: spacing.md,
  },
  detailsText: {
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 11,
    // v6.8.2 — pinned 15 → relative 1.4× the font size.
    lineHeight: 11 * 1.4,
  },
  shareButton: {
    backgroundColor: colors.elevated,
    borderRadius: 12,
    paddingHorizontal: spacing.xl,
    minHeight: 44,
    justifyContent: 'center',
  },
  shareButtonText: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
  },
});
