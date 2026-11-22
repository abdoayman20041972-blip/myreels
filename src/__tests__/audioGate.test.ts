import {
  BACKGROUND_SWEEP_INTERVAL_MS,
  PIP_UNCONFIRMED_EXPIRY_MS,
  STALE_PIP_AFTER_ACTIVE_MS,
  isPipFlagStale,
  isPipLive,
  mayPlayAudio,
  shouldSweepSilent,
  type PipSnapshot,
} from '../domain/audioGate';
import {
  enforceAudioPolicy,
  pauseAllPlayers,
  trackPlayer,
  trackedPlayerCount,
} from '../services/playerRegistry';
import { useUiStore } from '../state/uiStore';
import type { VideoPlayer } from 'expo-video';

/**
 * v7.0.0 — audio isolation: «الصوت يشتغل في تبويب آخر» and «الصوت يكمل بعد
 * ما أطلع من التطبيق».
 */
const open = {
  isActiveItem: true,
  screenFocused: true,
  locked: false,
  sheetOpen: false,
};

describe('mayPlayAudio — the gate every player start passes through', () => {
  it('allows the active item of the focused, unlocked screen', () => {
    expect(mayPlayAudio(open)).toBe(true);
  });

  it.each([
    ['a neighbor (not the active item)', { isActiveItem: false }],
    ['another tab / route on top', { screenFocused: false }],
    ['the app-lock overlay up', { locked: true }],
    ['a bottom sheet open', { sheetOpen: true }],
  ])('refuses %s', (_label, patch) => {
    expect(mayPlayAudio({ ...open, ...patch })).toBe(false);
  });
});

describe('background sweep policy', () => {
  it('sweeps silent whenever the app is hidden and no PiP window is up', () => {
    expect(shouldSweepSilent('background', false)).toBe(true);
    expect(shouldSweepSilent('inactive', false)).toBe(true);
  });

  it('leaves a real PiP window alone (its sound is the feature)', () => {
    expect(shouldSweepSilent('background', true)).toBe(false);
  });

  it('never sweeps while the app is in the foreground', () => {
    expect(shouldSweepSilent('active', false)).toBe(false);
    expect(shouldSweepSilent('active', true)).toBe(false);
  });

  it('re-checks repeatedly, not once', () => {
    expect(BACKGROUND_SWEEP_INTERVAL_MS).toBeGreaterThan(0);
    expect(BACKGROUND_SWEEP_INTERVAL_MS).toBeLessThanOrEqual(2000);
  });
});

describe('stale PiP flag', () => {
  it('is stale only when the app is ACTIVE and the flag is still up', () => {
    expect(isPipFlagStale('active', true)).toBe(true);
    expect(isPipFlagStale('active', false)).toBe(false);
    expect(isPipFlagStale('background', true)).toBe(false);
  });

  it('waits longer than the PiP expand race before clearing', () => {
    expect(STALE_PIP_AFTER_ACTIVE_MS).toBeGreaterThan(1000);
  });
});

describe('process-wide player registry', () => {
  const fake = (): VideoPlayer & { pause: jest.Mock } =>
    ({ pause: jest.fn() }) as unknown as VideoPlayer & { pause: jest.Mock };

  it('pauses every tracked player, and stops tracking after untrack', () => {
    const a = fake();
    const b = fake();
    const base = trackedPlayerCount();
    const untrackA = trackPlayer(a);
    trackPlayer(b);
    expect(trackedPlayerCount()).toBe(base + 2);
    pauseAllPlayers();
    expect(a.pause).toHaveBeenCalledTimes(1);
    expect(b.pause).toHaveBeenCalledTimes(1);
    untrackA();
    pauseAllPlayers();
    expect(a.pause).toHaveBeenCalledTimes(1);
    expect(b.pause).toHaveBeenCalledTimes(2);
  });

  it('drops a released player that throws instead of crashing the sweep', () => {
    const dead = fake();
    dead.pause.mockImplementation(() => {
      throw new Error('released');
    });
    const live = fake();
    const base = trackedPlayerCount();
    trackPlayer(dead);
    trackPlayer(live);
    expect(() => pauseAllPlayers()).not.toThrow();
    expect(live.pause).toHaveBeenCalled();
    expect(trackedPlayerCount()).toBe(base + 1);
  });
});

describe('enforceAudioPolicy (v7.0.1 watchdog)', () => {
  it('silences only players that are playing while not allowed', () => {
    const { enforceAudioPolicy } = require('../services/playerRegistry');
    const mk = (playing: boolean) => ({ playing, pause: jest.fn() }) as never as { playing: boolean; pause: jest.Mock };
    const bad = mk(true);
    const okPlaying = mk(true);
    const badButPaused = mk(false);
    const untrackers = [
      trackPlayer(bad as never, () => false),
      trackPlayer(okPlaying as never, () => true),
      trackPlayer(badButPaused as never, () => false),
    ];
    expect(enforceAudioPolicy()).toBe(1);
    expect(bad.pause).toHaveBeenCalledTimes(1);
    expect(okPlaying.pause).not.toHaveBeenCalled();
    expect(badButPaused.pause).not.toHaveBeenCalled();
    untrackers.forEach((u) => u());
  });
});

/**
 * v7.0.4 — the phantom-PiP fix. «الصوت يكمل بعد ما أطلع من التطبيق»:
 * the manual pre-Android-12 entry arms pipActive OPTIMISTICALLY; on OEMs
 * where the window never appears (and the promise never rejects), that flag
 * used to stand the native pause, the background sweep AND the watchdog down
 * forever. Now only a CONFIRMED window (real onPictureInPictureStart) is
 * trusted indefinitely; an unconfirmed arm expires.
 */
describe('isPipLive — the verified, time-bounded PiP truth (v7.0.4)', () => {
  const arm = (over: Partial<PipSnapshot> = {}): PipSnapshot => ({
    pipActive: true,
    pipConfirmed: false,
    pipSetAt: 10_000,
    ...over,
  });

  it('no flag, no window', () => {
    expect(isPipLive(Date.now(), { pipActive: false, pipConfirmed: false, pipSetAt: 0 })).toBe(false);
  });

  it('a fresh unconfirmed arm counts (the entry is in flight — must not be raced)', () => {
    expect(isPipLive(10_000 + 1, arm())).toBe(true);
    expect(isPipLive(10_000 + PIP_UNCONFIRMED_EXPIRY_MS, arm())).toBe(true);
  });

  it('an unconfirmed arm that outlived the expiry is a phantom — not live', () => {
    expect(isPipLive(10_000 + PIP_UNCONFIRMED_EXPIRY_MS + 1, arm())).toBe(false);
    expect(isPipLive(10_000 + 60_000, arm())).toBe(false);
  });

  it('a CONFIRMED window stays live forever (its sound is the feature)', () => {
    expect(isPipLive(10_000 + 60_000, arm({ pipConfirmed: true }))).toBe(true);
  });

  it('bounds the worst-case stray audio to the expiry window', () => {
    expect(PIP_UNCONFIRMED_EXPIRY_MS).toBeGreaterThan(0);
    expect(PIP_UNCONFIRMED_EXPIRY_MS).toBeLessThanOrEqual(3000);
  });
});

describe('watchdog vs a phantom PiP flag (v7.0.4)', () => {
  const mk = (): { playing: boolean; pause: jest.Mock } =>
    ({ playing: true, pause: jest.fn() }) as never as { playing: boolean; pause: jest.Mock };

  it('silences a player kept alive only by an EXPIRED unconfirmed flag', () => {
    // The manual entry armed the flag 3 s ago; no start event ever came.
    const snap: PipSnapshot = {
      pipActive: true,
      pipConfirmed: false,
      pipSetAt: Date.now() - (PIP_UNCONFIRMED_EXPIRY_MS + 1000),
    };
    const phantom = mk();
    const untrack = trackPlayer(phantom as never, () => isPipLive(Date.now(), snap));
    expect(enforceAudioPolicy()).toBeGreaterThanOrEqual(1);
    expect(phantom.pause).toHaveBeenCalledTimes(1);
    untrack();
  });

  it('lets a CONFIRMED PiP window keep its player audible', () => {
    const confirmed = mk();
    const untrack = trackPlayer(confirmed as never, () =>
      isPipLive(Date.now(), {
        pipActive: true,
        pipConfirmed: true,
        pipSetAt: Date.now() - 60_000,
      }),
    );
    const silenced = enforceAudioPolicy();
    // Other suites clean up after themselves; nothing of ours may be silenced.
    expect(confirmed.pause).not.toHaveBeenCalled();
    expect(silenced).toBe(0);
    untrack();
  });

  it('a fresh unconfirmed arm is still exempt (legit slow entry in flight)', () => {
    const inFlight = mk();
    const untrack = trackPlayer(inFlight as never, () =>
      isPipLive(Date.now(), { pipActive: true, pipConfirmed: false, pipSetAt: Date.now() - 200 }),
    );
    enforceAudioPolicy();
    expect(inFlight.pause).not.toHaveBeenCalled();
    untrack();
  });
});

describe('uiStore PiP flag bookkeeping (v7.0.4)', () => {
  it('optimistic arm is unconfirmed and stamped; the start event confirms; stop clears', () => {
    const store = useUiStore.getState();
    const wasActive = store.pipActive;
    store.setPipActive(false); // clean slate (no transition when already down)

    store.setPipActive(true); // manual entry — OPTIMISTIC
    let s = useUiStore.getState();
    expect(s.pipActive).toBe(true);
    expect(s.pipConfirmed).toBe(false);
    expect(s.pipSetAt).toBeGreaterThan(0);

    s.setPipActive(true, true); // the REAL onPictureInPictureStart
    expect(useUiStore.getState().pipConfirmed).toBe(true);

    useUiStore.getState().setPipActive(true); // a stray optimistic arm must NOT downgrade
    expect(useUiStore.getState().pipConfirmed).toBe(true);

    useUiStore.getState().setPipActive(false); // the window went away
    s = useUiStore.getState();
    expect(s.pipActive).toBe(false);
    expect(s.pipConfirmed).toBe(false);
    expect(s.pipSetAt).toBe(0);

    if (wasActive) {
      useUiStore.getState().setPipActive(true);
    }
  });

  it('clearing an already-down flag never fires a phantom transition', () => {
    const before = useUiStore.getState().pipActive;
    if (before) {
      return; // only meaningful from the down state
    }
    useUiStore.getState().setPipActive(false);
    expect(useUiStore.getState().pipActive).toBe(false);
    useUiStore.getState().setPipActive(false);
    expect(useUiStore.getState().pipActive).toBe(false);
  });
});
