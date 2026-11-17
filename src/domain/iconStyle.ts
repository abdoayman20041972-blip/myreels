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
