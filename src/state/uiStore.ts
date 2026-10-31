import { create } from 'zustand';

/**
 * UI-only state: clean mode, open sheet, toast, share overlay, and the
 * hidden-folder session unlock (v2.1, memory only).
 */
export type SheetName = 'comments' | 'speed' | 'more' | null;

type Toast = { id: number; message: string };

type UiState = {
  cleanMode: boolean;
  activeSheet: SheetName;
  sheetVideoId: string | null;
  toast: Toast | null;
  shareBusy: boolean;
  /** v2.1: the hidden folder is unlocked for this session (until the app
   *  goes to background or the hidden screen is left). Memory only. */
  hiddenUnlocked: boolean;
  /** v2.3.2: a link download is in flight (analyze→fetch). While true, the
   *  app lock must NOT engage on app resume — grabbing a link means hopping
   *  to another app and back, and a fingerprint prompt on every hop is exactly
   *  what the user asked us to remove. Memory only. */
  downloadActive: boolean;
  /** v3.0: a SYSTEM dialog is on screen (Android 13+ delete/export confirm).
   *  The app counts as "backgrounded" while it shows, so without this flag
   *  the lock would re-engage the moment the dialog closes — demanding a
   *  fingerprint after every bulk move/delete. Memory only. */
  systemDialogActive: boolean;
  /** v3.0: grace window armed when a system dialog closes — the trailing
   *  AppState 'active' event arrives a moment AFTER the dialog's promise
   *  resolves, so the flag alone is not enough. Memory only. */
  lockSuppressedUntil: number;

  toggleCleanMode: () => void;
  setCleanMode: (on: boolean) => void;
  openSheet: (sheet: Exclude<SheetName, null>, videoId?: string | null) => void;
  closeSheet: () => void;
  showToast: (message: string) => void;
  hideToast: () => void;
  setShareBusy: (busy: boolean) => void;
  setHiddenUnlocked: (unlocked: boolean) => void;
  setDownloadActive: (active: boolean) => void;
  setSystemDialogActive: (active: boolean) => void;
};

let toastCounter = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  cleanMode: false,
  activeSheet: null,
  sheetVideoId: null,
  toast: null,
  shareBusy: false,
  hiddenUnlocked: false,
  downloadActive: false,
  systemDialogActive: false,
  lockSuppressedUntil: 0,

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

  setDownloadActive: (active) => set({ downloadActive: active }),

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

export const uiStore = {
  getState: useUiStore.getState,
  setState: useUiStore.setState,
};
