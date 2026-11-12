import { startLinkDownload } from '../services/downloader';
import { startParallelFileDownload } from '../services/parallelDownload';
import { fetchWithTimeout } from '../services/net';
import { loadServerHealth } from '../services/serverHealthStore';
import type { VideoCandidate } from '../domain/videoUrl';

/**
 * v5.2 — end-to-end server failover inside startLinkDownload.
 *
 * The network + transfer layers are mocked; the REAL resolution chain
 * (social-host detection → cobalt POST → response mapping) and the REAL
 * failover loop run. Scenarios:
 *  - server 1 resolves but its tunnel dies mid-transfer → server 2
 *    re-resolves and finishes («the first server fell? the second one
 *    continues»),
 *  - a CDN (redirect) transfer failure does NOT trigger a pointless
 *    re-route,
 *  - resolution-level failover (server 1 down, server 2 answers),
 *  - the seed path (a user-picked quality) gets the same failover,
 *  - carousels report all candidates through onResolved and download the
 *    first entry.
 */

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  makeDirectoryAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
  getInfoAsync: jest.fn(async () => ({ exists: true, size: 5_000_000 })),
  createDownloadResumable: jest.fn(() => ({
    downloadAsync: jest.fn(async () => null), // null → "HTTP unknown" failure
  })),
}));

jest.mock('../services/net', () => {
  const fetchWithTimeout = jest.fn();
  // v5.7 — the downloader resolves via fetchTextWithTimeout now; route it
  // through the SAME mock so every per-test server script keeps driving it.
  const fetchTextWithTimeout = jest.fn(
    async (url: string, timeoutMs: number, signal: AbortSignal, init: unknown) => {
      const res = (await fetchWithTimeout(url, timeoutMs, signal, init)) as {
        status?: number;
        ok?: boolean;
        url?: string;
        headers?: Headers;
        text: () => Promise<string>;
      } | null;
      const text = res ? await res.text() : '';
      return {
        status: res?.status ?? (res?.ok ? 200 : 0),
        ok: res?.ok ?? false,
        url: res?.url ?? url,
        headers: res?.headers ?? new Headers(),
        text,
      };
    },
  );
  return { UA: 'test-agent', fetchWithTimeout, fetchTextWithTimeout };
});

jest.mock('../services/parallelDownload', () => ({
  startParallelFileDownload: jest.fn(),
}));

jest.mock('../services/privateStore', () => ({
  moveIntoPrivate: jest.fn(async (_temp: string, name: string) => ({
    uri: `file:///private/${name}`,
    filename: name,
  })),
  probeDimensions: jest.fn(async () => ({ width: 1080, height: 1920 })),
  probeDurationMs: jest.fn(async () => 60_000),
  deletePrivateFile: jest.fn(async () => undefined),
}));

jest.mock('../state/libraryStore', () => ({
  useLibraryStore: {
    getState: () => ({ addDownloadedVideo: jest.fn(async () => undefined) }),
  },
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

jest.mock('../services/hlsDownload', () => ({
  downloadHlsToCache: jest.fn(),
}));

// v5.5 — the cross-download health store is mocked so the resolution chain
// stays hermetic: tests start from a clean "no cooldowns" state every time.
jest.mock('../services/serverHealthStore', () => ({
  loadServerHealth: jest.fn(async () => ({})),
  saveServerHealth: jest.fn(async () => undefined),
}));

const fetchMock = fetchWithTimeout as unknown as jest.Mock;
const parallelMock = startParallelFileDownload as unknown as jest.Mock;
const loadHealthMock = loadServerHealth as unknown as jest.Mock;

const S1 = 'http://s1.dev:9000';
const S2 = 'http://s2.dev:9000';
const IG = 'https://www.instagram.com/reel/xyz/';

function tunnelResponse(server: string, filename = 'reel.mp4'): string {
  return JSON.stringify({ status: 'tunnel', url: `${server}/tunnel/abc`, filename });
}

function pickerResponse(server: string): string {
  return JSON.stringify({
    status: 'picker',
    picker: [
      { type: 'video', url: `${server}/pick/1` },
      { type: 'video', url: `${server}/pick/2` },
      { type: 'video', url: `${server}/pick/3` },
    ],
  });
}

/** A transfer that succeeds through the parallel engine. */
function okTransfer(): { result: Promise<{ status: 'ok' }>; cancel: () => Promise<void> } {
  return { result: Promise.resolve({ status: 'ok' }), cancel: async () => {} };
}

/** A transfer that dies on BOTH the parallel engine and the fallback. */
function failedTransfer(): {
  result: Promise<{ status: 'failed'; error: Error }>;
  cancel: () => Promise<void>;
} {
  return {
    result: Promise.resolve({ status: 'failed', error: new Error('socket hang up') }),
    cancel: async () => {},
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  // clearAllMocks keeps implementations; the health map must start empty.
  loadHealthMock.mockReset();
  loadHealthMock.mockResolvedValue({});
});

describe('startLinkDownload — transfer failover (v5.2)', () => {
  it('finishes via server 2 when server 1 falls mid-transfer', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => tunnelResponse(url.startsWith(S1) ? S1 : S2),
    }));
    parallelMock
      .mockImplementationOnce(failedTransfer) // s1 tunnel dies
      .mockImplementationOnce(okTransfer); // s2 tunnel finishes

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') {
      return;
    }
    expect(outcome.filename).toContain('reel');
    // Both servers were asked to resolve (s1 first, then the failover to s2).
    const roots = fetchMock.mock.calls.map((c) => c[0]);
    expect(roots).toEqual([`${S1}/`, `${S2}/`]);
    // Both tunnels were attempted, in order.
    expect(parallelMock.mock.calls.map((c) => c[0])).toEqual([
      `${S1}/tunnel/abc`,
      `${S2}/tunnel/abc`,
    ]);
  });

  it('fails only after every live server fell mid-transfer', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => tunnelResponse(url.startsWith(S1) ? S1 : S2),
    }));
    parallelMock.mockImplementation(failedTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(parallelMock).toHaveBeenCalledTimes(2);
  });

  it('does NOT re-route when a CDN (redirect) transfer fails', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      // A redirect points straight at the platform CDN — the cobalt server
      // is not part of the transfer anymore.
      text: async () => JSON.stringify({ status: 'redirect', url: 'https://cdn.instagram.com/v.mp4' }),
    }));
    parallelMock.mockImplementation(failedTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    // One resolution pass only — switching servers cannot fix a CDN issue.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(parallelMock).toHaveBeenCalledTimes(1);
  });
});

describe('startLinkDownload — resolution failover (v5.0 kept)', () => {
  it('skips an unreachable server 1 and answers with server 2', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith(S1)) {
        throw new TypeError('Network request failed');
      }
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        text: async () => tunnelResponse(S2),
      };
    });
    parallelMock.mockImplementation(okTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    expect(parallelMock.mock.calls[0][0]).toBe(`${S2}/tunnel/abc`);
  });
});

describe('startLinkDownload — the full 3-server chain (v5.3)', () => {
  const S3 = 'http://s3.dev:9000';

  it('server 1 unreachable → server 2 falls mid-transfer → server 3 finishes', async () => {
    // Resolution: s1 is DOWN (nothing answers), s2 and s3 resolve in order.
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith(S1)) {
        throw new TypeError('Network request failed');
      }
      const root = String(url).startsWith(S2) ? S2 : S3;
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        text: async () => tunnelResponse(root),
      };
    });
    parallelMock
      .mockImplementationOnce(failedTransfer) // s2 tunnel dies mid-transfer
      .mockImplementationOnce(okTransfer); // s3 tunnel finishes

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }, { url: S3 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    // The chain was walked IN ORDER: s1 (resolve fail) → s2 (resolve ok,
    // transfer died) → s3 (resolve ok, transfer ok).
    const roots = fetchMock.mock.calls.map((c) => c[0]);
    expect(roots).toEqual([`${S1}/`, `${S2}/`, `${S3}/`]);
    expect(parallelMock.mock.calls.map((c) => c[0])).toEqual([
      `${S2}/tunnel/abc`,
      `${S3}/tunnel/abc`,
    ]);
  });

  it('fails only after ALL THREE servers fell mid-transfer', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const root = String(url).startsWith(S2) ? S2 : String(url).startsWith(S3) ? S3 : S1;
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        text: async () => tunnelResponse(root),
      };
    });
    parallelMock.mockImplementation(failedTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }, { url: S3 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('failed');
    // Every server resolved once and every tunnel was tried — the failover
    // covers the WHOLE chain before giving up.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(parallelMock).toHaveBeenCalledTimes(3);
    expect(parallelMock.mock.calls.map((c) => c[0])).toEqual([
      `${S1}/tunnel/abc`,
      `${S2}/tunnel/abc`,
      `${S3}/tunnel/abc`,
    ]);
  });
});

describe('startLinkDownload — seed + carousel', () => {
  it('gives a user-picked candidate the same mid-transfer failover', async () => {
    const picked: VideoCandidate = {
      url: `${S1}/tunnel/abc`,
      label: '1080p',
      height: 1080,
      kind: 'file',
      filename: 'reel.mp4',
    };
    fetchMock.mockImplementation(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => tunnelResponse(S2),
    }));
    parallelMock
      .mockImplementationOnce(failedTransfer) // the picked s1 tunnel dies
      .mockImplementationOnce(okTransfer); // s2 finishes

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }], {
      seedCandidate: { candidate: picked, viaServerUrl: S1 },
    });
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    // The seed pass skipped resolution; the retry re-resolved via s2.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${S2}/`);
  });

  it('reports a carousel through onResolved and downloads its first entry', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => pickerResponse(S1),
    }));
    parallelMock.mockImplementation(okTransfer);
    const onResolved = jest.fn();

    const handle = startLinkDownload(IG, [{ url: S1 }], { onResolved });
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    expect(onResolved).toHaveBeenCalledTimes(1);
    const info = onResolved.mock.calls[0][0];
    expect(info.viaServerUrl).toBe(S1);
    expect(info.candidates.map((c: VideoCandidate) => c.label)).toEqual(['فيديو 1', 'فيديو 2', 'فيديو 3']);
    expect(parallelMock.mock.calls[0][0]).toBe(`${S1}/pick/1`);
  });
});

describe('startLinkDownload — the circuit breaker (v5.5)', () => {
  it('skips a server whose cooldown is open and answers with the next one', async () => {
    const now = Date.now();
    loadHealthMock.mockResolvedValue({
      [S1]: { fails: 0, lastFailAt: now, openUntil: now + 60_000 },
    });
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => tunnelResponse(S2),
    }));
    parallelMock.mockImplementation(okTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    expect(outcome.status).toBe('ok');
    // S1 is on cooldown — it was never probed; the chain started at S2.
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`${S2}/`]);
    expect(parallelMock.mock.calls[0][0]).toBe(`${S2}/tunnel/abc`);
  });

  it('tries every server anyway when the WHOLE chain is on cooldown', async () => {
    const now = Date.now();
    loadHealthMock.mockResolvedValue({
      [S1]: { fails: 0, lastFailAt: now, openUntil: now + 60_000 },
      [S2]: { fails: 0, lastFailAt: now, openUntil: now + 60_000 },
    });
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      headers: { get: () => 'application/json' },
      text: async () => tunnelResponse(String(url).startsWith(S1) ? S1 : S2),
    }));
    parallelMock.mockImplementation(okTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);
    const outcome = await handle.result;

    // A cooldown optimizes probing, it never blocks a download: the chain
    // fell back to trying every server, and s1 (first in order) simply won.
    expect(outcome.status).toBe('ok');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`${S1}/`]);
    expect(parallelMock.mock.calls[0][0]).toBe(`${S1}/tunnel/abc`);
  });
});

describe('startLinkDownload — hedged resolution (v5.5)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('launches the next server in parallel after the hedge window', async () => {
    jest.useFakeTimers();
    // S1 accepts the connection and then goes silent — never answers.
    const s1Never = new Promise<unknown>(() => {});
    fetchMock.mockImplementation((url: string) => {
      if (String(url).startsWith(S1)) {
        return s1Never;
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        text: async () => tunnelResponse(S2),
      });
    });
    parallelMock.mockImplementation(okTransfer);

    const handle = startLinkDownload(IG, [{ url: S1 }, { url: S2 }]);

    // The chain starts at s1, which immediately goes quiet.
    await jest.advanceTimersByTimeAsync(10);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`${S1}/`]);

    // The hedge window elapses → s2 launches while s1 is still silent.
    await jest.advanceTimersByTimeAsync(5_000);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([`${S1}/`, `${S2}/`]);

    const outcome = await handle.result;
    expect(outcome.status).toBe('ok');
    if (outcome.status === 'ok') {
      expect(outcome.filename).toContain('reel');
    }
    // The transfer ran on s2's tunnel — the silent s1 lost the race.
    expect(parallelMock.mock.calls[0][0]).toBe(`${S2}/tunnel/abc`);
  });
});
