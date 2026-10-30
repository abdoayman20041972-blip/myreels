export const UA = 'Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';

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
