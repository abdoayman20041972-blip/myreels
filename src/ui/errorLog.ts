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

export type CapturedError = {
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

/** Formats an error the same way it is stored, for on-screen display. */
export function formatCapturedError(entry: StampedError): string {
  const when = new Date(entry.at).toISOString();
  return [
    `${when}`,
    entry.message,
    '--- stack ---',
    truncate(entry.stack, 40),
    '--- component stack ---',
    truncate(entry.componentStack, 40),
  ].join('\n');
}

export function appendErrorLog(entry: CapturedError): void {
  void (async () => {
    try {
      const file = logFile();
      const previous = file.exists ? await file.text() : '';
      // v6.4 — stamp HERE (callers may be React components whose
      // render scope must stay pure).
      const stamped: StampedError = { ...entry, at: Date.now() };
      let next = `${previous}\n=====\n${formatCapturedError(stamped)}\n`;
      if (next.length > MAX_LOG_CHARS) {
        next = next.slice(next.length - MAX_LOG_CHARS);
      }
      file.write(next);
    } catch {
      // Swallow: diagnostics must never take the app down.
    }
  })();
}

async function readErrorLog(): Promise<string> {
  try {
    const file = logFile();
    return file.exists ? await file.text() : '';
  } catch {
    return '';
  }
}

/** Shares the log file through the system share sheet (text/plain). */
export async function shareErrorLog(): Promise<boolean> {
  try {
    const text = await readErrorLog();
    if (!text) {
      return false;
    }
    if (!(await Sharing.isAvailableAsync())) {
      return false;
    }
    const file = logFile();
    if (!file.exists) {
      file.write(text);
    }
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/plain',
      dialogTitle: 'MyReels error log',
    });
    return true;
  } catch {
    return false;
  }
}
