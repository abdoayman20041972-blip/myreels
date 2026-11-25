/**
 * In-app confirmation dialog (design phase 4): a drop-in for Alert.alert with
 * the same call shape, rendered by <AppDialogHost/> in the app's own style.
 * This file is the pure queue; no React.
 */
export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

export type DialogRequest = {
  id: number;
  title: string;
  message?: string;
  buttons: DialogButton[];
};

let seq = 0;
const queue: DialogRequest[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) {
    l();
  }
}

export function subscribeDialog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The request on screen now (the oldest one waiting), or null. */
export function currentDialog(): DialogRequest | null {
  return queue[0] ?? null;
}

/** Same signature as Alert.alert(title, message?, buttons?). */
export function appAlert(title: string, message?: string, buttons?: DialogButton[]): void {
  seq += 1;
  queue.push({
    id: seq,
    title,
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
  });
  emit();
}

/** Close the current dialog and run the chosen button's handler. */
export function resolveDialog(id: number, button: DialogButton | null): void {
  const idx = queue.findIndex((r) => r.id === id);
  if (idx < 0) {
    return;
  }
  queue.splice(idx, 1);
  emit();
  button?.onPress?.();
}

export function resetDialogsForTest(): void {
  queue.length = 0;
  emit();
}
