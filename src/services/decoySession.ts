import { useDecoyStore } from '../state/decoyStore';
import { useLibraryStore } from '../state/libraryStore';

/**
 * Prompt 5 — entering / leaving a decoy session.
 * Entering: the flag flips FIRST, then the library is rebuilt WITHOUT the
 * private rows, and only then may the lock screen go away (the caller awaits
 * this), so private content is never on screen for a frame.
 * Leaving (a real unlock): the flag drops and the full library comes back.
 */
export async function enterDecoySession(): Promise<void> {
  useDecoyStore.getState().setActive(true);
  await useLibraryStore.getState().hydrate();
  useDecoyStore.getState().bumpEpoch();
}

export async function leaveDecoySession(): Promise<void> {
  if (!useDecoyStore.getState().active) {
    return;
  }
  useDecoyStore.getState().setActive(false);
  await useLibraryStore.getState().hydrate();
  useDecoyStore.getState().bumpEpoch();
}
