import {
  formatDateArabic,
  formatDateTimeArabic,
  normalizeEpochMs,
} from '@/domain/timestamp';

/**
 * v6.5.2 — the timestamp hygiene that fixed the corrupted Video Info date
 * (year ٤٩۳۹۳) and the glued "time+date" strings.
 */

describe('normalizeEpochMs', () => {
  it('lifts a plain seconds epoch to milliseconds', () => {
    expect(normalizeEpochMs(1_736_800_000)).toBe(1_736_800_000_000);
  });

  it('keeps a real milliseconds epoch as-is', () => {
    expect(normalizeEpochMs(1_736_800_000_000)).toBe(1_736_800_000_000);
  });

  it('undoes the corrupted seconds×1000-of-milliseconds rows', () => {
    // A provider that already reported ms, then the old ×1000 write path.
    expect(normalizeEpochMs(1_496_600_000_000 * 1000)).toBe(1_496_600_000_000);
  });

  it('undoes even a double corruption', () => {
    expect(normalizeEpochMs(1_736_800_000_000 * 1000 * 1000)).toBe(1_736_800_000_000);
  });

  it('maps zero, negative, NaN and Infinity to 0', () => {
    expect(normalizeEpochMs(0)).toBe(0);
    expect(normalizeEpochMs(-5)).toBe(0);
    expect(normalizeEpochMs(Number.NaN)).toBe(0);
    expect(normalizeEpochMs(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('formatDateArabic', () => {
  it('renders the requested 2026/11/17 shape', () => {
    expect(formatDateArabic(new Date(2026, 10, 17, 13, 51).getTime())).toBe('2026/11/17');
  });

  it('renders the same output for a corrupted (×1000) copy of the same moment', () => {
    const clean = new Date(2026, 10, 17, 13, 51).getTime();
    expect(formatDateArabic(clean * 1000)).toBe('2026/11/17');
  });

  it('renders the same output for a seconds copy of the same moment', () => {
    const ms = new Date(2026, 10, 17, 13, 51).getTime();
    expect(formatDateArabic(Math.round(ms / 1000))).toBe('2026/11/17');
  });

  it('returns a dash for unusable values', () => {
    expect(formatDateArabic(0)).toBe('-');
    expect(formatDateArabic(-1)).toBe('-');
  });
});

describe('formatDateTimeArabic', () => {
  it('separates date and time with an em-dash: 2026/11/17 — 1:51 م', () => {
    expect(formatDateTimeArabic(new Date(2026, 10, 17, 13, 51).getTime())).toBe(
      '2026/11/17 — 1:51 م',
    );
  });

  it('uses ص before noon and keeps 12-hour conventions (12 ص / 12 م)', () => {
    expect(formatDateTimeArabic(new Date(2026, 10, 17, 2, 5).getTime())).toBe('2026/11/17 — 2:05 ص');
    expect(formatDateTimeArabic(new Date(2026, 10, 17, 0, 0).getTime())).toBe('2026/11/17 — 12:00 ص');
    expect(formatDateTimeArabic(new Date(2026, 10, 17, 12, 0).getTime())).toBe('2026/11/17 — 12:00 م');
  });

  it('pads minutes and survives a corrupted ×1000 input', () => {
    const clean = new Date(2026, 10, 17, 13, 51).getTime();
    expect(formatDateTimeArabic(clean * 1000)).toBe('2026/11/17 — 1:51 م');
  });

  it('returns a dash for unusable values', () => {
    expect(formatDateTimeArabic(0)).toBe('-');
    expect(formatDateTimeArabic(Number.NaN)).toBe('-');
  });
});
