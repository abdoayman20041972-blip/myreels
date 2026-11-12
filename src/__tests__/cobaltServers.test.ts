import {
  aggregateServerAttempts,
  COBALT_SERVERS_LIMIT,
  legacyToServers,
  parseServersJson,
  pickFailoverReason,
  serversToJson,
  type CobaltServer,
} from '../domain/cobaltServers';

describe('parseServersJson', () => {
  it('returns an empty list for missing / malformed input', () => {
    expect(parseServersJson(null)).toEqual([]);
    expect(parseServersJson('')).toEqual([]);
    expect(parseServersJson('not json')).toEqual([]);
    expect(parseServersJson('{"url":"https://x.dev"}')).toEqual([]);
    expect(parseServersJson('[1,2,3]')).toEqual([]);
  });

  it('normalizes urls and keeps api keys', () => {
    const list = parseServersJson(
      JSON.stringify([{ url: 'https://Cobalt.Example' }, { url: '127.0.0.1:9000', apiKey: ' k1 ' }]),
    );
    expect(list).toEqual([
      { url: 'https://cobalt.example' },
      { url: 'http://127.0.0.1:9000', apiKey: 'k1' },
    ]);
  });

  it('drops duplicates (after normalization) and invalid entries', () => {
    const list = parseServersJson(
      JSON.stringify([
        { url: 'https://a.dev' },
        { url: 'https://a.dev/' }, // same server after normalization
        { url: 'not a server at all' },
        { url: 42 },
        { url: 'https://b.dev', apiKey: '' }, // empty key is dropped, entry kept
      ]),
    );
    expect(list).toEqual([{ url: 'https://a.dev' }, { url: 'https://b.dev' }]);
  });

  it('caps the list at the limit', () => {
    const many = Array.from({ length: COBALT_SERVERS_LIMIT + 3 }, (_, i) => ({ url: `https://s${i}.dev` }));
    expect(parseServersJson(JSON.stringify(many))).toHaveLength(COBALT_SERVERS_LIMIT);
  });
});

describe('serversToJson round-trip', () => {
  it('keeps a normalized list intact', () => {
    const list: CobaltServer[] = [
      { url: 'http://127.0.0.1:9000' },
      { url: 'https://cobalt.example', apiKey: 'k1' },
    ];
    expect(parseServersJson(serversToJson(list))).toEqual(list);
  });
});

describe('legacyToServers', () => {
  it('migrates url + key together', () => {
    expect(legacyToServers('https://old.dev', 'key1')).toEqual([
      { url: 'https://old.dev', apiKey: 'key1' },
    ]);
  });

  it('migrates a keyless url and rejects empty/invalid input', () => {
    expect(legacyToServers('127.0.0.1:9000', null)).toEqual([{ url: 'http://127.0.0.1:9000' }]);
    expect(legacyToServers('', undefined)).toEqual([]);
    expect(legacyToServers(null, 'key')).toEqual([]);
  });
});

describe('pickFailoverReason', () => {
  it('prefers content reasons over a dead server', () => {
    expect(pickFailoverReason(['cobalt-unreachable', 'cobalt-private'])).toBe('cobalt-private');
  });

  it('prefers configuration reasons over connectivity ones', () => {
    expect(pickFailoverReason(['cobalt-local-down', 'cobalt-auth'])).toBe('cobalt-auth');
    expect(pickFailoverReason(['cobalt-invalid', 'cobalt-busy'])).toBe('cobalt-busy');
  });

  it('ranks a stopped Termux server above only the generic network error', () => {
    expect(pickFailoverReason(['cobalt-local-down', 'cobalt-no-video'])).toBe('cobalt-no-video');
    expect(pickFailoverReason(['cobalt-local-down', 'cobalt-unreachable'])).toBe('cobalt-local-down');
  });

  it('falls back to the first reason / unreachable for an empty chain', () => {
    expect(pickFailoverReason(['cobalt-busy'])).toBe('cobalt-busy');
    expect(pickFailoverReason([])).toBe('cobalt-unreachable');
  });
});

describe('aggregateServerAttempts (v5.5 hedged resolution)', () => {
  const ok = { status: 'ok' as const, candidates: [] };
  const err = (reason: import('../domain/cobalt').CobaltReason) => ({
    status: 'error' as const,
    reason,
  });

  it('the first non-aborted success wins, keeping earlier deadUrls', () => {
    const out = aggregateServerAttempts([
      { url: 'http://s1', mapped: err('cobalt-unreachable'), aborted: false },
      { url: 'http://s2', mapped: err('cobalt-auth'), aborted: false },
      { url: 'http://s3', mapped: ok, aborted: false },
      { url: 'http://s4', mapped: ok, aborted: false }, // later success ignored
    ]);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.viaServerUrl).toBe('http://s3');
      expect(out.deadUrls).toEqual(['http://s1']); // connectivity failure only
    }
  });

  it('aborted attempts are not evidence: no reason, no deadUrl', () => {
    const out = aggregateServerAttempts([
      { url: 'http://s1', mapped: err('cobalt-unreachable'), aborted: true }, // hedged loser
      { url: 'http://s2', mapped: null, aborted: true }, // aborted before mapping
      { url: 'http://s3', mapped: ok, aborted: false },
    ]);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      expect(out.viaServerUrl).toBe('http://s3');
      expect(out.deadUrls).toEqual([]);
    }
  });

  it('collects every non-aborted failure reason in launch order', () => {
    const out = aggregateServerAttempts([
      { url: 'http://s1', mapped: err('cobalt-busy'), aborted: false },
      { url: 'http://s2', mapped: err('cobalt-local-down'), aborted: false },
      { url: 'http://s3', mapped: err('cobalt-turnstile'), aborted: false },
    ]);
    expect(out.status).toBe('error');
    if (out.status === 'error') {
      expect(out.reasons).toEqual(['cobalt-busy', 'cobalt-local-down', 'cobalt-turnstile']);
      expect(out.deadUrls).toEqual(['http://s2']);
    }
  });

  it('an empty attempt list is a plain error', () => {
    const out = aggregateServerAttempts([]);
    expect(out.status).toBe('error');
    if (out.status === 'error') {
      expect(out.reasons).toEqual([]);
      expect(out.deadUrls).toEqual([]);
    }
  });
});
