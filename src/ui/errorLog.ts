import { File, Paths, Directory } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/**
 * Bounded error log in the cache directory (diagnostics only).
 *
 * Purpose: the release build shows a generic error screen when a render error
 * is caught by the root ErrorBoundary. Without the actual message + stack the
 * defect cannot be located (it does not reproduce in Jest because the native
 * layer is mocked there). The boundary therefore captures the error, appends
 * it to this log, shows it on screen, and lets the user share the file.
 *
 * Every operation is best-effort: diagnostics must never crash the app.
 */

/** Keep roughly the last 64 KB of entries. */
const MAX_LOG_CHARS = 64 * 1024;

function logDir(): Directory {
  return new Directory(Paths.cache);
}

function logFile(): File {
  return new File(logDir(), 'myreels-error-log.txt');
}

type CapturedError = {
  message: string;
  stack?: string;
  componentStack?: string;
  /** v6.4 — OPTIONAL: the service stamps the time itself, so React
   *  components never need a render-impure Date.now() call (the
   *  react-hooks/purity rule). */
  at?: number;
};

/** A CapturedError whose timestamp is present (what gets logged/shown). */
export type StampedError = Omit<CapturedError, 'at'> & { at: number };

function truncate(text: string | undefined, maxLines: number): string {
  if (!text) {
    return '(none)';
  }
  const lines = text.split('\n');
  return lines.length <= maxLines ? text : `${lines.slice(0, maxLines).join('\n')}\n… (+${lines.length - maxLines} more lines)`;
}

/** L4 — scrubs `file://` / `content://` URIs from a message before it lands
 *  in the shareable log. Player (ExoPlayer) error text embeds the media URI,
 *  which can expose a vault or private-file path. */
export function stripUriLike(text: string): string {
  return text.replace(/(?:file|content):\/\/\S+/g, '[uri]');
}

// A media / vault file NAME may contain spaces ("secret holiday.mp4"), so the
// name cannot be told apart from the words before it. Everything from the last
// delimiter (: ; , = quotes, brackets, line start) up to 80 characters back is
// removed with it: over-scrubbing a few words is the safe side. The quantifier
// is bounded, so matching stays linear in the line length.
const MEDIA_NAME =
  /[^\n:;,=()"'<>[\]]{0,80}\.(?:mp4|mkv|mov|webm|3gp|avi|jpe?g|png|webp|gif|heic|mrlc|mrlv)\b/gi;
// Device paths may contain spaces too: removed to the end of the line or the
// next closing quote/bracket.
const DEVICE_PATH = /\/(?:data|storage|sdcard|mnt)\/[^\n'")\]]*/g;
const MAX_LINE_CHARS = 4000;
const MAX_TOTAL_CHARS = 256 * 1024;

/** 8.0.0 — the shareable log must not reveal what the user hides: besides
 *  URIs, absolute device paths and any media / vault file name are removed.
 *  Input is length-capped first (per line and in total) so a hostile or huge
 *  message cannot make the scrub slow. */
export function scrubLogText(text: string): string {
  const capped = text.length > MAX_TOTAL_CHARS ? `${text.slice(0, MAX_TOTAL_CHARS)}\n…(cut)` : text;
  return capped
    .split('\n')
    .map((line) => {
      const l = line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…(cut)` : line;
      return stripUriLike(l).replace(DEVICE_PATH, '[path]').replace(MEDIA_NAME, '[file]');
    })
    .join('\n');
}

function scrubOptional(text: string | undefined): string | undefined {
  return text === undefined ? undefined : scrubLogText(text);
}

/** Formats an error the same way it is stored, for on-screen display. */
export function formatCapturedError(entry: StampedError): string {
  const when = new Date(entry.at).toISOString();
  // Scrubbed HERE so every sink (the file, the on-screen error boundary text,
  // anything else that formats an entry) is covered.
  return scrubLogText(
    [
      `${when}`,
      entry.message,
      '--- stack ---',
      truncate(entry.stack, 40),
      '--- component stack ---',
      truncate(entry.componentStack, 40),
    ].join('\n'),
  );
}

/** v6.10.2 (S-11) — SERIALIZED WRITES: two errors firing in the same tick
 *  used to read the SAME stale file and one silently erased the other. Every
 *  append now chains onto the previous write (the read happens only after
 *  the prior write settled), so concurrent appends all land in the file. */
let writeQueue: Promise<void> = Promise.resolve();

export function appendErrorLog(entry: CapturedError): void {
  writeQueue = writeQueue.then(async () => {
    try {
      const file = logFile();
      const previous = file.exists ? await file.text() : '';
      // v6.4 — stamp HERE (callers may be React components whose
      // render scope must stay pure).
      const stamped: StampedError = {
        ...entry,
        message: scrubLogText(entry.message),
        stack: scrubOptional(entry.stack),
        componentStack: scrubOptional(entry.componentStack),
        at: Date.now(),
      };
      let next = `${previous}\n=====\n${formatCapturedError(stamped)}\n`;
      if (next.length > MAX_LOG_CHARS) {
        next = next.slice(next.length - MAX_LOG_CHARS);
      }
      file.write(next);
    } catch {
      // Swallow: diagnostics must never take the app down.
    }
  });
}

/** Resolves once every queued append has settled (tests flush the queue
 *  with this instead of sleeping on a timer). */
export function waitForErrorLogWrites(): Promise<void> {
  return writeQueue;
}

/** Reads the log, scrubs it (older builds wrote unscrubbed entries) and writes
 *  it back when that changed anything. Queued behind every pending append, and
 *  later appends queue behind it, so the rewrite can never erase an entry. */
function cleanLogSerialized(): Promise<string> {
  const task = writeQueue.then(async () => {
    try {
      const file = logFile();
      const text = file.exists ? await file.text() : '';
      const clean = scrubLogText(text);
      if (clean !== text) {
        file.write(clean);
      }
      return clean;
    } catch {
      return '';
    }
  });
  writeQueue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

/** v6.10.2 (S-11) — the share outcome, SPLIT so the caller stops telling
 *  the user «لا يوجد سجل أخطاء بعد» when the log EXISTS but the share sheet
 *  was unavailable or failed. */
type ShareErrorLogResult = 'shared' | 'empty' | 'unavailable';

/** Shares the log file through the system share sheet (text/plain). */
export async function shareErrorLog(): Promise<ShareErrorLogResult> {
  try {
    const text = await cleanLogSerialized();
    if (!text) {
      return 'empty';
    }
    if (!(await Sharing.isAvailableAsync())) {
      return 'unavailable';
    }
    const file = logFile();
    if (!file.exists) {
      file.write(text);
    }
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/plain',
      dialogTitle: 'MyReels error log',
    });
    return 'shared';
  } catch {
    return 'unavailable';
  }
}
