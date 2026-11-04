import {
  createSpeedMeter,
  formatByteSize,
  formatSpeed,
  parseContentRange,
  planChunks,
} from '../domain/downloadPlan';

describe('planChunks', () => {
  it('returns no chunks for invalid or tiny totals', () => {
    expect(planChunks(0)).toEqual([]);
    expect(planChunks(-5)).toEqual([]);
    expect(planChunks(Number.NaN)).toEqual([]);
    expect(planChunks(4 * 1024 * 1024 - 1)).toEqual([]);
  });

  it('returns one chunk when the chunk minimum makes one connection enough', () => {
    expect(planChunks(4 * 1024 * 1024, { minChunkBytes: 4 * 1024 * 1024 })).toEqual([
      { start: 0, end: 4 * 1024 * 1024 - 1 },
    ]);
    // 4 MB with the default 1 MB minimum -> 4 x 1 MB chunks.
    expect(planChunks(4 * 1024 * 1024)).toHaveLength(4);
    expect(planChunks(6 * 1024 * 1024)).toHaveLength(6);
  });

  it('splits a 12 MB file into 6 even chunks', () => {
    const total = 12 * 1024 * 1024;
    const chunks = planChunks(total);
    expect(chunks).toHaveLength(6);
    expect(chunks[0]).toEqual({ start: 0, end: 2 * 1024 * 1024 - 1 });
    expect(chunks[5]).toEqual({ start: 10 * 1024 * 1024, end: total - 1 });
    const sum = chunks.reduce((acc, c) => acc + (c.end - c.start + 1), 0);
    expect(sum).toBe(total);
  });

  it('gives the remainder to the last chunk so sizes always add up', () => {
    const total = 10 * 1024 * 1024 + 12345;
    const chunks = planChunks(total);
    expect(chunks.length).toBeGreaterThan(1);
    const sum = chunks.reduce((acc, c) => acc + (c.end - c.start + 1), 0);
    expect(sum).toBe(total);
    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i].start).toBe(chunks[i - 1].end + 1);
    }
  });

  it('never exceeds maxConnections', () => {
    const chunks = planChunks(500 * 1024 * 1024);
    expect(chunks.length).toBeLessThanOrEqual(6);
  });

  it('honors custom options', () => {
    const small = planChunks(3 * 1024 * 1024, { minFileBytes: 1024 });
    expect(small.length).toBeGreaterThan(0);
    const two = planChunks(100 * 1024 * 1024, { maxConnections: 2, minChunkBytes: 1024 });
    expect(two).toHaveLength(2);
  });
});

describe('parseContentRange', () => {
  it('extracts the total from a satisfied range response', () => {
    expect(parseContentRange('bytes 0-0/12345')).toBe(12345);
    expect(parseContentRange('BYTES 10-99/987654')).toBe(987654);
  });

  it('understands the unsatisfied-range form', () => {
    expect(parseContentRange('bytes */999999')).toBe(999999);
  });

  it('rejects malformed or missing headers', () => {
    expect(parseContentRange(null)).toBeNull();
    expect(parseContentRange('')).toBeNull();
    expect(parseContentRange('bytes 0-0')).toBeNull();
    expect(parseContentRange('bytes 0-0/0')).toBeNull();
    expect(parseContentRange('bytes 0-0/abc')).toBeNull();
    expect(parseContentRange('items 0-0/123')).toBeNull();
  });
});

describe('createSpeedMeter', () => {
  it('returns null until a second sample with a real time gap arrives', () => {
    const meter = createSpeedMeter();
    expect(meter.push(0, 0)).toBeNull();
    expect(meter.push(50, 100)).toBeNull(); // too soon
    expect(meter.push(1_000_000, 1100)).toBeGreaterThan(0); // ~1 MB in 1.1s
  });

  it('smooths consecutive samples', () => {
    const meter = createSpeedMeter();
    meter.push(0, 0);
    const first = meter.push(1_000_000, 1000); // 1 MB/s
    const second = meter.push(3_000_000, 2000); // 2 MB/s instant
    expect(first).toBe(1_000_000);
    expect(second).toBeGreaterThan(1_000_000);
    expect(second).toBeLessThan(2_000_000);
    expect(meter.current()).toBe(second);
  });

  it('ignores byte counter resets (a retried chunk restart)', () => {
    const meter = createSpeedMeter();
    meter.push(0, 0);
    meter.push(1_000_000, 1000);
    // cumulative bytes go BACKWARDS -> instant 0, never a negative speed
    expect(meter.push(0, 2000)).toBeGreaterThanOrEqual(0);
  });
});

describe('formatting helpers', () => {
  it('formats speeds in KB/s and MB/s', () => {
    expect(formatSpeed(null)).toBe('');
    expect(formatSpeed(500 * 1024)).toBe('500 KB/s');
    expect(formatSpeed(1.5 * 1024 * 1024)).toBe('1.5 MB/s');
    expect(formatSpeed(250 * 1024 * 1024)).toBe('250 MB/s');
    expect(formatSpeed(-3)).toBe('');
  });

  it('formats byte sizes from B to GB', () => {
    expect(formatByteSize(900)).toBe('900 B');
    expect(formatByteSize(4 * 1024 * 1024 + 700 * 1024)).toBe('4.7 MB');
    expect(formatByteSize(2.1 * 1024 * 1024 * 1024)).toBe('2.1 GB');
    expect(formatByteSize(Number.NaN)).toBe('');
  });
});
