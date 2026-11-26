import { accentInk } from '@/ui/theme';

const lum = (hex: string) => {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

describe('accentInk', () => {
  it.each(['#CDF56A', '#FFB88A', '#7FDCEE', '#FFFFFF'])('%s reaches 4.5:1 on white', (c) => {
    expect(1.05 / (lum(accentInk(c)) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
  it('keeps a dark accent unchanged', () => {
    expect(accentInk('#0B1B3A')).toBe('#0b1b3a');
  });
  it('falls back to ink for bad input', () => {
    expect(accentInk('red')).toBe('#0B1B3A');
  });
});
