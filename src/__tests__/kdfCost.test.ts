jest.unmock('../services/kdfCost');
jest.mock('@noble/hashes/pbkdf2.js', () => ({ pbkdf2Async: jest.fn() }));
const pbkdf2Async = jest.requireMock('@noble/hashes/pbkdf2.js').pbkdf2Async as jest.Mock;

import { desiredIterations, resetKdfCostForTests } from '../services/kdfCost';

beforeEach(() => {
  resetKdfCostForTests();
  pbkdf2Async.mockReset();
});

describe('kdfCost', () => {
  it('measures once per session and caches the answer', async () => {
    pbkdf2Async.mockResolvedValue(new Uint8Array(32));
    const a = await desiredIterations();
    const calls = pbkdf2Async.mock.calls.length;
    const b = await desiredIterations();
    expect(b).toBe(a);
    expect(pbkdf2Async.mock.calls.length).toBe(calls);
    expect(a).toBeGreaterThanOrEqual(20_000);
    expect(a).toBeLessThanOrEqual(600_000);
  });
  it('a failing probe keeps the 20k floor, never anything heavier', async () => {
    pbkdf2Async.mockRejectedValue(new Error('boom'));
    expect(await desiredIterations()).toBe(20_000);
  });
  it('a slow probe stays at the floor', async () => {
    pbkdf2Async.mockImplementation(
      () => new Promise((r) => setTimeout(() => r(new Uint8Array(32)), 250)),
    );
    expect(await desiredIterations()).toBe(20_000);
  });
  it('F2: takes the FASTEST of 5 runs, so one busy moment cannot lower the answer', async () => {
    let n = 0;
    pbkdf2Async.mockImplementation(() => {
      n += 1;
      const delay = n === 3 ? 1 : 300; // one quiet run among busy ones
      return new Promise((r) => setTimeout(() => r(new Uint8Array(32)), delay));
    });
    const withQuiet = await desiredIterations();
    expect(n).toBe(5);
    resetKdfCostForTests();
    pbkdf2Async.mockReset();
    pbkdf2Async.mockImplementation(
      () => new Promise((r) => setTimeout(() => r(new Uint8Array(32)), 300)),
    );
    const allBusy = await desiredIterations();
    expect(withQuiet).toBeGreaterThan(allBusy);
  });
});
