import { toError } from '@/domain/toError';
import { appendErrorLog } from '@/ui/errorLog';

/**
 * The last link of every bulk / private-move promise chain.
 *
 * The store methods behind these chains mostly map failures onto outcome
 * values, but a few paths (an openDatabase() outage, a repo throw inside a
 * method without an outer catch) still reject. Without this handler the
 * rejection was unhandled AND the screen kept its busy overlay up forever
 * (setBulkBusy(false) lived only in the .then), with no toast at all.
 * One guard: log the error for the diagnostics file, then run the screen's
 * reset (busy off, selection out, failure toast).
 */
export function guardBulkFailure(where: string, onFailure: () => void): (error: unknown) => void {
  return (error) => {
    const err = toError(error);
    appendErrorLog({
      message: `[bulk:${where}] ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    onFailure();
  };
}
