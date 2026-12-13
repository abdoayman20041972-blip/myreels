import { THUMB_CONCURRENCY, backfillVaultThumbs, withThumbSlot } from '@/services/vaultThumbs';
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
