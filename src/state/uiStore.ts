import { create } from 'zustand';

/**
 * UI-only state: clean mode, open sheet, toast, share overlay.
 */
export type SheetName = 'comments' | 'speed' | 'more' | null;

type Toast = { id: number; message: string };

type UiState = {
  cleanMode: boolean;
  activeSheet: SheetName;
  sheetVideoId: string | null;
  toast: Toast | null;
  shareBusy: boolean;

  toggleCleanMode: () => void;
  setCleanMode: (on: boolean) => void;
  openSheet: (sheet: Exclude<SheetName, null>, videoId?: string | null) => void;
  closeSheet: () => void;
  showToast: (message: string) => void;
  hideToast: () => void;
  setShareBusy: (busy: boolean) => void;
};

let toastCounter = 0;

export const useUiStore = create<UiState>()((set, get) => ({
  cleanMode: false,
  activeSheet: null,
  sheetVideoId: null,
  toast: null,
  shareBusy: false,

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
}));

export const uiStore = {
  getState: useUiStore.getState,
  setState: useUiStore.setState,
};
