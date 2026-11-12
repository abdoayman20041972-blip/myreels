/**
 * v5.5 — cross-download server health (the circuit breaker), PURE logic.
 *
 * v5.3 excluded a fallen server from the LATER passes of ONE download, but
 * the exclusion died with that download — a server that went down an hour
 * ago was re-probed (timeout after timeout) by every new link. This module
 * adds the missing memory: connectivity failures are counted ACROSS
 * downloads, and a server that fails HEALTH_FAILURE_THRESHOLD times in a
 * row is put on a cooldown that resolveViaServers respects.
 *
 * Only CONNECTIVITY reasons count (see isConnectivityReason in
 * cobaltServers): an auth error or a rate limit says nothing about the
 * server being reachable. A success clears the entry entirely.
 *
 * Persisted as JSON in the settings table (services/serverHealthStore).
 * The cooldown is an OPTIMIZATION, never a blocker — when the whole chain
 * is on cooldown the caller still tries every server it has.
 */

import type { CobaltServer } from './cobaltServers';

export type ServerHealthEntry = {
  /** Connectivity failures since the last success / cooldown (0..THRESHOLD-1). */
  fails: number;
  /** Epoch ms of the last recorded failure (diagnostics + pruning). */
  lastFailAt: number;
  /** Epoch ms until which the server is skipped (0 = not skipped). */
  openUntil: number;
};

/** Normalized server url -> its health entry. */
export type ServerHealthMap = Readonly<Record<string, ServerHealthEntry>>;

/** Connectivity failures in a row before the cooldown engages. */
export const HEALTH_FAILURE_THRESHOLD = 2;
/** How long a tripped server is skipped before it may be probed again. */
export const HEALTH_COOLDOWN_MS = 10 * 60_000;
/** Entries with no failure in the last day are pruned on save — the map
 *  stays bounded no matter how often the user edits the server list. */
export const HEALTH_ENTRY_TTL_MS = 24 * 60 * 60_000;

function validEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Parses the persisted JSON; anything invalid is dropped wholesale. */
export function parseHealthJson(raw: string | null | undefined): ServerHealthMap {
  if (!raw) {
    return {};
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return {};
  }
  const out: Record<string, ServerHealthEntry> = {};
  for (const [url, value] of Object.entries(json)) {
    if (!/^https?:\/\//.test(url)) {
      continue;
    }
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const { fails, lastFailAt, openUntil } = value as Record<string, unknown>;
    if (!validEpoch(fails) || !validEpoch(lastFailAt) || !validEpoch(openUntil)) {
      continue;
    }
    out[url] = { fails: Math.floor(fails), lastFailAt, openUntil };
  }
  return out;
}

/** Serializes for persistence, pruning entries that can no longer matter:
 *  an open cooldown survives, a recent failure survives for diagnostics,
 *  everything older than HEALTH_ENTRY_TTL_MS is dropped. */
export function healthToJson(map: ServerHealthMap, now: number): string {
  const out: Record<string, ServerHealthEntry> = {};
  for (const [url, entry] of Object.entries(map)) {
    if (entry.openUntil > now || entry.lastFailAt >= now - HEALTH_ENTRY_TTL_MS) {
      out[url] = entry;
    }
  }
  return JSON.stringify(out);
}

/** True while the server's cooldown is running. */
export function isOnCooldown(map: ServerHealthMap, url: string, now: number): boolean {
  const entry = map[url];
  return entry !== undefined && entry.openUntil > now;
}

/**
 * One more connectivity failure. Reaching the threshold OPENS the cooldown
 * and resets the counter (the pw-lockout pattern from vaultCrypto): after
 * the cooldown expires the server is probed again, and one failed probe
 * alone cannot re-trip it. A failure recorded WHILE a cooldown is already
 * open (the all-cooled fallback path tried the server anyway) extends the
 * cooldown — it just proved the server is still down.
 */
export function recordHealthFailure(
  map: ServerHealthMap,
  url: string,
  now: number,
): ServerHealthMap {
  const prev = map[url];
  const fails = (prev?.fails ?? 0) + 1;
  if ((prev?.openUntil ?? 0) > now || fails >= HEALTH_FAILURE_THRESHOLD) {
    return { ...map, [url]: { fails: 0, lastFailAt: now, openUntil: now + HEALTH_COOLDOWN_MS } };
  }
  return { ...map, [url]: { fails, lastFailAt: now, openUntil: prev?.openUntil ?? 0 } };
}

/** A server that answered is healthy again — its entry is removed. */
export function recordHealthSuccess(map: ServerHealthMap, url: string): ServerHealthMap {
  if (map[url] === undefined) {
    return map;
  }
  const next = { ...map };
  delete next[url];
  return next;
}

/** Splits the chain into the servers worth probing now and the cooled ones. */
export function partitionServersByHealth(
  servers: readonly CobaltServer[],
  map: ServerHealthMap,
  now: number,
): { live: CobaltServer[]; cooled: CobaltServer[] } {
  const live: CobaltServer[] = [];
  const cooled: CobaltServer[] = [];
  for (const server of servers) {
    if (isOnCooldown(map, server.url, now)) {
      cooled.push(server);
    } else {
      live.push(server);
    }
  }
  return { live, cooled };
}
