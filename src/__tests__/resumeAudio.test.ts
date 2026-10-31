import {
  RESUME_MUTE_MIN_BACKGROUND_MS,
  shouldMuteOnResume,
  shouldResumePlayback,
} from '../domain/resumeAudio';

describe('shouldMuteOnResume (v2.3.2 — reels audio policy)', () => {
  it('never mutes without a background stint', () => {
    expect(shouldMuteOnResume(null, Date.now())).toBe(false);
  });

  it('does not count transient system sheets (biometric / share dialogs)', () => {
    const at = 1_000_000;
    expect(shouldMuteOnResume(at, at + 300)).toBe(false);
    expect(shouldMuteOnResume(at, at + 1_499)).toBe(false);
  });

  it('mutes after a real background stint', () => {
    const at = 1_000_000;
    expect(shouldMuteOnResume(at, at + RESUME_MUTE_MIN_BACKGROUND_MS)).toBe(true);
    expect(shouldMuteOnResume(at, at + 60_000)).toBe(true);
  });

  it('honors a custom threshold', () => {
    const at = 5_000;
    expect(shouldMuteOnResume(at, at + 2_000, 5_000)).toBe(false);
    expect(shouldMuteOnResume(at, at + 6_000, 5_000)).toBe(true);
  });
});

describe('shouldResumePlayback (v2.3.2 — playback after background)', () => {
  it('resumes only when it was playing, the screen is focused and unlocked', () => {
    expect(shouldResumePlayback(true, true, false)).toBe(true);
  });

  it('never resumes behind another tab (settings/folders) even if it played', () => {
    // This was the reported bug: audio from the reels feed while the user
    // returned to the Settings tab.
    expect(shouldResumePlayback(true, false, false)).toBe(false);
  });

  it('never resumes a paused video', () => {
    expect(shouldResumePlayback(false, true, false)).toBe(false);
    expect(shouldResumePlayback(false, false, false)).toBe(false);
  });

  it('never resumes while the app lock overlay is up', () => {
    expect(shouldResumePlayback(true, true, true)).toBe(false);
  });
});
