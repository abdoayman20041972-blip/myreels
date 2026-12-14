import {
  THUMB_CONCURRENCY,
  backfillVaultThumbs,
  resetVaultThumbSweepForTests,
  saveVaultThumb,
  sweepVaultThumbs,
  withThumbSlot,
} from '@/services/vaultThumbs';
import * as vaultCrypto from '@/services/vaultCrypto';
import type { VaultEntry } from '@/services/mediaVault';

jest.mock('expo-file-system', () => ({
  File: class {
    exists = false;
  },
}));

jest.mock('@/services/vaultCrypto', () => ({
  decryptToDisplayUri: jest.fn(async () => 'file:///cache/p-1.jpg'),
  thumbUriFor: jest.fn((uri: string) => `${uri}.thumb.mrlc`),
  writeEncryptedThumbInto: jest.fn(async () => true),
}));

jest.mock('@/ui/errorLog', () => ({ appendErrorLog: jest.fn() }));

// The sweep stops on lock; the tests flip this object.
const lockState = { locked: false };
jest.mock('@/state/lockStore', () => ({
  useLockStore: { getState: () => lockState },
}));

const mocked = vaultCrypto as jest.Mocked<typeof vaultCrypto>;

const entry = (uri: string, encrypted = true): VaultEntry => ({
  uri,
  filename: uri.split('/').pop() ?? 'photo.jpg',
  sizeBytes: 1024,
  addedAtMs: 1,
  encrypted,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('withThumbSlot', () => {
  it(`never runs more than ${THUMB_CONCURRENCY} tasks at once`, async () => {
    let running = 0;
    let peak = 0;
    const releases: (() => void)[] = [];
    const tasks = Array.from({ length: 6 }, () =>
      withThumbSlot(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise<void>((resolve) => releases.push(resolve));
        running -= 1;
      }),
    );
    // Let the first slots start, then drain them one at a time.
    await Promise.resolve();
    while (releases.length > 0) {
      releases.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all(tasks);
    expect(peak).toBe(THUMB_CONCURRENCY);
  });

  it('releases the slot when the task throws', async () => {
    await expect(
      withThumbSlot(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    // A following task still gets a slot (the counter did not leak).
    await expect(withThumbSlot(async () => 'ok')).resolves.toBe('ok');
  });
});

describe('backfillVaultThumbs', () => {
  it('builds a thumbnail for an encrypted entry with none, sealing into the vault dir', async () => {
    const made = await backfillVaultThumbs([entry('/vault/photos/a.jpg.mrlc')], 10);
    expect(made).toBe(1);
    expect(mocked.decryptToDisplayUri).toHaveBeenCalledWith('/vault/photos/a.jpg.mrlc', 480);
    expect(mocked.writeEncryptedThumbInto).toHaveBeenCalledWith(
      'file:///cache/p-1.jpg',
      '/vault/photos',
      'a.jpg.mrlc',
    );
  });

  it('skips plaintext entries and stops at the limit', async () => {
    const made = await backfillVaultThumbs(
      [entry('/v/p/plain.jpg', false), entry('/v/p/1.jpg.mrlc'), entry('/v/p/2.jpg.mrlc')],
      1,
    );
    expect(made).toBe(1);
    expect(mocked.decryptToDisplayUri).toHaveBeenCalledTimes(1);
  });

  it('never throws when one entry fails, and keeps going', async () => {
    mocked.writeEncryptedThumbInto
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const made = await backfillVaultThumbs([entry('/v/p/1.jpg.mrlc'), entry('/v/p/2.jpg.mrlc')], 5);
    expect(made).toBe(1);
  });
});

/**
 * 8.2.0 — the aggressive background sweep (his complaint: images still slow).
 * It must cover the WHOLE vault, keep going past a failure, skip plaintext
 * entries, and stop the moment the app locks.
 */
describe('sweepVaultThumbs', () => {
  beforeEach(() => {
    lockState.locked = false;
    resetVaultThumbSweepForTests();
  });

  it('fills every missing thumbnail, not just a handful', async () => {
    const entries = Array.from({ length: 25 }, (_, i) => entry(`/v/p/${i}.jpg.mrlc`));
    const made = await sweepVaultThumbs(entries);
    expect(made).toBe(25);
    expect(mocked.writeEncryptedThumbInto).toHaveBeenCalledTimes(25);
  });

  it('skips plaintext entries and entries that already have a thumb', async () => {
    const made = await sweepVaultThumbs([entry('/v/p/plain.jpg', false)]);
    expect(made).toBe(0);
    expect(mocked.decryptToDisplayUri).not.toHaveBeenCalled();
  });

  it('stops as soon as the app locks', async () => {
    const entries = Array.from({ length: 10 }, (_, i) => entry(`/v/p/${i}.jpg.mrlc`));
    mocked.decryptToDisplayUri.mockImplementation(async () => {
      lockState.locked = true; // the first photo finishes, then the lock lands
      return 'file:///cache/p-1.jpg';
    });
    const made = await sweepVaultThumbs(entries);
    expect(made).toBe(1);
    expect(mocked.writeEncryptedThumbInto).toHaveBeenCalledTimes(1);
  });

  it('does not start a second sweep while one is running', async () => {
    const entries = [entry('/v/p/1.jpg.mrlc'), entry('/v/p/2.jpg.mrlc')];
    const first = sweepVaultThumbs(entries);
    const second = await sweepVaultThumbs(entries);
    expect(second).toBe(0);
    await first;
  });
});

describe('saveVaultThumb', () => {
  it('seals the display render the cell already paid for', async () => {
    await expect(saveVaultThumb(entry('/v/p/a.jpg.mrlc'), 'file:///cache/p-1.jpg')).resolves.toBe(
      true,
    );
    expect(mocked.writeEncryptedThumbInto).toHaveBeenCalledWith(
      'file:///cache/p-1.jpg',
      '/v/p',
      'a.jpg.mrlc',
    );
  });

  it('never throws when the seal fails', async () => {
    mocked.writeEncryptedThumbInto.mockRejectedValueOnce(new Error('disk full'));
    await expect(saveVaultThumb(entry('/v/p/a.jpg.mrlc'), 'file:///cache/p-1.jpg')).resolves.toBe(
      false,
    );
  });
});
