import { sanitizeFilename } from '../domain/filename';

/**
 * Phase 3 — filename sanitization for file-system writes (share cache copy).
 * Display names must stay raw; only the path-building boundary sanitizes.
 */

describe('sanitizeFilename', () => {
  it('keeps a normal name untouched', () => {
    expect(sanitizeFilename('my video (1).mp4')).toBe('my video (1).mp4');
  });

  it('keeps Arabic names intact (byte-safe, not truncated)', () => {
    const name = 'فيديو العائلة.mp4';
    expect(sanitizeFilename(name)).toBe(name);
  });

  it('replaces path separators instead of creating nested dirs', () => {
    expect(sanitizeFilename('a/b\\c.mp4')).toBe('a_b_c.mp4');
    // Leading '..' is stripped after the separators become underscores.
    expect(sanitizeFilename('../../etc/passwd')).toBe('_.._etc_passwd');
  });

  it('replaces control characters and reserved symbols', () => {
    expect(sanitizeFilename('clip:\u0000*\u007f?.mp4')).toBe('clip_____.mp4');
    expect(sanitizeFilename('what?>"no"|.mkv')).toBe('what___no__.mkv');
  });

  it('falls back when empty, blank, or only dots/unsafe chars', () => {
    expect(sanitizeFilename('')).toBe('video');
    expect(sanitizeFilename('   ')).toBe('video');
    expect(sanitizeFilename('.')).toBe('video');
    expect(sanitizeFilename('///')).toBe('___');
  });

  it('does not produce a hidden file (leading dots stripped)', () => {
    expect(sanitizeFilename('.clip.mp4')).toBe('clip.mp4');
  });

  it('preserves a recognizable extension while truncating a long base', () => {
    const longBase = 'a'.repeat(400);
    const result = sanitizeFilename(`${longBase}.mp4`);
    expect(result.endsWith('.mp4')).toBe(true);
    expect(result.length).toBeLessThan(200);
    // Truncation budget leaves room for the caller's timestamp prefix.
    expect(result.length).toBeLessThanOrEqual(120 + '.mp4'.length);
  });

  it('keeps multi-byte chars under the 255-byte filename limit with a prefix', () => {
    // 4-byte emoji x 300 would be 1200 bytes raw.
    const result = sanitizeFilename('\u{1F600}'.repeat(300) + '.mp4');
    expect(result.endsWith('.mp4')).toBe(true);
    const bytes = [...result].reduce(
      (n, ch) => n + (ch.codePointAt(0)! > 0xffff ? 4 : ch.codePointAt(0)! > 0x7ff ? 2 : 1),
      0,
    );
    // 14 bytes for "1730000000000-" style prefix + name must stay under 255.
    expect(bytes + 14).toBeLessThan(255);
  });

  it('treats a long "extension" as part of the base (keeps inner dots)', () => {
    expect(sanitizeFilename('my.favorite.video')).toBe('my.favorite.video');
  });

  it('honors a custom fallback', () => {
    expect(sanitizeFilename('', 'clip')).toBe('clip');
  });
});
