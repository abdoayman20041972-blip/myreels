#!/usr/bin/env node
/**
 * PART-2 audit tool (Phase 8 evidence): compute WCAG 2.x contrast ratios for
 * EVERY text/glyph-vs-background pair the theme can produce, and tabulate
 * failures against AA (4.5:1 normal text, 3:1 large text / UI components).
 *
 * Pairs covered (consumer-verified, not speculative):
 *  - text/textSecondary/textTertiary x background/surface/elevated/raised
 *  - text x each ACCENT_PRESET (filled buttons, AppLockGate keys — Part 1 A-12)
 *  - text x brandViolet and x each settings tint (primary CTAs, tinted labels)
 *  - danger/success as text on surface/elevated/background
 *  - tinted IconChip glyphs: tint over tint@17% composited on surface/elevated
 *
 * Usage: node scripts/audit/part2-contrast.mjs
 */

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [0, 1, 2].map((i) => Number.parseInt(h.slice(i * 2, i * 2 + 2), 16));
}

/** WCAG 2.x relative luminance. */
function luminance([r, g, b]) {
  const f = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(fg, bg) {
  const l1 = luminance(hexToRgb(fg));
  const l2 = luminance(hexToRgb(bg));
  const [a, b] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (a + 0.05) / (b + 0.05);
}

/** Composite `over` onto `base` at alpha (both hex) -> hex. */
function compositeOver(tintHex, alpha, baseHex) {
  const t = hexToRgb(tintHex);
  const b = hexToRgb(baseHex);
  const out = t.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const colors = {
  background: '#07070C',
  surface: '#101017',
  elevated: '#181822',
  raised: '#20202C',
  text: '#FFFFFF',
  textSecondary: '#9B9BA6',
  textTertiary: '#6B6B77',
  danger: '#FF6B7F',
  success: '#34D399',
  brandViolet: '#8B5CF6',
};
const ACCENT_PRESETS = ['#FF3B5C', '#A855F7', '#3B82F6', '#10B981', '#F59E0B', '#EC4899'];
const tints = {
  cyan: '#22D3EE',
  violet: '#A78BFA',
  green: '#34D399',
  amber: '#FBBF24',
  blue: '#60A5FA',
  pink: '#F472B6',
  red: '#F87171',
};

const rows = [];
const pass = (r, large) => (large ? r >= 3 : r >= 4.5);

function add(pair, fg, bg, note = '') {
  const r = ratio(fg, bg);
  rows.push({ pair, fg, bg, r: Number(r.toFixed(2)), note });
}

const surfaces = ['background', 'surface', 'elevated', 'raised'];
for (const s of surfaces) {
  add(`text / ${s}`, colors.text, colors[s]);
  add(`textSecondary / ${s}`, colors.textSecondary, colors[s]);
  add(`textTertiary / ${s} (hint meta)`, colors.textTertiary, colors[s], 'hints/metadata');
}
for (const [i, preset] of ACCENT_PRESETS.entries()) {
  const names = ['red', 'purple', 'blue', 'green', 'amber', 'pink'];
  add(`text / accent-${names[i]} (filled buttons)`, colors.text, preset, 'A-12');
}
add('text / brandViolet (primary CTA)', colors.text, colors.brandViolet, 'primary CTAs');
add('text / tint-cyan', colors.text, tints.cyan);
add('text / tint-violet', colors.text, tints.violet);
add('text / tint-green', colors.text, tints.green);
add('text / tint-amber', colors.text, tints.amber);
add('text / tint-blue', colors.text, tints.blue);
add('text / tint-pink', colors.text, tints.pink);
add('text / tint-red', colors.text, tints.red);
add('danger text / surface', colors.danger, colors.surface, 'destructive labels');
add('danger text / elevated (sheet)', colors.danger, colors.elevated, 'sheets');
add('danger text / background', colors.danger, colors.background, 'error cards');
add('success text / surface', colors.success, colors.surface, 'confirm labels');
// IconChip: glyph in the tint color over tint@0.17 composited on the surface.
for (const [name, hex] of Object.entries(tints)) {
  add(`chip glyph tint-${name} / chip-on-surface`, hex, compositeOver(hex, 0.17, colors.surface), 'icon, UI 3:1');
  add(`chip glyph tint-${name} / chip-on-elevated`, hex, compositeOver(hex, 0.17, colors.elevated), 'icon, UI 3:1');
}

console.log('Pair | fg | bg | ratio | AA(4.5) | AA-large/UI(3)');
console.log('--- | --- | --- | --- | --- | ---');
for (const row of rows) {
  const aa = pass(row.r, false) ? 'PASS' : 'FAIL';
  const aaLarge = pass(row.r, true) ? 'PASS' : 'FAIL';
  console.log(`${row.pair} | ${row.fg} | ${row.bg} | ${row.r} | ${aa} | ${aaLarge}`);
}
const fails = rows.filter((r) => !pass(r.r, false));
console.log(`\n${rows.length} pairs computed; ${fails.length} fail AA 4.5:1; ` +
  `${rows.filter((r) => !pass(r.r, true)).length} fail even the 3:1 floor.`);
