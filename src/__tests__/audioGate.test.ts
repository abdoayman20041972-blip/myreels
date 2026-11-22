import {
  BACKGROUND_SWEEP_INTERVAL_MS,
  STALE_PIP_AFTER_ACTIVE_MS,
  isPipFlagStale,
  mayPlayAudio,
  shouldSweepSilent,
} from '../domain/audioGate';
import {
  pauseAllPlayers,
  trackPlayer,
  trackedPlayerCount,
} from '../services/playerRegistry';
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
