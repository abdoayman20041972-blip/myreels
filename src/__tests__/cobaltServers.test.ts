import {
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
