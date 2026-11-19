import {
  decideOnAppStateChange,
  decideOnPipStop,
  isPipCandidateOnBackground,
  needsManualPipEnter,
  PIP_CONFIRM_TIMEOUT_MS,
  PIP_EXPAND_GRACE_MS,
  shouldEnterPipOnBackground,
  PIP_NATIVE_AUTO_SDK,
} from '@/domain/pip';

/**
 * v6.2 — the pre-Android-12 PiP decision (the user's Android 11 phone:
 * «ميزة pip لا تعمل لاني اندرويد ١١»).
 *
 * v6.10 — the PiP LIFECYCLE decisions: what the feed does with its players
 * on every AppState change, and what it does the moment the PiP window goes
 * away. Backstory: dismissing the PiP window with X delivered the stop
 * event while the app was hidden and NO further AppState event followed, so
 * nothing ever paused the player — the audio kept playing over the home
 * screen.
 */
describe('domain/pip — manual PiP entry below Android 12', () => {
  describe('needsManualPipEnter', () => {
    it('Android 8–11 needs the manual call', () => {
      for (const sdk of [26, 28, 29, 30]) {
        expect(needsManualPipEnter(sdk)).toBe(true);
      }
    });

    it('Android 12+ relies on the native auto-enter', () => {
      for (const sdk of [31, 32, 33, 34, 35]) {
        expect(needsManualPipEnter(sdk)).toBe(false);
      }
    });

    it('the boundary is SDK 31', () => {
      expect(PIP_NATIVE_AUTO_SDK).toBe(31);
    });
  });

  describe('shouldEnterPipOnBackground', () => {
    const base = {
      isActive: true,
      pipEnabled: true,
      playing: true,
      pipSupported: true,
    };

    it('fires on Android 11 with everything on', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(true);
    });

    it('never fires on Android 12+ (the native auto-enter owns it)', () => {
      expect(shouldEnterPipOnBackground(31, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
      expect(shouldEnterPipOnBackground(34, base.isActive, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
    });

    it('a paused video never floats over the home screen', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, false, base.pipSupported)).toBe(false);
    });

    it('respects the user setting', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, false, base.playing, base.pipSupported)).toBe(false);
    });

    it('only the ACTIVE feed item enters PiP', () => {
      expect(shouldEnterPipOnBackground(30, false, base.pipEnabled, base.playing, base.pipSupported)).toBe(false);
    });

    it('devices without the PiP feature are skipped', () => {
      expect(shouldEnterPipOnBackground(30, base.isActive, base.pipEnabled, base.playing, false)).toBe(false);
    });
  });
});

describe('domain/pip v6.10 — isPipCandidateOnBackground (imminent-PiP prediction)', () => {
  it('true for the active, playing item with the setting on and PiP support', () => {
    expect(isPipCandidateOnBackground(true, true, true, true)).toBe(true);
  });

  it('a paused item is never a candidate (screen-off must not keep hands off)', () => {
    expect(isPipCandidateOnBackground(true, true, false, true)).toBe(false);
  });

  it('the user setting gates the prediction', () => {
    expect(isPipCandidateOnBackground(true, false, true, true)).toBe(false);
  });

  it('only the active item predicts a PiP entry', () => {
    expect(isPipCandidateOnBackground(false, true, true, true)).toBe(false);
  });

  it('unsupported devices never predict an entry', () => {
    expect(isPipCandidateOnBackground(true, true, true, false)).toBe(false);
  });

  it('works on ANY Android version (manual 8–11 AND native 12+ auto-enter)', () => {
    // Unlike shouldEnterPipOnBackground there is no SDK gate: on 12+ the
    // system enters PiP on its own during the home swipe, and the feed must
    // still keep its hands off the candidate.
    expect(isPipCandidateOnBackground(true, true, true, true)).toBe(true);
  });
});

describe('domain/pip v6.10 — decideOnAppStateChange (stop/resume policy)', () => {
  it('background WITHOUT PiP stops every player and remembers the playing state', () => {
    expect(decideOnAppStateChange({ state: 'background', pipActive: false, playing: true })).toEqual({
      action: 'stop-all-players',
      wasPlaying: true,
    });
    expect(decideOnAppStateChange({ state: 'background', pipActive: false, playing: false })).toEqual({
      action: 'stop-all-players',
      wasPlaying: false,
    });
  });

  it('background WITH the PiP window up keeps hands off (the window owns playback)', () => {
    expect(decideOnAppStateChange({ state: 'background', pipActive: true, playing: true })).toEqual({
      action: 'keep-pip-playing',
      wasPlaying: true,
    });
  });

  it('foreground with the PiP window still flagged keeps hands off (expand race)', () => {
    // Expand usually delivers onPictureInPictureStop right BEFORE the
    // matching 'active' event; when the order flips, the flag is still up
    // when 'active' lands — the feed must not sweep-pause in between.
    expect(decideOnAppStateChange({ state: 'active', pipActive: true, playing: true })).toEqual({
      action: 'keep-pip-playing',
      wasPlaying: true,
    });
  });

  it('foreground without PiP defers to the resume policy', () => {
    expect(decideOnAppStateChange({ state: 'active', pipActive: false, playing: false })).toEqual({
      action: 'apply-resume-policy',
      wasPlaying: false,
    });
  });

  it('any other non-active state (inactive) is treated like background', () => {
    expect(decideOnAppStateChange({ state: 'inactive', pipActive: false, playing: true })).toEqual({
      action: 'stop-all-players',
      wasPlaying: true,
    });
  });
});

describe('domain/pip v6.10 — decideOnPipStop (dismissal vs expand)', () => {
  it('stop while the app is HIDDEN stops everything (the X button)', () => {
    expect(decideOnPipStop('background')).toBe('stop-all-players');
  });

  it('stop while the app is ACTIVE keeps playing (expand, stop landed after resume)', () => {
    expect(decideOnPipStop('active')).toBe('keep-playing');
  });

  it('unknown states are treated as hidden (fail silent, never keep playing)', () => {
    expect(decideOnPipStop('inactive')).toBe('stop-all-players');
    expect(decideOnPipStop('')).toBe('stop-all-players');
    // AppState.currentState is typed string | null | undefined — both must
    // count as hidden, never as "the user expanded".
    expect(decideOnPipStop(null)).toBe('stop-all-players');
    expect(decideOnPipStop(undefined)).toBe('stop-all-players');
  });
});

describe('domain/pip v6.10 — timing constants', () => {
  it('the expand grace covers the stop-event → active-event gap but not a human relaunch', () => {
    // The gap between the PiP stop callback and the 'active' event on
    // expand is a few dozen ms; a human X-close → launcher → app sequence
    // cannot land inside 1000 ms.
    expect(PIP_EXPAND_GRACE_MS).toBe(1000);
  });

  it('the confirm timeout gives the PiP-start event time to arrive before the sweep', () => {
    // Screen-off fires 'background' with the PiP prediction true but no
    // window ever materializes — everything is swept silent after this
    // window (1s comfortably covers the enterPictureInPicture round trip).
    expect(PIP_CONFIRM_TIMEOUT_MS).toBe(1000);
  });
});
