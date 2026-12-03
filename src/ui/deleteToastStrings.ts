import type { DeleteToastStrings } from '../domain/deleteToast';
import { strings } from './strings.ar';

/** The Arabic copy the delete toasts use (see domain/deleteToast). */
export const deleteToastStrings: DeleteToastStrings = {
  done: strings.deleteDoneToast,
  denied: strings.deleteDeniedToast,
  failed: strings.deleteFailedToast,
  partial: strings.deletePartialToast,
};
