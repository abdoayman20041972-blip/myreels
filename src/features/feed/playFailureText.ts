import type { PlayFailure } from '@/services/playbackWindow';
import { strings } from '@/ui/strings.ar';

/** The readable line for a decrypt failure on the error card; undefined when
 *  there is no specific cause (the technical detail is shown instead). */
export function playFailureText(failure: PlayFailure | undefined): string | undefined {
  if (!failure) {
    return undefined;
  }
  if (failure.kind === 'no-space') {
    const mb = Math.max(1, Math.ceil(failure.neededBytes / (1024 * 1024)));
    return strings.playNoSpace(mb);
  }
  return strings.playKeyUnavailable;
}
