import { useEffect, useReducer, useRef, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useFacadeStore } from '@/state/facadeStore';
import { useUiStore } from '@/state/uiStore';
import { colors, fonts, fontSizes, radius, spacing } from './theme';
import { motionMs } from '@/ui/reduceMotion';

/**
 * Lightweight toast for non-blocking messages (plan 6.6).
 *
 * Deep-audit P1-2 — LAYERED MOUNTS. On Android every <Modal> (the base
 * Sheet, the vault viewer) renders in its OWN system window ABOVE the app
 * window, so a toast fired while such a Modal was open used to paint
 * BEHIND it — invisible to the user. ToastHost is therefore mounted in
 * more than one place (root layout + inside the Sheet modal + the vault
 * viewer), and only the TOPMOST mount — the one inside the frontmost
 * Modal — paints:
 *
 * - each mount registers itself (a rising id) on mount and unregisters on
 *   cleanup; the highest registered id is "topmost",
 * - registration changes notify every other mount so they re-render and
 *   yield/take over instantly (a tiny listener set — no store needed),
 * - the ROOT host paints while it is alone (first render, before effects),
 *   and takes back over the moment a modal host unmounts.
 */
const mountedHosts = new Set<number>();
const hostListeners = new Set<() => void>();
let hostSeq = 0;

function isTopmostHost(id: number): boolean {
  let max = 0;
  for (const other of mountedHosts) {
    if (other > max) {
      max = other;
    }
  }
  // No host registered yet (the very first render, before effects) — the
  // root host must paint; a modal host's first render computes against the
  // already-registered root and correctly yields until its effect runs.
  return max === 0 || max === id;
}

export function ToastHost(): React.JSX.Element | null {
  const toast = useUiStore((s) => s.toast);
  const facadeCovers = useFacadeStore((s) => s.active && !s.revealLock);
  const hideToast = useUiStore((s) => s.hideToast);
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hostId] = useState(() => ++hostSeq);
  const [, bumpHosts] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    mountedHosts.add(hostId);
    hostListeners.add(bumpHosts);
    hostListeners.forEach((listener) => listener());
    return () => {
      mountedHosts.delete(hostId);
      hostListeners.delete(bumpHosts);
      hostListeners.forEach((listener) => listener());
    };
  }, [hostId, bumpHosts]);

  const isTop = isTopmostHost(hostId);

  useEffect(() => {
    if (!toast || !isTop) {
      return;
    }
    opacity.setValue(0);
    Animated.timing(opacity, {
      toValue: 1,
      duration: motionMs(180),
      useNativeDriver: true,
    }).start();
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: motionMs(220),
        useNativeDriver: true,
      }).start(() => hideToast());
    }, 2000);
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [toast, isTop, opacity, hideToast]);

  if (!toast || !isTop || facadeCovers) {
    return null;
  }
  return (
    <Animated.View style={[styles.container, { opacity }]} pointerEvents="none">
      <Text style={styles.text}>{toast.message}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 120,
    alignSelf: 'center',
    backgroundColor: colors.elevated,
    borderRadius: radius.card,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    maxWidth: '86%',
    elevation: 6,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.semiBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
});
