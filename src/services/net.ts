/** v5.5 — refreshed from the stale Android 11 / Chrome 120 fingerprint
 *  (some CDNs started throttling old-looking clients); kept generic enough
 *  not to single the app out. */
export const UA = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

/**
 * `signal` (optional) lets a caller cancel the request from outside, e.g. a
 * user-cancelled download. `init` (v2.3) carries method/body/extra headers for
 * the cobalt POST; the UA header always stays unless explicitly overridden.
 */
export async function fetchWithTimeout(
  url: string,
  timeoutMs = 15_000,
  signal?: AbortSignal,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', onAbort);
  }
  try {
    return await fetch(url, {
      ...init,
      headers: { 'User-Agent': UA, ...(init?.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
