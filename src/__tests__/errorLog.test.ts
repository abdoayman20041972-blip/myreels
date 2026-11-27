import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  appendErrorLog,
  shareErrorLog,
  stripUriLike,
  scrubLogText,
  formatCapturedError,
  waitForErrorLogWrites,
} from '../ui/errorLog';

/**
 * S-11 regression pack — the error log's two honesty bugs:
 *
 * 1. appendErrorLog fired an UNSYNCED async write: two errors in the same
 *    tick both read the SAME stale file and one entry silently erased the
 *    other. Writes are serialized through a promise queue now — both
 *    entries must land in the file.
 * 2. shareErrorLog collapsed «the log is empty» and «the share sheet
 *    failed» into one `false`, so the user was told «لا يوجد سجل أخطاء
 *    بعد» while holding a non-empty log that simply failed to share. The
 *    result is a three-way union now.
 */

jest.mock('expo-file-system', () => {
  // One in-memory file behind every `new File(new Directory(Paths.cache), …)`
  // call — exactly the singleton shape errorLog.ts sees on device.
  let stored = '';
  const theFile = {
    get exists() {
      return stored.length > 0;
    },
    uri: 'file:///mock-cache/myreels-error-log.txt',
    text: async () => stored,
    write: (data: string) => {
      stored = data;
    },
  };
  return {
    Paths: { cache: '/mock-cache', document: '/mock-doc' },
    Directory: class MockDirectory {},
    File: class MockFile {
      constructor() {
        return theFile;
      }
    },
    __readMockLog: async () => stored,
    __resetMockLog: () => {
      stored = '';
    },
  };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

const fsMock = FileSystem as unknown as {
  __readMockLog: () => Promise<string>;
  __resetMockLog: () => void;
};

describe('appendErrorLog write serialization (S-11)', () => {
  beforeEach(() => {
    fsMock.__resetMockLog();
  });

  it('keeps BOTH entries when two appends fire in the same tick', async () => {
    appendErrorLog({ message: 'first failure' });
    appendErrorLog({ message: 'second failure' });
    await waitForErrorLogWrites();

    const text = await fsMock.__readMockLog();
    expect(text).toContain('first failure');
    expect(text).toContain('second failure');
    // Two full entries — not one message glued onto the other.
    expect(text.match(/^=====$/gm)?.length).toBe(2);
  });

  it('keeps ALL entries across a burst of concurrent appends', async () => {
    for (let i = 1; i <= 5; i += 1) {
      appendErrorLog({ message: `failure #${i}` });
    }
    await waitForErrorLogWrites();

    const text = await fsMock.__readMockLog();
    for (let i = 1; i <= 5; i += 1) {
      expect(text).toContain(`failure #${i}`);
    }
  });

  it('stamps each entry even when the caller omits the time', async () => {
    const before = Date.now();
    appendErrorLog({ message: 'unstamped entry' });
    await waitForErrorLogWrites();
    const text = await fsMock.__readMockLog();
    // The ISO timestamp line the service itself stamped is present.
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(Date.now()).toBeGreaterThanOrEqual(before);
  });
});

describe('shareErrorLog outcomes (S-11)', () => {
  beforeEach(() => {
    fsMock.__resetMockLog();
    jest.clearAllMocks();
  });

  it('returns "empty" when nothing was ever logged', async () => {
    await expect(shareErrorLog()).resolves.toBe('empty');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('returns "unavailable" when the log EXISTS but sharing is not supported', async () => {
    appendErrorLog({ message: 'boom' });
    await waitForErrorLogWrites();
    (Sharing.isAvailableAsync as jest.Mock).mockResolvedValueOnce(false);

    await expect(shareErrorLog()).resolves.toBe('unavailable');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });

  it('returns "unavailable" when the share itself throws (log intact)', async () => {
    appendErrorLog({ message: 'boom' });
    await waitForErrorLogWrites();
    (Sharing.shareAsync as jest.Mock).mockRejectedValueOnce(new Error('no activity'));

    await expect(shareErrorLog()).resolves.toBe('unavailable');
  });

  it('returns "shared" and hands the file to the share sheet when available', async () => {
    appendErrorLog({ message: 'boom' });
    await waitForErrorLogWrites();

    await expect(shareErrorLog()).resolves.toBe('shared');
    expect(Sharing.shareAsync).toHaveBeenCalledWith(
      'file:///mock-cache/myreels-error-log.txt',
      expect.objectContaining({ mimeType: 'text/plain' }),
    );
  });
});
describe('stripUriLike (L4 — no vault/private paths in the shareable log)', () => {
  it('scrubs file:// URIs from player error text', () => {
    expect(
      stripUriLike(
        'Source error: Unable to connect to file:///data/user/0/com.myreels/cache/playback/vid_42.mp4',
      ),
    ).toBe('Source error: Unable to connect to [uri]');
  });

  it('scrubs content:// URIs', () => {
    expect(
      stripUriLike('open failed: content://media/external/video/media/1337 EACCES'),
    ).toBe('open failed: [uri] EACCES');
  });

  it('scrubs several URIs in one message', () => {
    expect(stripUriLike('a file:///x/y.mp4 b content://z/w c')).toBe('a [uri] b [uri] c');
  });

  it('leaves URI-free text untouched', () => {
    expect(stripUriLike('player: decoder init failed')).toBe('player: decoder init failed');
  });
});

describe('appendErrorLog scrubbing (8.0.0 F7)', () => {
  beforeEach(() => {
    fsMock.__resetMockLog();
  });

  it('removes URIs, device paths and media/vault file names from message, stack and component stack', async () => {
    appendErrorLog({
      message: 'open failed for secret holiday.mp4 at /data/user/0/app/files/myreels-vault/ab12.mrlv',
      stack: 'Error: x\n at read (file:///data/user/0/app/files/a.mrlc:1:2)\n at y (index.android.bundle:10:5)',
      componentStack: 'in Player (IMG_0001.JPG)',
    });
    await waitForErrorLogWrites();
    const log = await fsMock.__readMockLog();
    for (const leak of ['holiday', 'ab12', 'a.mrlc', 'IMG_0001', '/data/user', 'myreels-vault']) {
      expect(log).not.toContain(leak);
    }
    expect(log).toContain('index.android.bundle:10:5'); // code locations stay useful
    expect(log).toContain('[file]');
  });

  it('leaves ordinary messages alone', async () => {
    appendErrorLog({ message: 'sweep step failed: db locked' });
    await waitForErrorLogWrites();
    expect(await fsMock.__readMockLog()).toContain('sweep step failed: db locked');
  });

  it('H1: names with spaces leak nothing, in the file and in the on-screen text', async () => {
    const entry = {
      message: 'player failed on secret holiday.mp4 and /storage/emulated/0/My Private Stuff/a b.mkv',
      stack: 'at open (secret holiday trip.mov:1:1)',
      componentStack: 'in Item (my vault clip 3.3gp)',
      at: 1,
    };
    const screen = formatCapturedError(entry);
    appendErrorLog(entry);
    await waitForErrorLogWrites();
    const log = await fsMock.__readMockLog();
    for (const text of [screen, log]) {
      for (const leak of ['holiday', 'secret', 'My Private', 'a b', 'vault clip']) {
        expect(text).not.toContain(leak);
      }
    }
  });

  it('H1: an old unscrubbed log is cleaned before it is shared', async () => {
    fsMock.__resetMockLog();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system');
    new File('x').write?.('old entry: opened secret holiday.mp4');
    await shareErrorLog();
    expect(await fsMock.__readMockLog()).not.toContain('holiday');
  });

  it('H2: a huge single token is handled quickly (bounded work, no backtracking blowup)', () => {
    const start = Date.now();
    const out = scrubLogText('a'.repeat(200_000) + ' b.mp4 ' + '/data/'.repeat(30_000));
    expect(Date.now() - start).toBeLessThan(1500);
    expect(out.length).toBeLessThan(300_000);
    expect(out).not.toContain('b.mp4');
  });

  it('H2: many near-matches under the per-line cap are scanned in bounded time WITHOUT truncation', () => {
    const line = 'x.mp4x '.repeat(0) + 'ab.mp '.repeat(660); // 3960 chars, 660 near-misses (".mp" without a "4")
    expect(line.length).toBeLessThan(4000);
    const input = Array.from({ length: 60 }, () => line).join('\n');
    const start = Date.now();
    const out = scrubLogText(input);
    expect(Date.now() - start).toBeLessThan(1500);
    expect(out).toBe(input); // nothing matched, nothing cut: the whole input was really scanned
    // and a real match at the very end of a long, near-miss-filled line is still found
    expect(scrubLogText(`${line}end holiday.mp4`)).not.toContain('holiday');
  });

  it('the share-time rewrite is serialized with appends: no entry is lost', async () => {
    fsMock.__resetMockLog();
    appendErrorLog({ message: 'entry one' });
    const sharing = shareErrorLog(); // queued behind entry one
    appendErrorLog({ message: 'entry two: secret holiday.mp4' }); // queued behind the rewrite
    await sharing;
    await waitForErrorLogWrites();
    const log = await fsMock.__readMockLog();
    expect(log).toContain('entry one');
    expect(log).toContain('entry two');
    expect(log).not.toContain('holiday');
  });
});
