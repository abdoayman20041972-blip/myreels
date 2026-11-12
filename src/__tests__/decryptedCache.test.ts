import { ByteBudgetLru } from '../domain/decryptedCache';

/**
 * v5.5 — the byte-budgeted LRU behind the decrypted data-URI cache
 * (domain/decryptedCache.ts). Deterministic structure, no device APIs.
 */

describe('ByteBudgetLru', () => {
  it('misses on an empty cache and round-trips a put/get', () => {
    const lru = new ByteBudgetLru(1000);
    expect(lru.get('a')).toBeNull();
    expect(lru.size).toBe(0);
    expect(lru.bytes).toBe(0);

    lru.put('a', 'value-a');
    expect(lru.get('a')).toBe('value-a');
    expect(lru.size).toBe(1);
    expect(lru.bytes).toBe('value-a'.length);
  });

  it('evicts the least-recently-used entry when the budget is exceeded', () => {
    const lru = new ByteBudgetLru(10);
    lru.put('a', 'aaaa'); // 4
    lru.put('b', 'bbbb'); // 4+4 = 8 <= 10
    lru.put('c', 'cccc'); // 8+4 = 12 > 10 → 'a' evicted
    expect(lru.get('a')).toBeNull();
    expect(lru.get('b')).toBe('bbbb');
    expect(lru.get('c')).toBe('cccc');
    expect(lru.size).toBe(2);
  });

  it('a get refreshes recency and protects the entry from the next eviction', () => {
    const lru = new ByteBudgetLru(10);
    lru.put('a', 'aaaa');
    lru.put('b', 'bbbb');
    lru.get('a'); // 'a' is now most-recently-used
    lru.put('c', 'cccc'); // over budget → 'b' (the LRU) leaves, not 'a'
    expect(lru.get('b')).toBeNull();
    expect(lru.get('a')).toBe('aaaa');
    expect(lru.get('c')).toBe('cccc');
  });

  it('re-putting an existing uri refreshes its value and recency', () => {
    const lru = new ByteBudgetLru(10);
    lru.put('a', 'aaaa');
    lru.put('b', 'bbbb');
    lru.put('a', 'xyz'); // updated + refreshed
    expect(lru.get('a')).toBe('xyz');
    lru.put('c', 'cccc'); // over budget → 'b' leaves
    expect(lru.get('b')).toBeNull();
    expect(lru.size).toBe(2);
  });

  it('keeps a single oversized entry rather than dropping everything', () => {
    const lru = new ByteBudgetLru(4);
    lru.put('a', 'aaaa');
    lru.put('huge', 'x'.repeat(50)); // alone it exceeds the whole budget
    expect(lru.size).toBe(1);
    expect(lru.get('huge')).toBe('x'.repeat(50));
    expect(lru.get('a')).toBeNull();
  });

  it('delete and clear remove entries', () => {
    const lru = new ByteBudgetLru(1000);
    lru.put('a', 'aaaa');
    lru.put('b', 'bbbb');
    lru.delete('a');
    expect(lru.get('a')).toBeNull();
    expect(lru.size).toBe(1);
    lru.clear();
    expect(lru.size).toBe(0);
    expect(lru.bytes).toBe(0);
  });

  it('exposes the order from least- to most-recently used', () => {
    const lru = new ByteBudgetLru(1000);
    lru.put('a', '1');
    lru.put('b', '2');
    lru.put('c', '3');
    lru.get('a'); // a becomes MRU
    expect(lru.lruOrder()).toEqual(['b', 'c', 'a']);
  });
});
