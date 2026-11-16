#!/usr/bin/env python3
"""
v6.0 — SIMPLER ICON (user request: «تعديل الأيقونة لتكون ابسط وافضل»).

Design: a minimal geometric play glyph — ONE rounded triangle carved from a
bold circle ring, in the app's default accent (#FF3B5C) over the deep
near-black background (#050208) the splash already uses. Two shapes, one
color, huge contrast: legible at 48dp (favicon) and on the store at 512dp.

Outputs (same paths/roles as the v3.6 generator):
  - assets/images/icon.png                     1024x1024 RGB   legacy square icon
  - assets/images/android-icon-foreground.png  1024x1024 RGBA  adaptive foreground (safe zone: glyph inside the center 66%)
  - assets/images/android-icon-monochrome.png  1024x1024 RGBA  Android 13 themed icon (white glyph)
  - assets/images/splash-icon.png              1024x1024 RGBA  splash wordmark glyph
  - assets/images/favicon.png                  48x48 RGB
"""

from PIL import Image, ImageDraw

BG = (5, 2, 8, 255)        # #050208 — matches splash/adaptive background
ACCENT = (255, 59, 92, 255)  # #FF3B5C — the app's default accent (red)
WHITE = (255, 255, 255, 255)

S = 1024


def rounded_triangle_mask(size: int, radius: int) -> Image.Image:
    """A left-pointing play triangle with uniformly rounded corners.

    Built by inflating a classic triangle: stroke the triangle path with a
    thick round-cap pen, which rounds the three corners, then fill the
    interior by drawing the same triangle slightly larger.
    """
    mask = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(mask)
    cx = size * 0.535
    cy = size * 0.5
    w = size * 0.30   # half-width of the triangle body
    h = size * 0.34   # half-height
    # Triangle vertices (points LEFT: apex on the left, vertical edge right).
    a = (cx - w, cy)                 # apex
    b = (cx + w * 0.72, cy - h)      # top-right
    c = (cx + w * 0.72, cy + h)      # bottom-right
    # Round joins: draw the outline with round joints + fill the polygon.
    d.polygon([a, b, c], fill=255)
    d.line([a, b, c, a], fill=255, width=radius, joint='curve')
    return mask


def build_glyph(size: int, glyph_scale: float, color) -> Image.Image:
    """The v6 glyph at `size`: accent play triangle inside a thin ring."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = cy = size / 2

    # 1) the thin outer ring (a circle stroke), inset for breathing room.
    ring_r = size * 0.435 * glyph_scale
    ring_w = max(2, round(size * 0.035 * glyph_scale))
    d.ellipse(
        [cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r],
        outline=color,
        width=ring_w,
    )

    # 2) the rounded play triangle, centered, ~46% of the ring's inner box.
    tri_size = int(size * 0.62 * glyph_scale)
    tri = rounded_triangle_mask(tri_size, radius=int(tri_size * 0.16))
    full = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    color_layer = Image.new('RGBA', (tri_size, tri_size), color)
    full.paste(color_layer, (int(cx - tri_size / 2), int(cy - tri_size / 2)), tri)
    return Image.alpha_composite(img, full)


def build_foreground() -> Image.Image:
    """Adaptive icon foreground: glyph scaled INTO THE SAFE ZONE (center 66%)
    on full transparency — the launcher supplies the background color."""
    fg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    glyph = build_glyph(int(S * 0.66 / 0.90), glyph_scale=1.0, color=ACCENT)
    # glyph box is 0.66*S wide after the internal 0.90 factor; center it.
    off = (S - glyph.width) // 2
    fg.alpha_composite(glyph, (off, off))
    return fg


def build_monochrome() -> Image.Image:
    mono = build_foreground()
    r, g, b, _ = mono.split()
    alpha = mono.getchannel('A')
    white = Image.new('RGBA', (S, S), WHITE)
    white.putalpha(alpha)
    return white


def flatten(img: Image.Image, bg: tuple) -> Image.Image:
    base = Image.new('RGBA', img.size, bg)
    return Image.alpha_composite(base, img).convert('RGB')


def main() -> None:
    import os
    os.makedirs('assets/images', exist_ok=True)

    # Legacy square icon: glyph on the deep background.
    square = Image.new('RGBA', (S, S), BG)
    square.alpha_composite(build_glyph(S, glyph_scale=1.0, color=ACCENT))
    square.convert('RGB').save('assets/images/icon.png')

    # Adaptive foreground + monochrome (safe zone).
    build_foreground().save('assets/images/android-icon-foreground.png')
    build_monochrome().save('assets/images/android-icon-monochrome.png')

    # Splash icon: same glyph, transparent, shown at 220dp width.
    build_glyph(S, glyph_scale=1.0, color=ACCENT).save('assets/images/splash-icon.png')

    # Favicon.
    small = build_glyph(96, glyph_scale=1.0, color=ACCENT)
    flatten(small, BG).resize((48, 48), Image.LANCZOS).save('assets/images/favicon.png')

    print('v6.0 icon set written to assets/images/')


if __name__ == '__main__':
    main()
