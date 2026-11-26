import { createContext, useContext, type Context } from 'react';
import * as SafeArea from 'react-native-safe-area-context';

type Insets = { top: number; bottom: number; left: number; right: number };

// Read from the context (not useSafeAreaInsets) so test suites that mock the
// package partially fall back to 0 instead of crashing.
const ctx: Context<Insets | null> =
  SafeArea.SafeAreaInsetsContext ?? createContext<Insets | null>(null);

/** The system navigation-bar inset under the screen bottom (0 when unknown). */
export function useBottomInset(): number {
  return useContext(ctx)?.bottom ?? 0;
}
