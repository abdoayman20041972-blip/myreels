import { displayVideoName } from '../domain/displayName';

describe('displayVideoName (v6.7 feed caption)', () => {
  it('strips well-known media extensions', () => {
    expect(displayVideoName('video-1793334439676.mp4')).toBe('video-1793334439676');
    expect(displayVideoName('IMG_2048.MOV')).toBe('IMG_2048');
    expect(displayVideoName('holiday.mkv')).toBe('holiday');
    expect(displayVideoName('clip.webm')).toBe('clip');
    expect(displayVideoName('old.3GP')).toBe('old');
  });

  it('keeps non-media trailing segments (dates, versions, words)', () => {
    expect(displayVideoName('clip.2026.11.17')).toBe('clip.2026.11.17');
    expect(displayVideoName('my.video')).toBe('my.video');
    expect(displayVideoName('take.2')).toBe('take.2');
  });

  it('passes names without an extension through untouched', () => {
    expect(displayVideoName('video-1793334439676')).toBe('video-1793334439676');
    expect(displayVideoName('مقطع الشاطئ')).toBe('مقطع الشاطئ');
  });

  it('handles dot edge cases: hidden files and trailing dots', () => {
    expect(displayVideoName('.mp4')).toBe('.mp4');
    expect(displayVideoName('clip.')).toBe('clip.');
  });

  it('trims surrounding whitespace and survives empty input', () => {
    expect(displayVideoName('  clip.mp4  ')).toBe('clip');
    expect(displayVideoName('')).toBe('');
  });
});
