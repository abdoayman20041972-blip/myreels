import type { ReactNode } from 'react';
import { Redirect } from 'expo-router';
import { useDecoyStore } from '@/state/decoyStore';

/** Prompt 5: screens that must not exist in a decoy session bounce to the tabs. */
export function DecoyGuard({ children }: { children: ReactNode }): React.JSX.Element {
  const decoy = useDecoyStore((s) => s.active);
  if (decoy) {
    return <Redirect href="/(tabs)" />;
  }
  return <>{children}</>;
}
