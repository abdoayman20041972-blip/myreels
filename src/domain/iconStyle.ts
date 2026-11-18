/**
 * v6.4 — ICON STYLE customization (PURE logic).
 *
 * The app draws every glyph through <Icon> (Ionicons). Ionicons ships each
 * icon in up to three shapes — outline (مفرّغ), filled (ممتلئ) and sharp
 * (حاد) — and the codebase deliberately mixes them (mostly filled with a
 * few -outline accents). The iconStyle setting lets the user impose ONE
 * shape across the whole app:
 *
 *   default → exactly the names as coded (the designed mix — unchanged)
 *   outline → every icon gets the -outline variant
 *   filled  → every icon loses its variant suffix
 *   sharp   → every icon gets the -sharp variant
 *
 * mapIconName is PURE and total: unknown names pass through untouched, and
 * re-mapping an already-mapped name is idempotent (strip-then-apply).
 */

export const ICON_STYLE_IDS = ['default', 'outline', 'filled', 'sharp'] as const;
export type IconStyleId = (typeof ICON_STYLE_IDS)[number];

export function isIconStyleId(value: string | null | undefined): value is IconStyleId {
  return value != null && (ICON_STYLE_IDS as readonly string[]).includes(value);
}

/* ── v6.5 — icon customization, round two ──────────────────────────────
 *
 * The user asked for MORE icon options («خيارات أكثر في تغيير الأيقونات»).
 * Ionicons only ships the three variants above, so the new dimensions are
 * the ones an icon system actually has left:
 *
 *   1. SIZE SCALE — every glyph in the app renders at size × the scale
 *      (small 0.85 / normal 1 / large 1.15). Applied inside <Icon> so all
 *      ~150 call sites follow for free.
 *   2. CHIP SHAPE — the tinted rounded squares icons sit on (settings rows,
 *      tiles, group headers) render as rounded / square / circle. Applied by
 *      the shared <IconChip> component.
 */

export const ICON_SIZE_SCALE_IDS = ['small', 'normal', 'large'] as const;
export type IconSizeScaleId = (typeof ICON_SIZE_SCALE_IDS)[number];

/** Multiplier each IconSizeScaleId applies to the caller's size. */
export const ICON_SIZE_SCALES: Record<IconSizeScaleId, number> = {
  small: 0.85,
  normal: 1,
  large: 1.15,
};

export function isIconSizeScaleId(value: string | null | undefined): value is IconSizeScaleId {
  return value != null && (ICON_SIZE_SCALE_IDS as readonly string[]).includes(value);
}

/** Parses a stored size-scale row; unknown → 'normal'. */
export function parseIconSizeScaleId(raw: string | null): IconSizeScaleId {
  return isIconSizeScaleId(raw) ? raw : 'normal';
}

/** Scales a caller-provided icon size (never below 8 — glyphs must stay legible). */
export function scaleIconSize(size: number, scale: IconSizeScaleId): number {
  return Math.max(8, Math.round(size * ICON_SIZE_SCALES[scale]));
}

export const ICON_CHIP_STYLE_IDS = ['rounded', 'square', 'circle'] as const;
export type IconChipStyleId = (typeof ICON_CHIP_STYLE_IDS)[number];

export function isIconChipStyleId(value: string | null | undefined): value is IconChipStyleId {
  return value != null && (ICON_CHIP_STYLE_IDS as readonly string[]).includes(value);
}

/** Parses a stored chip-style row; unknown → 'rounded'. */
export function parseIconChipStyleId(raw: string | null): IconChipStyleId {
  return isIconChipStyleId(raw) ? raw : 'rounded';
}

/**
 * The border-radius of a chip box for a style, given its side length.
 * Square keeps a small 6dp soften; circle is half the side. PURE so tests
 * pin the geometry the shared component renders.
 */
export function iconChipRadius(side: number, style: IconChipStyleId): number {
  if (side <= 0) {
    return 0;
  }
  switch (style) {
    case 'circle':
      return side / 2;
    case 'square':
      return Math.min(6, side / 2);
    case 'rounded':
    default:
      return Math.min(side * 0.32, side / 2);
  }
}

/* ── v6.8.2 — glyph-in-chip FIT ────────────────────────────────────────
 *
 * The iconSizeScale setting multiplies every glyph size (0.85 / 1 / 1.15),
 * but the chip boxes around them are FIXED squares — at «كبير» the scaled
 * glyph could pass ~60% of the chip's side and read as cramped or clipped.
 * The shared <IconChip> therefore caps its glyph at ~60% of the side AFTER
 * the scale is applied (via <Icon maxSize>). Both helpers are PURE so the
 * tests pin the exact geometry every chip renders.
 */

/** The largest glyph a chip of `side` dp ever shows: ~60% of the side. */
export function iconChipGlyphCap(side: number): number {
  return Math.max(8, Math.round(side * 0.6));
}

/** End-to-end chip glyph size: base size → setting scale → chip cap. */
export function iconChipGlyphSize(
  size: number,
  side: number,
  scale: IconSizeScaleId,
): number {
  return Math.min(scaleIconSize(size, scale), iconChipGlyphCap(side));
}

const OUTLINE_SUFFIX = '-outline';
const SHARP_SUFFIX = '-sharp';

/** The variant-free stem of an Ionicons name ("play-outline" → "play"). */
function baseName(name: string): string {
  if (name.endsWith(OUTLINE_SUFFIX)) {
    return name.slice(0, -OUTLINE_SUFFIX.length);
  }
  if (name.endsWith(SHARP_SUFFIX)) {
    return name.slice(0, -SHARP_SUFFIX.length);
  }
  return name;
}

/**
 * Remap an Ionicons name for the selected style. 'default' is the identity —
 * the app keeps its designed mix and existing installs see zero change.
 */
export function mapIconName(name: string, style: IconStyleId): string {
  if (style === 'default') {
    return name;
  }
  const base = baseName(name);
  if (!base) {
    return name;
  }
  switch (style) {
    case 'outline':
      return `${base}${OUTLINE_SUFFIX}`;
    case 'sharp':
      return `${base}${SHARP_SUFFIX}`;
    case 'filled':
    default:
      return base;
  }
}
