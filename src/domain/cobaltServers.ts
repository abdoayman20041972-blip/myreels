/**
 * Pure helpers for the multi-server cobalt list (v3.0).
 *
 * v2.3 knew exactly ONE self-hosted cobalt server. v3.0 keeps a LIST: a
 * cloud instance plus the on-phone Termux instance plus a backup — and the
 * resolver tries them in order until one answers. Stored as JSON in the
 * settings table; the legacy single-server keys are migrated on first read.
 */

import { normalizeCobaltServerUrl, type CobaltMapped, type CobaltReason } from './cobalt';
import type { VideoCandidate } from './videoUrl';

export type CobaltServer = {
  /** Already normalized root URL (see normalizeCobaltServerUrl). */
  url: string;
  /** Optional API key, for instances that require one. */
  apiKey?: string;
};

/** Hard cap so the failover chain stays fast and the list stays manageable. */
export const COBALT_SERVERS_LIMIT = 5;

/** Parses the persisted JSON; every invalid or duplicated entry is dropped. */
export function parseServersJson(raw: string | null | undefined): CobaltServer[] {
  if (!raw) {
    return [];
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(json)) {
    return [];
  }
  const out: CobaltServer[] = [];
  const seen = new Set<string>();
  for (const item of json) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const { url, apiKey } = item as Record<string, unknown>;
    if (typeof url !== 'string') {
      continue;
    }
    const normalized = normalizeCobaltServerUrl(url);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    const key = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : undefined;
    out.push(key ? { url: normalized, apiKey: key } : { url: normalized });
    if (out.length >= COBALT_SERVERS_LIMIT) {
      break;
    }
  }
  return out;
}

/** Serializes a list for persistence (urls are expected to be normalized). */
export function serversToJson(list: readonly CobaltServer[]): string {
  return JSON.stringify(
    list.slice(0, COBALT_SERVERS_LIMIT).map((s) => (s.apiKey ? { url: s.url, apiKey: s.apiKey } : { url: s.url })),
  );
}

/** One-time migration of the v2.3 single-server settings. */
export function legacyToServers(url: string | null | undefined, apiKey: string | null | undefined): CobaltServer[] {
  const normalized = url ? normalizeCobaltServerUrl(url) : null;
  if (!normalized) {
    return [];
  }
  const key = apiKey?.trim();
  return key ? [{ url: normalized, apiKey: key }] : [{ url: normalized }];
}

/**
 * Priority order for reporting WHY a whole failover chain failed. Content
 * reasons (nothing any server could do) beat configuration reasons, which
 * beat connectivity ones. The specific Termux guidance outranks only the
 * generic network error: knowing the on-phone server is stopped is more
 * actionable than "something somewhere is unreachable".
 */
const REASON_PRIORITY: readonly CobaltReason[] = [
  'cobalt-private',
  'cobalt-turnstile',
  'cobalt-auth',
  'cobalt-unsupported',
  'cobalt-busy',
  'cobalt-no-video',
  'cobalt-invalid',
  'cobalt-local-down',
  'cobalt-unreachable',
];

export function pickFailoverReason(reasons: readonly CobaltReason[]): CobaltReason {
  for (const candidate of REASON_PRIORITY) {
    if (reasons.includes(candidate)) {
      return candidate;
    }
  }
  return reasons[0] ?? 'cobalt-unreachable';
}

/**
 * v5.3 — reasons that mean "the server never answered at all" (refused,
 * timed out, or the on-phone Termux instance is simply not running). A
 * server that failed with one of these is excluded from the LATER passes
 * of the same download: re-probing a server that just went down only
 * delays the handover to the next live server.
 */
export function isConnectivityReason(reason: CobaltReason): boolean {
  return reason === 'cobalt-unreachable' || reason === 'cobalt-local-down';
}

// ── v5.5 — hedged resolution bookkeeping ──────────────────────────────────

/** One finished (or aborted) hedged resolution attempt
 *  (services/downloader builds these while racing the chain). */
export type ServerAttempt = {
  url: string;
  /** The mapped cobalt outcome; null when the attempt was aborted because
   *  another server already won — an aborted fetch is not evidence. */
  mapped: CobaltMapped | null;
  /** True when the attempt was cancelled after a winner existed. */
  aborted: boolean;
};

export type AggregatedAttempts =
  | { status: 'ok'; viaServerUrl: string; candidates: VideoCandidate[]; deadUrls: string[] }
  | { status: 'error'; reasons: CobaltReason[]; deadUrls: string[] };

/**
 * v5.5 — aggregates finished attempts in LAUNCH order: the first
 * non-aborted success wins; otherwise every non-aborted failure contributes
 * its reason. Connectivity failures are reported as deadUrls so the
 * end-to-end failover keeps excluding them for the rest of the download
 * (the v5.3 semantics, preserved under hedging).
 */
export function aggregateServerAttempts(attempts: readonly ServerAttempt[]): AggregatedAttempts {
  const reasons: CobaltReason[] = [];
  const deadUrls: string[] = [];
  for (const attempt of attempts) {
    if (attempt.aborted || attempt.mapped === null) {
      continue;
    }
    if (attempt.mapped.status === 'ok') {
      return { status: 'ok', viaServerUrl: attempt.url, candidates: attempt.mapped.candidates, deadUrls };
    }
    reasons.push(attempt.mapped.reason);
    if (isConnectivityReason(attempt.mapped.reason)) {
      deadUrls.push(attempt.url);
    }
  }
  return { status: 'error', reasons, deadUrls };
}
