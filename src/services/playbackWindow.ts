import { AppState } from 'react-native';
import { toError } from '@/domain/toError';
import { canPrefetch } from '@/domain/playbackBudget';
import { pickLargeEncryptedVideos, LARGE_VIDEO_FREE_RESERVE_BYTES } from '@/domain/playbackCache';
import { isLibraryVisible } from '@/domain/visibility';
import { useLibraryStore } from '@/state/libraryStore';
import { hasEnoughSpace } from '@/domain/videoCrypto';
import {
  PLAYBACK_CACHE_DEFAULTS,
  normalizePlaybackCacheConfig,
  type PlaybackCacheConfig,
  type PlaybackWindowBounds,
} from '@/domain/playbackCache';
import { getPlaybackCacheConfig } from '@/services/storageSettings';
import { useLockStore } from '@/state/lockStore';
import { useDecoyStore } from '@/state/decoyStore';
import { useWarmStore } from '@/state/warmStore';
import { hasEncryptedThumb, makeEncryptedThumb } from '@/services/encryptedThumbs';
import { appendErrorLog } from '@/ui/errorLog';
import { privateFileExists } from '@/services/privateStore';
import {
  decryptVideoForPlayback,
  deletePlaybackFile,
  fileBytes,
  freeDiskBytes,
  markPlaybackInUse,
  onForceWipe,
  setSpaceReclaimer,
} from '@/services/videoCrypto';

/**
 * Decrypted-copy window for encrypted videos.
 *
 * The feed asks for the ids around the current video (one to three per side,
 * priority order); the ACTIVE item additionally "demands" its own. Rules:
 *  - the demanded (current) video decrypts at once and a running prefetch is
 *    cancelled so it never competes with it; prefetch starts only when no
 *    demanded video is still waiting, and only ONE prefetch runs at a time;
 *  - a copy that leaves the window is cancelled (running) or deleted (ready);
 *  - locked, or a force wipe (lock/background): everything is dropped, the
 *    window refills only while unlocked.
 */

export type WindowSnap = {
  uri: string | null;
  phase: 'idle' | 'decrypting' | 'ready' | 'error';
  progress: number;
  lost?: boolean;
  detail?: string;
  /** Error only: a readable cause for the UI (see features/feed/playFailureText). */
  failure?: PlayFailure;
};

export type PlayFailure =
  | { kind: 'no-space'; neededBytes: number; freeBytes: number }
  | { kind: 'key-unavailable' };

type Item = { id: string; encUri: string };
type Run = { cancelled: boolean };
type Entry = {
  id: string;
  encUri: string;
  status: 'queued' | 'running' | 'ready' | 'error';
  run: Run | null;
  progress: number;
  uri: string | null;
  /** Encrypted size when the decrypt started (budget accounting). */
  bytes: number;
  skipLogged?: boolean;
  lost?: boolean;
  detail?: string;
  failure?: PlayFailure;
  /** When the current video began waiting for a cancelled prefetch to wind down. */
  waitSince?: number;
  waitTimer?: ReturnType<typeof setTimeout>;
  /** Settles when the running decrypt has fully wound down (its .part gone). */
  finished?: Promise<void>;
  snap: WindowSnap;
};

/** Longest the current video waits for a cancelled prefetch to delete its
 *  `.part` before it starts anyway (a decrypt that never settles must not
 *  block playback). */
export const WIND_DOWN_MAX_MS = 3000;

const IDLE: WindowSnap = { uri: null, phase: 'idle', progress: 0 };

/**
 * 8.2.0 — WARM BEFORE THE PASSWORD.
 *
 * The first video he is likely to open is decrypted while the lock screen is
 * still up, so the password buys him a video that starts at once instead of a
 * progress bar. Decryption is PREPARATION ONLY: while locked, nothing else
 * may decrypt, nothing is demanded, and playback is still behind the gate.
 *
 * The plaintext is treated as radioactive:
 *  - at most `warmMax` entries (8.3.0: 0 by default — nothing is decrypted
 *    behind the lock screen unless he turns it back on), and only through the
 *    normal canPrefetch budget;
 *  - wiped on a force wipe, on the FIRST decoy-session moment (its id may be a
 *    private/hidden video a decoy session must never show), and after a few
 *    wrong unlock attempts;
 *  - after the password it survives only until a feed claims it (the ready
 *    copy is reused, which is the whole point) or WARM_GRACE_MS passes.
 */
const WARM_GRACE_MS = 90_000;

/**
 * 8.3.0 — the LIVE playback-cache policy. Loaded once at boot from the
 * settings table and replaced in memory whenever the user changes it, so a new
 * preset takes effect at once instead of at the next launch.
 */
let cacheConfig: PlaybackCacheConfig = { ...PLAYBACK_CACHE_DEFAULTS };
const configSubs = new Set<() => void>();

export function getLiveCacheConfig(): PlaybackCacheConfig {
  return cacheConfig;
}

/** The bounds the feed should use for its window right now. */
export function getPlaybackBounds(): PlaybackWindowBounds {
  return { before: cacheConfig.before, after: cacheConfig.after };
}

export function subscribePlaybackConfig(cb: () => void): () => void {
  configSubs.add(cb);
  return () => {
    configSubs.delete(cb);
  };
}

/** Does backgrounding/locking wipe the decrypted playback temps? Default ON. */
export function isAutoClearPlayCacheEnabled(): boolean {
  return cacheConfig.autoClearOnExit;
}

function publishConfig(): void {
  for (const cb of [...configSubs]) {
    cb();
  }
}

/**
 * Applies a new policy NOW: excess warm entries are dropped (their plaintext
 * goes with them) and ready neighbour copies outside the new window are
 * released. A copy a player is holding (`demands`) is never touched.
 */
export function updatePlaybackWindowConfig(
  patch: Partial<PlaybackCacheConfig>,
): PlaybackCacheConfig {
  const next = normalizePlaybackCacheConfig({ ...cacheConfig, ...patch });
  const warmShrank = next.warmMax < cacheConfig.warmMax || next.warmMax < warmItems.length;
  // Only a NARROWER window makes a ready copy useless. Widening it, or changing
  // the warm/auto-clear knobs, used to evict every ready neighbour and decrypt
  // them all again for nothing.
  const windowShrank = next.before < cacheConfig.before || next.after < cacheConfig.after;
  cacheConfig = next;
  if (warmShrank) {
    clearWarmTimer();
    if (next.warmMax === 0) {
      warmItems = [];
    } else if (warmItems.length > next.warmMax) {
      warmItems = warmItems.slice(0, next.warmMax);
    }
    publishWarm();
  }
  if (windowShrank) {
    evictPrefetched();
  }
  publishConfig();
  pump();
  return next;
}

/** Boot: read the stored policy (best effort; the defaults stand on failure). */
export async function loadPlaybackCacheConfig(): Promise<PlaybackCacheConfig> {
  try {
    cacheConfig = await getPlaybackCacheConfig();
  } catch {
    cacheConfig = { ...PLAYBACK_CACHE_DEFAULTS };
  }
  publishConfig();
  pump();
  return cacheConfig;
}

let warmItems: Item[] = [];
/**
 * 8.3.5 — set when the warm entries were made for the LARGE-video preparation:
 * those are expensive to rebuild, so the post-unlock grace timer must not throw
 * them away. A lock, a backgrounding (force wipe) or a decoy session still
 * drops them like everything else.
 */
let warmPersistent = false;
let warmTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * 8.2.0 — publish the warm state so the LOCK SCREEN can show that the first
 * video is being prepared (he could not tell it was happening at all). The
 * gate reads state/warmStore, never this module.
 */
function publishWarm(): void {
  const id = warmItems[0]?.id ?? null;
  if (!id) {
    useWarmStore.getState().setWarm(null, 'idle');
    return;
  }
  const entry = entries.get(id);
  const phase =
    entry?.status === 'ready'
      ? 'ready'
      : entry?.status === 'running' || entry?.status === 'queued'
        ? 'decrypting'
        : 'idle';
  useWarmStore.getState().setWarm(id, phase);
}

function clearWarmTimer(): void {
  if (warmTimer) {
    clearTimeout(warmTimer);
    warmTimer = null;
  }
}

const entries = new Map<string, Entry>();
const owners = new Map<number, Item[]>();
const demands = new Map<string, string>();
const subs = new Map<string, Set<() => void>>();
const isLocked = (): boolean => useLockStore.getState().locked;

function notify(id: string): void {
  for (const cb of [...(subs.get(id) ?? [])]) {
    cb();
  }
}

function publish(e: Entry): void {
  const demanded = demands.has(e.id);
  let snap: WindowSnap;
  if (e.status === 'ready') {
    snap = { uri: e.uri, phase: 'ready', progress: 1 };
  } else if (e.status === 'error') {
    snap = {
      uri: null,
      phase: 'error',
      progress: 0,
      lost: e.lost,
      detail: e.detail,
      failure: e.failure,
    };
  } else if (e.status === 'running' || demanded) {
    snap = { uri: null, phase: 'decrypting', progress: e.progress };
  } else {
    snap = IDLE;
  }
  e.snap = snap;
  notify(e.id);
  if (warmItems.some((w) => w.id === e.id)) {
    publishWarm();
  }
}

function clearWait(e: Entry): void {
  e.waitSince = undefined;
  if (e.waitTimer) {
    clearTimeout(e.waitTimer);
    e.waitTimer = undefined;
  }
}

function teardown(e: Entry): void {
  clearWait(e);
  if (e.run) {
    e.run.cancelled = true;
  }
  if (e.uri) {
    deletePlaybackFile(e.uri);
  }
}

function desired(): Item[] {
  // Locked: the warm entries are the ONLY thing allowed to decrypt. Everything
  // else (a feed's window, a demand) is ignored until the password is in.
  if (isLocked()) {
    return [...warmItems];
  }
  const out: Item[] = [];
  const seen = new Set<string>();
  const add = (item: Item): void => {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  };
  for (const [id, encUri] of demands) {
    add({ id, encUri });
  }
  for (const list of owners.values()) {
    list.forEach(add);
  }
  // After the password: the warm entries stay in the window until a real feed
  // window claims them (same id + encUri keeps the ready copy) or the grace
  // timer drops them.
  for (const item of warmItems) {
    add(item);
  }
  return out;
}

function start(e: Entry): void {
  const run: Run = { cancelled: false };
  e.run = run;
  e.status = 'running';
  e.progress = 0;
  const size = fileBytes(e.encUri);
  e.bytes = Number.isFinite(size) ? size : 0;
  e.failure = undefined;
  publish(e);
  const job = decryptVideoForPlayback(e.encUri, e.id, {
    shouldCancel: () => run.cancelled,
    onProgress: (done, total) => {
      if (!run.cancelled && total > 0 && demands.has(e.id)) {
        e.progress = done / total;
        publish(e);
      }
    },
  }).then((res) => {
    const alive = entries.get(e.id) === e && e.run === run;
    if (res.ok && (!alive || run.cancelled)) {
      deletePlaybackFile(res.uri);
    }
    if (!alive) {
      pump();
      return;
    }
    e.run = null;
    if (run.cancelled || (!res.ok && res.reason === 'cancelled')) {
      e.status = 'queued'; // preempted by the current video: retried later
      publish(e);
    } else if (res.ok) {
      markPlaybackInUse(res.uri);
      e.uri = res.uri;
      e.status = 'ready';
      publish(e);
      // Already-encrypted videos get their (encrypted) thumbnail the first
      // time their temp copy exists; the copy is deleted as usual.
      if (!hasEncryptedThumb(e.id)) {
        void makeEncryptedThumb(e.id, res.uri);
      }
    } else {
      appendErrorLog({
        message: `[playback] decrypt failed: reason=${res.reason} message=${res.message ?? '-'} exists=${privateFileExists(e.encUri)}`,
        at: Date.now(),
      });
      e.status = 'error';
      e.lost = !privateFileExists(e.encUri);
      e.detail = `decrypt: ${res.reason}${res.message ? ` — ${res.message}` : ''}`;
      e.failure =
        res.reason === 'no-space'
          ? {
              kind: 'no-space',
              neededBytes: res.neededBytes ?? e.bytes,
              freeBytes: res.freeBytes ?? Number.NaN,
            }
          : res.reason === 'key-unavailable'
            ? { kind: 'key-unavailable' }
            : undefined;
      publish(e);
    }
    pump();
  }).catch((error: unknown) => {
    // The engine returns failures instead of throwing, but a synchronous
    // throw (cache-dir creation, File constructor) or a regression must not
    // wedge the window: without this catch the entry stayed 'running'
    // forever and pump() refused to start anything else all session.
    const err = toError(error);
    appendErrorLog({
      message: `[playback] decrypt threw: ${err.message}`,
      stack: err.stack,
      at: Date.now(),
    });
    const alive = entries.get(e.id) === e && e.run === run;
    if (alive) {
      e.run = null;
      if (run.cancelled) {
        e.status = 'queued';
      } else {
        e.status = 'error';
        e.lost = !privateFileExists(e.encUri);
        e.detail = `decrypt threw: ${err.message}`;
      }
      publish(e);
    }
    pump();
  });
  e.finished = job.then(
    () => undefined,
    () => undefined,
  );
}

/** Deletes the READY copies of videos nobody is watching (they decrypt again
 *  later, budget permitting). Never touches the demanded video's copy. */
function evictPrefetched(): void {
  for (const e of entries.values()) {
    if (e.status === 'ready' && !demands.has(e.id)) {
      if (e.uri) {
        deletePlaybackFile(e.uri);
      }
      e.uri = null;
      e.status = 'queued';
      publish(e);
    }
  }
}

/**
 * For callers outside the window (share / save materialize): give the disk
 * back. Releases the ready neighbour copies, cancels running prefetches and
 * waits (bounded) until they have deleted their `.part`. The current video's
 * copy is never touched.
 */
async function reclaimForSpace(): Promise<void> {
  evictPrefetched();
  const running = [...entries.values()].filter((x) => x.status === 'running' && !demands.has(x.id));
  for (const x of running) {
    if (x.run) {
      x.run.cancelled = true;
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(running.map((x) => x.finished)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, 3000);
    }),
  ]);
  if (timer) {
    clearTimeout(timer);
  }
}

setSpaceReclaimer(reclaimForSpace);

function dropAll(): void {
  const all = [...entries.values()];
  entries.clear();
  for (const e of all) {
    teardown(e);
  }
  for (const e of all) {
    e.snap = IDLE;
    notify(e.id);
  }
  publishWarm();
}

// Full-review fix 4 — backgrounding force-wipes the decrypted temps now.
// While backgrounded the window must NOT refill (that would re-decrypt the
// plaintext the wipe just removed); it refills on the return to active.
let appInForeground = AppState.currentState !== 'background';
AppState.addEventListener('change', (state) => {
  appInForeground = state !== 'background';
  if (appInForeground) {
    pump();
  }
});

function pump(): void {
  if (isLocked() && warmItems.length === 0) {
    if (entries.size > 0) {
      dropAll();
    }
    return;
  }
  if (!appInForeground) {
    return;
  }
  const want = desired();
  // leave the window: cancel or delete
  for (const [id, e] of [...entries]) {
    const w = want.find((x) => x.id === id);
    if (!w || w.encUri !== e.encUri) {
      entries.delete(id);
      teardown(e);
      e.snap = IDLE;
      notify(id);
    }
  }
  for (const w of want) {
    if (!entries.has(w.id)) {
      const e: Entry = {
        id: w.id,
        encUri: w.encUri,
        status: 'queued',
        run: null,
        progress: 0,
        uri: null,
        bytes: 0,
        snap: IDLE,
      };
      entries.set(w.id, e);
      publish(e);
    }
  }
  const demandedPending = want.some((w) => {
    const e = entries.get(w.id);
    return demands.has(w.id) && e != null && (e.status === 'queued' || e.status === 'running');
  });
  if (demandedPending) {
    // the current video comes first: preempt any running prefetch
    for (const w of want) {
      const e = entries.get(w.id);
      if (e && !demands.has(w.id) && e.status === 'running' && e.run) {
        e.run.cancelled = true;
      }
    }
    for (const w of want) {
      const e = entries.get(w.id);
      if (e && demands.has(w.id) && e.status === 'queued') {
        // The current video outranks the prefetched neighbours: when it does
        // not fit the free space, their decrypted copies are released first.
        const size = fileBytes(e.encUri);
        const free = freeDiskBytes();
        if (Number.isFinite(size) && Number.isFinite(free) && !hasEnoughSpace(free, size)) {
          evictPrefetched();
          // A prefetch that is still writing (cancelled above) holds space until
          // its decrypt has wound down and deleted its `.part`. Wait for it:
          // pump() runs again when that run settles. Starting now would read a
          // too-small free space and fail the current video for nothing.
          const winding = [...entries.values()].some(
            (x) => x.status === 'running' && !demands.has(x.id),
          );
          if (winding) {
            const now = Date.now();
            e.waitSince ??= now;
            const waited = now - e.waitSince;
            if (waited < WIND_DOWN_MAX_MS) {
              if (!e.waitTimer) {
                e.waitTimer = setTimeout(() => {
                  e.waitTimer = undefined;
                  pump();
                }, WIND_DOWN_MAX_MS - waited + 5);
              }
              continue;
            }
            appendErrorLog({
              message: `[playback] cancelled prefetch did not wind down within ${WIND_DOWN_MAX_MS} ms; starting the current video anyway`,
              at: Date.now(),
            });
          }
        }
        clearWait(e);
        start(e);
      }
    }
    return;
  }
  const anyRunning = [...entries.values()].some((e) => e.status === 'running');
  if (anyRunning) {
    return;
  }
  // Prefetch only what fits the budget (domain/playbackBudget). A neighbour
  // that does not fit stays queued and is reconsidered on every pump (a copy
  // leaving the window or freed space makes room); the next one may be smaller.
  let held = 0;
  for (const e of entries.values()) {
    if (e.status === 'ready') {
      held += e.bytes;
    }
  }
  for (const w of want) {
    const e = entries.get(w.id);
    if (e && e.status === 'queued') {
      const size = fileBytes(e.encUri);
      if (!canPrefetch({ videoBytes: size, heldBytes: held, freeBytes: freeDiskBytes() })) {
        if (!e.skipLogged) {
          e.skipLogged = true;
          appendErrorLog({
            message: `[playback] prefetch skipped (size=${size} held=${held} free=${freeDiskBytes()}): decrypted on demand only`,
            at: Date.now(),
          });
        }
        continue;
      }
      start(e);
      return;
    }
  }
}

let nextOwner = 1;
export function newWindowOwner(): number {
  nextOwner += 1;
  return nextOwner;
}

/** A feed's window, in priority order (encrypted rows only). */
export function setWindow(owner: number, items: Item[]): void {
  if (items.length > 0 && warmItems.length > 0) {
    // The feed is here and it owns the window now. A warm copy that is in its
    // list keeps its id + encUri and survives as the READY first video; the
    // rest is evicted by the normal leave-the-window rule below.
    warmItems = [];
    clearWarmTimer();
  }
  if (items.length === 0) {
    owners.delete(owner);
  } else {
    owners.set(owner, items);
  }
  pump();
}

/** The ACTIVE item needs its copy now. Returns the release function. */
export function demand(id: string, encUri: string): () => void {
  demands.set(id, encUri);
  const e = entries.get(id);
  if (e && e.status === 'error') {
    e.status = 'queued'; // a fresh demand retries a failed prefetch
  }
  pump();
  return () => {
    if (demands.get(id) === encUri) {
      demands.delete(id);
      // During a swipe the outgoing video may still have been demanded when
      // the incoming one failed for lack of room. Its demand has ended now
      // (its copy becomes evictable), so retry such a failure automatically.
      for (const x of entries.values()) {
        if (x.status === 'error' && x.failure?.kind === 'no-space' && demands.has(x.id)) {
          x.status = 'queued';
        }
      }
      const cur = entries.get(id);
      if (cur) {
        publish(cur);
      }
      pump();
    }
  };
}

export function getWindowSnapshot(id: string | null): WindowSnap {
  return (id ? entries.get(id)?.snap : null) ?? IDLE;
}

export function subscribeWindow(id: string | null, cb: () => void): () => void {
  if (!id) {
    return () => {};
  }
  const set = subs.get(id) ?? new Set();
  set.add(cb);
  subs.set(id, set);
  return () => {
    set.delete(cb);
  };
}

/**
 * 8.2.0 — decrypt these while the lock screen is still up (preparation only).
 * Capped at the live `warmMax` (0 = off, the 8.3.0 default); the normal budget
 * rule (canPrefetch) still decides whether a copy is made at all.
 */
export function warmBeforeUnlock(items: readonly Item[]): void {
  clearWarmTimer();
  const seen = new Set<string>();
  warmItems = [];
  const warmMax = cacheConfig.warmMax;
  if (warmMax <= 0) {
    // 8.3.0 — OFF by default: nothing is decrypted while the lock screen is up.
    publishWarm();
    pump();
    return;
  }
  for (const item of items) {
    if (warmItems.length >= warmMax) {
      break;
    }
    if (!seen.has(item.id)) {
      seen.add(item.id);
      warmItems.push({ id: item.id, encUri: item.encUri });
    }
  }
  publishWarm();
  pump();
}

/** Drops the warm flag AND its plaintext (teardown deletes the file). */
export function clearWarmBeforeUnlock(): void {
  clearWarmTimer();
  warmPersistent = false;
  if (warmItems.length === 0) {
    return;
  }
  warmItems = [];
  publishWarm();
  pump();
}

/** test hook */
export function resetPlaybackWindowForTests(): void {
  clearWarmTimer();
  warmItems = [];
  dropAll();
  owners.clear();
  demands.clear();
  subs.clear();
  configSubs.clear();
  cacheConfig = { ...PLAYBACK_CACHE_DEFAULTS };
}

onForceWipe(() => {
  // the files are already gone: forget them; refill only while unlocked
  clearWarmTimer();
  warmPersistent = false;
  warmItems = [];
  dropAll();
  pump();
});

// A decoy session must never inherit the real session's plaintext: the warm
// target may be a private/hidden video the decoy is supposed to hide. Wipe it
// the moment the decoy starts, before anything else in that session runs.
useDecoyStore.subscribe((state) => {
  if (state.active) {
    clearWarmBeforeUnlock();
  }
});

useLockStore.subscribe(() => {
  if (!isLocked()) {
    // 8.3.5 — the password is in: prepare the videos larger than 100 MB, which
    // the prefetch budget can never touch (they are above its per-video cap).
    warmLargeEncryptedVideos();
  }
  if (!isLocked() && warmItems.length > 0 && !warmPersistent) {
    // The password is in: the copy stays usable for the feed, but only for a
    // bounded grace period in case he never opens it.
    clearWarmTimer();
    warmTimer = setTimeout(() => {
      warmTimer = null;
      warmItems = [];
      pump();
    }, WARM_GRACE_MS);
  }
  pump();
});

/**
 * 8.3.5 — prepares the encrypted videos larger than 100 MB after the password
 * (his request: «الفيديوهات فوق 100 ميجا تتفك بعد القفل عشان تبقى جاهزة»).
 * Runs only while unlocked, never in a decoy session, at most two videos, and
 * only when the free space still leaves the reserve afterwards. Returns the
 * ids it queued.
 */
export function warmLargeEncryptedVideos(): string[] {
  if (isLocked() || useDecoyStore.getState().active) {
    return [];
  }
  const rows = [...useLibraryStore.getState().videos.values()].map((row) => ({
    id: row.id,
    uri: row.uri,
    sizeBytes: typeof row.size_bytes === 'number' ? row.size_bytes : 0,
    isEncrypted: row.is_encrypted === 1,
    visible: isLibraryVisible(row),
    missing: row.is_missing === 1,
    createdAt: row.file_created_at ?? 0,
  }));
  const picked = pickLargeEncryptedVideos(rows);
  if (picked.length === 0) {
    return [];
  }
  let free = freeDiskBytes();
  const queued: string[] = [];
  for (const row of picked) {
    if (warmItems.some((item) => item.id === row.id)) {
      continue;
    }
    const bytes = row.sizeBytes;
    if (!Number.isFinite(free) || !(bytes > 0)) {
      continue;
    }
    if (free - bytes < LARGE_VIDEO_FREE_RESERVE_BYTES) {
      appendErrorLog({
        message: `[playback] large-video warm skipped (needs ${bytes}, free ${free})`,
        at: Date.now(),
      });
      continue;
    }
    warmItems.push({ id: row.id, encUri: row.uri });
    free -= bytes;
    queued.push(row.id);
  }
  if (queued.length > 0) {
    warmPersistent = true;
    publishWarm();
    pump();
  }
  return queued;
}
