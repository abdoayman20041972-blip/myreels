/**
 * L13 (review) — the toast after a delete says what really happened.
 *
 * The bulk screens used to print the size of the SELECTION next to "done",
 * even when some videos were skipped or could not be moved to the trash and
 * stayed on the device. The count now comes from the delete's own result.
 * Pure: the caller passes the strings.
 */
export type DeleteToastResult = {
  outcome: 'ok' | 'denied' | 'error';
  deleted: number;
  total: number;
};

export type DeleteToastStrings = {
  done: string;
  denied: string;
  failed: string;
  /** Uses %1 (deleted) and %2 (asked for). */
  partial: string;
};

export function deleteToastText(result: DeleteToastResult, s: DeleteToastStrings): string {
  if (result.outcome === 'denied') {
    return s.denied;
  }
  if (result.deleted <= 0) {
    return s.failed;
  }
  if (result.outcome === 'error' || result.deleted < result.total) {
    return s.partial.replace('%1', String(result.deleted)).replace('%2', String(result.total));
  }
  return result.deleted > 1 ? `${s.done} (${result.deleted})` : s.done;
}
