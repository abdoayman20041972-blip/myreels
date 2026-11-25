import { create } from 'zustand';

/**
 * UI-only state: clean mode, open sheet, toast, share overlay, and the
 * hidden-folder session unlock (v2.1, memory only).
 */
type SheetName = 'comments' | 'speed' | 'more' | null;

type Toast = { id: number; message: string };

type UiState = {
  /** Design phase 2: the floating nav capsule is hidden by the player's 3s timer. */
  navHidden: boolean;
  /** Prompt 2.2: the player's touch lock is on (gestures and buttons off). */
  touchLocked: boolean;
  setTouchLocked: (locked: boolean) => void;
  setNavHidden: (hidden: boolean) => void;
  cleanMode: boolean;
  activeSheet: SheetName;
  sheetVideoId: string | null;
  toast: Toast | null;
  shareBusy: boolean;
  /** v2.1: the hidden folder is unlocked for this session (until the app
   *  goes to background or the hidden screen is left). Memory only. */
  hiddenUnlocked: boolean;
  /** v3.0: a SYSTEM dialog is on screen (Android 13+ delete/export confirm).
   *  The app counts as "backgrounded" while it shows, so without this flag
   *  the lock would re-engage the moment the dialog closes — demanding a
   *  fingerprint after every bulk move/delete. Memory only. */
  systemDialogActive: boolean;
  /** v3.0: grace window armed when a system dialog closes — the trailing
   *  AppState 'active' event arrives a moment AFTER the dialog's promise
   *  resolves, so the flag alone is not enough. Memory only. */
  lockSuppressedUntil: number;
  /** v6.0: timestamp of the last «press the Videos tab again to refresh»
   *  request. The home feed watches it and re-syncs + rebuilds on change.
   *  Memory only. */
  videosRefreshAt: number;
  /** v6.10: a PiP window is on screen. Set by the VideoView's
   *  onPictureInPictureStart/Stop events (mirrored from VideoItem) and
   *  optimistically by the manual pre-Android-12 entry right before it calls
   *  startPictureInPicture. There is exactly one system PiP window, so a
   *  global flag IS the truth; FeedScreen watches it to run the stop/resume
   *  policy (dismiss-with-X must silence the audio). Memory only. */
  pipActive: boolean;
  /** v7.0.4: the flag was CONFIRMED by the real native
   *  onPictureInPictureStart event. Only a confirmed flag is trusted
   *  indefinitely — an unconfirmed (optimistic) arm expires after
   *  PIP_UNCONFIRMED_EXPIRY_MS (see domain/audioGate.isPipLive); that expiry
   *  is what finally stops the audio when a manual PiP entry fails silently
   *  (OEM quirks where the window never appears and the promise never
   *  rejects). Memory only. */
  pipConfirmed: boolean;
  /** v7.0.4: Date.now() of the last arm — the expiry clock for unconfirmed
   *  arms (irrelevant once confirmed). Memory only. */
  pipSetAt: number;

  toggleCleanMode: () => void;
  setCleanMode: (on: boolean) => void;
  openSheet: (sheet: Exclude<SheetName, null>, videoId?: string | null) => void;
  closeSheet: () => void;
  showToast: (message: string) => void;
  hideToast: () => void;
  setShareBusy: (busy: boolean) => void;
  setHiddenUnlocked: (unlocked: boolean) => void;
  setSystemDialogActive: (active: boolean) => void;
  /** v6.0 — bumps videosRefreshAt (tab re-press refresh signal). */
  requestVideosRefresh: () => void;
  /** v6.10 — mirrors the PiP window state (see pipActive). v7.0.4: pass
   *  confirmed=true ONLY from the real onPictureInPictureStart event. */
  setPipActive: (on: boolean, confirmed?: boolean) => void;
};

let toastCounter = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  cleanMode: false,
  activeSheet: null,
  sheetVideoId: null,
  toast: null,
  shareBusy: false,
  hiddenUnlocked: false,
  systemDialogActive: false,
  lockSuppressedUntil: 0,
  videosRefreshAt: 0,
  pipActive: false,
  pipConfirmed: false,
  pipSetAt: 0,

  navHidden: false,
  touchLocked: false,
  setTouchLocked: (locked) => set({ touchLocked: locked }),
  setNavHidden: (hidden) => set({ navHidden: hidden }),
  toggleCleanMode: () => set({ cleanMode: !get().cleanMode }),
  setCleanMode: (on) => set({ cleanMode: on }),

  openSheet: (sheet, videoId = null) => set({ activeSheet: sheet, sheetVideoId: videoId }),
  closeSheet: () => set({ activeSheet: null, sheetVideoId: null }),

  showToast: (message) => {
    toastCounter += 1;
    set({ toast: { id: toastCounter, message } });
  },
  hideToast: () => set({ toast: null }),

  setShareBusy: (busy) => set({ shareBusy: busy }),

  setHiddenUnlocked: (unlocked) => set({ hiddenUnlocked: unlocked }),

  requestVideosRefresh: () => set({ videosRefreshAt: Date.now() }),

  setPipActive: (on, confirmed = false) => {
    const prev = get();
    if (!on) {
      // v7.0.4 — a clear wipes the confirmation and the clock too, so a
      // later arm starts a fresh expiry window.
      if (prev.pipActive) {
        set({ pipActive: false, pipConfirmed: false, pipSetAt: 0 });
      }
      return;
    }
    // v7.0.4 — a CONFIRMED flag is never downgraded by a stray optimistic
    // arm, and re-confirming an already-confirmed flag is a no-op (the
    // native start event fires for EVERY mounted VideoView).
    const nextConfirmed = confirmed || (prev.pipActive && prev.pipConfirmed);
    if (prev.pipActive && prev.pipConfirmed && nextConfirmed) {
      return;
    }
    set({ pipActive: true, pipConfirmed: nextConfirmed, pipSetAt: Date.now() });
  },

  // Clearing the flag arms the grace window: the AppState 'active' event that
  // follows a closing system dialog can land a tick after the dialog promise
  // resolves, and 2.5s comfortably covers that ordering.
  setSystemDialogActive: (active) =>
    set(
      active
        ? { systemDialogActive: true }
        : { systemDialogActive: false, lockSuppressedUntil: Date.now() + 2500 },
    ),
}));

/**
 * v3.0 — runs `fn` with the app-lock re-engagement suppressed. Wrap EVERY
 * call that can pop a system dialog (MediaLibrary delete confirm on Android
 * 13+, gallery export, …) so closing that dialog never triggers a fingerprint
 * prompt. The lock stays free to engage later on a REAL background stint.
 */
export async function withSystemDialogGuard<T>(fn: () => Promise<T>): Promise<T> {
  useUiStore.getState().setSystemDialogActive(true);
  try {
    return await fn();
  } finally {
    useUiStore.getState().setSystemDialogActive(false);
  }
}
