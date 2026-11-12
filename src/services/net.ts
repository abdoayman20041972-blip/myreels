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

/** What callers of `fetchTextWithTimeout` actually need from a response. */
export type TextResponse = {
  status: number;
  ok: boolean;
  url: string;
  headers: Headers;
  text: string;
};

/**
 * v5.7 — fetch + FULL-BODY read under one timeout. `fetchWithTimeout` disarms
 * its timer the moment the HEADERS arrive, so a server that answers and then
 * stalls the body made the following `res.text()` hang forever — one dead
 * resolution could wedge a queue slot for good (and a user cancel could not
 * reach it). Here the abort timer stays armed until the body is fully read:
 * a stall aborts the underlying fetch and rejects.
 */
export async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 15_000,
  signal?: AbortSignal,
  init?: RequestInit,
): Promise<TextResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', onAbort);
  }
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'User-Agent': UA, ...(init?.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    });
    // The timer stays armed THROUGH the body read — this is the fix.
    const text = await res.text();
    return { status: res.status, ok: res.ok, url: res.url || url, headers: res.headers, text };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
