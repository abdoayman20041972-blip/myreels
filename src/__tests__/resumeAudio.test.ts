import { shouldResumePlayback } from '../domain/resumeAudio';

/**
 * v3.1 — the resume-mute rule (shouldMuteOnResume) is GONE: the session mute
 * state is never touched on foreground returns, so only the playback-resume
 * rule remains testable here. The mute policy itself lives in
 * stores.test.ts (session-only, no DB) and volumeUnmute.test.ts (volume keys
 * release a muted session).
 */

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
