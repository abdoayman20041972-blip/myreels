import * as fs from 'fs';
import * as path from 'path';
import { ACCENT_PRESETS, colors, playerColors, tints } from '../ui/theme';

/** Relative luminance + contrast (WCAG) for #rrggbb. */
function lum(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('light identity tokens (design phase 1)', () => {
  it('uses the approved palette', () => {
    expect(colors.background).toBe('#F3F5F8');
    expect(colors.surface).toBe('#FFFFFF');
    expect(colors.text).toBe('#0B1B3A');
    expect(colors.textSecondary).toBe('#5B6784');
    expect(colors.textTertiary).toBe('#5C687F');
    expect(colors.danger).toBe('#E5484D');
    expect(colors.encryptedBg).toBe('#E3F6EE');
    expect(colors.encrypted).toBe('#0F8A5F');
  });

  it('offers exactly three signature colors, lime first', () => {
    expect([...ACCENT_PRESETS]).toEqual(['#CDF56A', '#8FE6F5', '#FFC9A3']);
    expect(colors.accent).toBe(ACCENT_PRESETS[0]);
  });

  it('ink text is readable on every signature color and on the page', () => {
    for (const accent of ACCENT_PRESETS) {
      expect(contrast(colors.onAccent, accent)).toBeGreaterThan(7);
    }
    expect(contrast(colors.text, colors.background)).toBeGreaterThan(7);
    expect(contrast(colors.textSecondary, colors.surface)).toBeGreaterThan(4.5);
    expect(contrast(colors.onInk, colors.text)).toBeGreaterThan(7);
  });

  it('section tints read on a white card', () => {
    for (const tint of Object.values(tints)) {
      expect(contrast(tint, colors.surface)).toBeGreaterThan(3);
    }
  });

  it('the player keeps its dark stage', () => {
    expect(playerColors.background).toBe('#07070C');
    expect(playerColors.text).toBe('#FFFFFF');
    expect(contrast(playerColors.onAccent, playerColors.accent)).toBeGreaterThan(7);
  });
});

describe('no hex colors inside the light screens', () => {
  const SRC = path.resolve(__dirname, '..');
  // The player (feed overlays) stays dark and is redesigned in phase 2; the
  // media-only helpers are scrims over video. Everything else must read the
  // theme file.
  const SKIP = [
    `${path.sep}__tests__${path.sep}`,
    `${path.sep}ui${path.sep}theme.ts`,
    `${path.sep}ui${path.sep}Scrim.tsx`,
    `${path.sep}features${path.sep}feed${path.sep}`,
    // The disguise facades imitate other apps: they keep their own fixed look
    // whatever the theme is.
    `${path.sep}features${path.sep}facade${path.sep}`,
  ];
  function walk(dir: string, out: string[]): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(p, out);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        out.push(p);
      }
    }
    return out;
  }

  it('finds no #hex literal in screens, sheets or shared UI', () => {
    const offenders: string[] = [];
    for (const f of walk(SRC, [])) {
      if (SKIP.some((s) => f.includes(s))) {
        continue;
      }
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
        if (/['"`]#[0-9A-Fa-f]{3,8}['"`]/.test(code)) {
          offenders.push(`${path.relative(SRC, f)}:${i + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});
