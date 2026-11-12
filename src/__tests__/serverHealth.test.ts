import {
  HEALTH_COOLDOWN_MS,
  HEALTH_ENTRY_TTL_MS,
  HEALTH_FAILURE_THRESHOLD,
  healthToJson,
  isOnCooldown,
  parseHealthJson,
  partitionServersByHealth,
  recordHealthFailure,
  recordHealthSuccess,
} from '../domain/serverHealth';
import type { CobaltServer } from '../domain/cobaltServers';

/**
 * v5.5 — the cross-download circuit breaker (domain/serverHealth.ts).
 *
 * The policy under test: only CONNECTIVITY failures count (the caller
 * decides what counts — this module just counts), the threshold opens a
 * cooldown and resets the counter (the pw-lockout pattern), a success
 * clears everything, and persistence prunes entries that can no longer
 * matter.
 */

const URL_A = 'https://a.example.com';
const URL_B = 'http://192.168.1.5:9000';
const T0 = 1_700_000_000_000;

function entry(fails: number, lastFailAt: number, openUntil: number) {
  return { fails, lastFailAt, openUntil };
}

describe('parseHealthJson', () => {
  it('returns an empty map for missing / malformed input', () => {
    expect(parseHealthJson(null)).toEqual({});
    expect(parseHealthJson(undefined)).toEqual({});
    expect(parseHealthJson('')).toEqual({});
    expect(parseHealthJson('not json')).toEqual({});
    expect(parseHealthJson('[]')).toEqual({});
    expect(parseHealthJson('42')).toEqual({});
    expect(parseHealthJson('{}')).toEqual({});
  });

  it('parses valid entries and drops invalid ones wholesale', () => {
    const raw = JSON.stringify({
      [URL_A]: entry(1, T0, 0),
      'ftp://wrong-scheme.dev': entry(1, T0, 0),
      [URL_B]: { fails: 'nope', lastFailAt: T0, openUntil: 0 },
      'https://also-broken.dev': 'not-an-object',
      'https://negative.dev': entry(-1, T0, 0),
      'https://missing-field.dev': { fails: 1, openUntil: 0 },
    });
    const parsed = parseHealthJson(raw);
    expect(Object.keys(parsed)).toEqual([URL_A]);
    expect(parsed[URL_A]).toEqual(entry(1, T0, 0));
  });

  it('floors fractional fail counters (defensive parse)', () => {
    const parsed = parseHealthJson(JSON.stringify({ [URL_A]: entry(1.9, T0, 0) }));
    expect(parsed[URL_A]?.fails).toBe(1);
  });
});

describe('healthToJson (pruning)', () => {
  it('keeps open cooldowns and recent failures, prunes stale ones', () => {
    const now = T0 + 1000;
    const map = {
      [URL_A]: entry(0, T0, now + 5000), // cooldown still open — kept
      [URL_B]: entry(1, T0, 0), // failed a moment ago — kept for diagnostics
      'https://stale.dev': entry(1, T0 - HEALTH_ENTRY_TTL_MS - 1, 0), // old — pruned
    };
    const out = healthToJson(map, now);
    expect(Object.keys(JSON.parse(out)).sort()).toEqual([URL_A, URL_B].sort());
  });

  it('round-trips through parseHealthJson', () => {
    const map = { [URL_A]: entry(0, T0, T0 + HEALTH_COOLDOWN_MS) };
    expect(parseHealthJson(healthToJson(map, T0))).toEqual(map);
  });
});

describe('isOnCooldown', () => {
  it('is true only while openUntil is in the future', () => {
    const map = { [URL_A]: entry(0, T0, T0 + 1000) };
    expect(isOnCooldown(map, URL_A, T0)).toBe(true);
    expect(isOnCooldown(map, URL_A, T0 + 1000)).toBe(false); // exactly expired
    expect(isOnCooldown(map, URL_A, T0 + 2000)).toBe(false);
    expect(isOnCooldown(map, 'https://unknown.dev', T0)).toBe(false);
    expect(isOnCooldown({}, URL_A, T0)).toBe(false);
  });
});

describe('recordHealthFailure', () => {
  it('counts up without opening a cooldown below the threshold', () => {
    const one = recordHealthFailure({}, URL_A, T0);
    expect(one[URL_A]).toEqual(entry(1, T0, 0));
    expect(isOnCooldown(one, URL_A, T0)).toBe(false);
  });

  it('opens the cooldown at the threshold and resets the counter', () => {
    const one = recordHealthFailure({}, URL_A, T0);
    const two = recordHealthFailure(one, URL_A, T0 + 1);
    expect(two[URL_A]).toEqual(entry(0, T0 + 1, T0 + 1 + HEALTH_COOLDOWN_MS));
    expect(isOnCooldown(two, URL_A, T0 + 1)).toBe(true);
    expect(two[URL_A]?.fails).toBe(0); // pw-lockout pattern: counter resets
  });

  it('extends an ALREADY OPEN cooldown on a new failure', () => {
    // The all-cooled fallback path tried the server anyway — and it failed
    // again, proving it is still down.
    const open = { [URL_A]: entry(0, T0, T0 + HEALTH_COOLDOWN_MS) };
    const again = recordHealthFailure(open, URL_A, T0 + 1000);
    expect(again[URL_A]?.openUntil).toBe(T0 + 1000 + HEALTH_COOLDOWN_MS);
    expect(again[URL_A]?.fails).toBe(0);
  });

  it('needs the full threshold again after a cooldown expires', () => {
    let map = recordHealthFailure({}, URL_A, T0);
    map = recordHealthFailure(map, URL_A, T0 + 1); // cooldown opens
    const afterCooldown = T0 + 1 + HEALTH_COOLDOWN_MS + 1;
    const probe = recordHealthFailure(map, URL_A, afterCooldown);
    // One failed probe alone cannot re-trip it…
    expect(probe[URL_A]?.openUntil ?? 0).toBeLessThanOrEqual(afterCooldown);
    // …the second one does.
    const retrip = recordHealthFailure(probe, URL_A, afterCooldown + 1);
    expect(retrip[URL_A]?.openUntil).toBe(afterCooldown + 1 + HEALTH_COOLDOWN_MS);
  });

  it('leaves other servers untouched', () => {
    const map = recordHealthFailure({ [URL_B]: entry(1, T0, 0) }, URL_A, T0);
    expect(map[URL_B]).toEqual(entry(1, T0, 0));
    expect(map[URL_A]).toBeDefined();
  });
});

describe('recordHealthSuccess', () => {
  it('removes the entry entirely', () => {
    const map = { [URL_A]: entry(1, T0, 0), [URL_B]: entry(0, T0, T0 + 9999) };
    const next = recordHealthSuccess(map, URL_A);
    expect(next[URL_A]).toBeUndefined();
    expect(next[URL_B]).toBeDefined();
  });

  it('is a no-op for an unknown server (same reference)', () => {
    const map = { [URL_A]: entry(1, T0, 0) };
    expect(recordHealthSuccess(map, URL_B)).toBe(map);
  });
});

describe('partitionServersByHealth', () => {
  const servers: CobaltServer[] = [
    { url: URL_A },
    { url: URL_B },
    { url: 'https://c.example.com' },
  ];

  it('splits the chain into live and cooled servers, order preserved', () => {
    const map = { [URL_B]: entry(0, T0, T0 + 60_000) };
    const { live, cooled } = partitionServersByHealth(servers, map, T0);
    expect(live.map((s) => s.url)).toEqual([URL_A, 'https://c.example.com']);
    expect(cooled.map((s) => s.url)).toEqual([URL_B]);
  });

  it('returns an empty live list when everything is on cooldown', () => {
    const map = {
      [URL_A]: entry(0, T0, T0 + 60_000),
      [URL_B]: entry(0, T0, T0 + 60_000),
      'https://c.example.com': entry(0, T0, T0 + 60_000),
    };
    const { live, cooled } = partitionServersByHealth(servers, map, T0);
    expect(live).toEqual([]);
    expect(cooled).toHaveLength(3); // the caller then falls back to trying all
  });
});

describe('policy constants', () => {
  it('uses the documented values', () => {
    expect(HEALTH_FAILURE_THRESHOLD).toBe(2);
    expect(HEALTH_COOLDOWN_MS).toBe(10 * 60_000);
    expect(HEALTH_ENTRY_TTL_MS).toBe(24 * 60 * 60_000);
  });
});
