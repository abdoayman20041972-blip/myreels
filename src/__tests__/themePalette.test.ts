function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('dark palette is readable', () => {
  it('text roles keep AA contrast on every dark surface', async () => {
    jest.resetModules();
    jest.doMock('expo-file-system', () => ({
      Paths: { document: 'd' },
      FileMode: { ReadOnly: 'r' },
      File: class {
        exists = true;
        open() {
          return { readBytesSync: () => Uint8Array.from([100, 97, 114, 107]), close() {} };
        }
      },
    }));
    const theme = require('../ui/theme') as typeof import('../ui/theme');
    expect(theme.themeMode).toBe('dark');
    expect(theme.isDark).toBe(true);
    const c = theme.colors;
    for (const surface of [c.background, c.surface, c.elevated, c.raised]) {
      expect(ratio(c.text, surface)).toBeGreaterThanOrEqual(7);
      expect(ratio(c.textSecondary, surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.textTertiary, surface)).toBeGreaterThanOrEqual(4.5);
    }
    // text ON an ink-filled button / on the accent stays readable
    expect(ratio(c.onInk, c.text)).toBeGreaterThanOrEqual(7);
    expect(ratio(c.onAccent, c.accent)).toBeGreaterThanOrEqual(7);
    expect(theme.brandViolet).toBe(c.text);
  });
});
