/**
 * v5.7 — fetchTextWithTimeout: the abort timer must stay armed THROUGH the
 * body read. fetchWithTimeout disarms the moment headers arrive, so a server
 * that answers and then stalls made the following res.text() hang forever —
 * one dead cobalt resolution could wedge a queue slot for good (and a user
 * cancel could not reach it). These tests pin the new contract.
 */

import { fetchTextWithTimeout } from '../services/net';

type FakeFetchController = {
  headersValue: { status: number; ok: boolean; headers: Record<string, string> };
  body: () => Promise<string>;
  onAbort: (() => void) | null;
};

function installFetch(overrides: Partial<FakeFetchController> = {}): FakeFetchController {
  const state: FakeFetchController = {
    headersValue: { status: 200, ok: true, headers: { 'content-type': 'application/json' } },
    body: async () => '{"ok":true}',
    onAbort: null,
    ...overrides,
  };
  const spy = jest.fn(async (_url: string, init?: RequestInit) => {
    const controller = new AbortController();
    state.onAbort = () => controller.abort();
    if (init?.signal?.aborted) {
      throw new Error('Aborted');
    }
    init?.signal?.addEventListener('abort', () => state.onAbort?.());
    return new Response(
      // The body only resolves when the server feels like it.
      // Response bodies can't be stalled directly in JSDOM-ish envs, so the
      // text() call below is what we exercise — the fetch resolves headers.
      JSON.stringify({ stub: true }),
      { status: state.headersValue.status, headers: state.headersValue.headers },
    );
  });
  jest.spyOn(global, 'fetch').mockImplementation(spy as unknown as typeof fetch);
  return state;
}

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('fetchTextWithTimeout', () => {
  it('returns status/headers/text on the happy path', async () => {
    installFetch();
    const out = await fetchTextWithTimeout('https://ok.dev/api', 1000);
    expect(out.status).toBe(200);
    expect(out.ok).toBe(true);
    expect(out.headers.get('content-type')).toBe('application/json');
    expect(typeof out.text).toBe('string');
  });

  it('aborts when the BODY stalls past the timeout (headers arrived fine)', async () => {
    // Real-fetch semantics: headers resolve instantly, the body stream only
    // errors when the request's AbortSignal fires. With fetchWithTimeout's
    // OLD behavior (timer cleared once headers arrive) this read hung
    // FOREVER — the timer here must stay armed through the body read.
    jest.spyOn(global, 'fetch').mockImplementation(async (_url: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal ?? null;
      return {
        status: 200,
        ok: true,
        url: 'https://stall.dev/api',
        headers: new Headers({ 'content-type': 'application/json' }),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('body stalled out')));
            // and otherwise never settles
          }),
      } as unknown as Response;
    });

    await expect(fetchTextWithTimeout('https://stall.dev/api', 60)).rejects.toThrow(
      'body stalled out',
    );
  });

  it('an external signal aborts the body read', async () => {
    const external = new AbortController();
    jest.spyOn(global, 'fetch').mockImplementation(async () => ({
      status: 200,
      ok: true,
      url: 'https://ok.dev/api',
      headers: new Headers(),
      text: () =>
        new Promise<string>((_resolve, reject) => {
          external.signal.addEventListener('abort', () =>
            reject(new Error('Aborted by the user cancel')),
          );
        }),
    }) as unknown as Response);

    const pending = fetchTextWithTimeout('https://ok.dev/api', 60_000, external.signal);
    // Give the fetch a tick to start, then cancel like a queue item would.
    setTimeout(() => external.abort(), 10);
    await expect(pending).rejects.toThrow('Aborted by the user cancel');
  });
});
