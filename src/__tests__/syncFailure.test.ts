import fs from 'fs';
import path from 'path';
import * as MediaLibrary from 'expo-media-library/legacy';
import { syncLibrary } from '../services/mediaSync';
import { useLibraryStore } from '../state/libraryStore';
import { appendErrorLog } from '../ui/errorLog';

/**
 * Regression tests for finding F18: on the device the whole scan threw
 * ("Missing MEDIA_LIBRARY permissions." — expo-media-library 58.0.13 native
 * gate requires WRITE_EXTERNAL_STORAGE on Android < 13 even for read-only
 * apps), and `syncLibrary` swallowed the error in release builds: the settings
 * screen showed "تم فحص المكتبة" while the library stayed at 0 videos and
 * "آخر فحص: لم يتم بعد" forever.
 *
 * Contract after the fix:
 *  - syncLibrary never lies: 'ok' | 'skipped' | 'failed' outcomes.
 *  - failures are recorded in the shareable diagnostic log (appendErrorLog).
 *  - the mutex reports 'busy' instead of a silent null.
 */

jest.mock('../services/permissions', () => ({
  hasVideoPermission: jest.fn(async () => true),
}));

jest.mock('../ui/errorLog', () => ({
  appendErrorLog: jest.fn(),
}));

jest.mock('../data/db', () => ({
  openDatabase: jest.fn(async () => ({ __fakeDb: true })),
}));

jest.mock('expo-media-library/legacy', () => ({
  MediaType: { photo: 'photo', video: 'video', audio: 'audio', unknown: 'unknown', all: 'all' },
  getAlbumsAsync: jest.fn(),
  getAssetsAsync: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
}));

describe('syncLibrary outcome contract (F18 regression)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useLibraryStore.setState({
      hydrated: true,
      videos: new Map(),
      folders: new Map(),
      commentCounts: {},
      lastSyncAt: null,
      syncing: false,
      syncProgress: null,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns failed + records the error + never sets lastSyncAt when the native scan throws', async () => {
    (MediaLibrary.getAlbumsAsync as jest.Mock).mockImplementation(async () => {
      throw new Error('Missing MEDIA_LIBRARY permissions.');
    });

    const outcome = await syncLibrary({ manual: true });

    expect(outcome.status).toBe('failed');
    if (outcome.status === 'failed') {
      expect(outcome.error.message).toContain('Missing MEDIA_LIBRARY permissions.');
    }
    expect(appendErrorLog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('Missing MEDIA_LIBRARY permissions.'),
      }),
    );
    expect(useLibraryStore.getState().lastSyncAt).toBeNull();
  });

  // PART-1 audit addition: guard the diagnostic-log tag format. The
  // shareable error log is the ONLY signal a release build gives when the
  // library stays empty (F18), so a refactor that drops or mangles the
  // bracketed mediaSync tag here must fail this test instead of shipping
  // a garbled diagnostic.
  it('labels the diagnostic log entry with the proper mediaSync tag', async () => {
    (MediaLibrary.getAlbumsAsync as jest.Mock).mockImplementation(async () => {
      throw new Error('scan blew up');
    });

    const outcome = await syncLibrary({ manual: true });

    expect(outcome.status).toBe('failed');
    expect(appendErrorLog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/^\[mediaSync\] /),
      }),
    );
  });

  it('reports busy (not a silent null) while another scan is still running', async () => {
    let release!: (error?: Error) => void;
    let nativeCalls = 0;
    (MediaLibrary.getAlbumsAsync as jest.Mock).mockImplementation(() => {
      nativeCalls += 1;
      if (nativeCalls === 1) {
        // Only the first scan hangs; every later call fails immediately so the
        // scheduled follow-up run can drain within the fake-timer window.
        return new Promise<void>((resolve, reject) => {
          release = (error) => (error ? reject(error) : resolve());
        });
      }
      return Promise.reject(new Error('boom-followup'));
    });

    const first = syncLibrary({ manual: true });
    // Flush microtasks until the first run holds the mutex.
    await jest.advanceTimersByTimeAsync(0);
    await jest.advanceTimersByTimeAsync(0);

    const second = await syncLibrary({ manual: true });
    expect(second).toEqual({ status: 'skipped', reason: 'busy' });

    release(new Error('boom'));
    const firstOutcome = await first;
    expect(firstOutcome.status).toBe('failed');

    // Drain the scheduled follow-up run so module state stays clean.
    await jest.advanceTimersByTimeAsync(400);
  });
});

describe('expo-media-library native patch (F18)', () => {
  const root = path.join(__dirname, '..', '..');

  it('ships the Kotlin patch and applies it on every install', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    // postinstall must run patch-package AND the guard that fails the install
    // when the patch silently did not apply (commit 2fe7c84).
    expect(pkg.scripts.postinstall).toBe('patch-package && node scripts/verify-patch.js');

    const verifyScript = fs.readFileSync(path.join(root, 'scripts', 'verify-patch.js'), 'utf8');
    expect(verifyScript).toContain("includes('MyReels patch')");

    const patch = fs.readFileSync(
      path.join(root, 'patches', 'expo-media-library+58.0.13.patch'),
      'utf8',
    );
    expect(patch).toContain('MediaLibraryModule.kt');
    // The gate must require READ only — WRITE_EXTERNAL_STORAGE is intentionally
    // absent from this app's manifest (read-only media app).
    expect(patch).toContain('-      val permissions = arrayOf(READ_EXTERNAL_STORAGE, WRITE_EXTERNAL_STORAGE)');
    expect(patch).toContain('+      val permissions = arrayOf(READ_EXTERNAL_STORAGE)');
  });
});
