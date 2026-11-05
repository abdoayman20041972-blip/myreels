import type { NoVideoReason } from '../domain/videoUrl';
import { strings } from './strings.ar';

/**
 * Maps a no-video reason to its user-facing Arabic sentence. Shared by the
 * single-link flow (DownloadGroup) and the download queue store (v5.1).
 */
export function noVideoMessage(reason: NoVideoReason): string {
  switch (reason) {
    case 'stream':
      return strings.downloadNoVideoStreamToast;
    case 'embed':
      return strings.downloadNoVideoEmbedToast;
    case 'hls-encrypted':
      return strings.downloadNoVideoHlsEncryptedToast;
    case 'hls-live':
      return strings.downloadNoVideoHlsLiveToast;
    case 'hls-separate-audio':
      return strings.downloadNoVideoHlsAudioToast;
    case 'hls-unsupported':
      return strings.downloadNoVideoHlsUnsupportedToast;
    case 'cobalt-unreachable':
      return strings.downloadNoVideoCobaltUnreachableToast;
    case 'cobalt-invalid':
      return strings.downloadNoVideoCobaltInvalidToast;
    case 'cobalt-auth':
      return strings.downloadNoVideoCobaltAuthToast;
    case 'cobalt-turnstile':
      return strings.downloadNoVideoCobaltTurnstileToast;
    case 'cobalt-unsupported':
      return strings.downloadNoVideoCobaltUnsupportedToast;
    case 'cobalt-private':
      return strings.downloadNoVideoCobaltPrivateToast;
    case 'cobalt-busy':
      return strings.downloadNoVideoCobaltBusyToast;
    case 'cobalt-local-down':
      return strings.downloadNoVideoCobaltLocalDownToast;
    case 'cobalt-no-video':
      return strings.downloadNoVideoCobaltNoVideoToast;
    default:
      return strings.downloadNoVideoUnknownToast;
  }
}
