#!/usr/bin/env python3
"""v3.5 app icon set — glowing gradient orb + white play on dark.

A deliberate departure from the v3.4 "flat tile + corner slash" look the user
disliked: this one is centered, dimensional and premium —

  icon.png     1024  full design (dark bg + glow + gradient orb + play)
  foreground   1024  orb + play only, transparent, adaptive safe zone
  monochrome   1024  white orb silhouette, play punched as a hole
  splash       1024  orb + play on transparent (splash bg is black)
  favicon       48   downscale of icon.png

The orb ramp runs violet -> magenta -> coral ( cinematic, reads on any
wallpaper); the play glyph is a ROUNDED triangle (circles fused to the
polygon vertices) with a soft drop shadow, and a glossy rim arc hugs the
top of the disc. Supersampled 3x, downscaled with LANCZOS.
"""
from PIL import Image, ImageDraw, ImageFilter

ROOT = "/home/z/my-project/myreels/assets/images"
S = 3072          # supersampled canvas
OUT = 1024        # final size

# Orb gradient ramp (violet -> magenta -> coral)
RAMP = [(124, 92, 246), (219, 57, 122), (255, 92, 110)]
BG_TOP = (19, 20, 26)     # #13141A
BG_BOT = (6, 7, 10)       # #06070A
WHITE = (255, 255, 255, 255)


def lerp(a, b, t):
    return tuple(int(a[c] + (b[c] - a[c]) * t) for c in range(3))


def ramp_color(t):
    """3-stop gradient along t in [0,1]."""
    if t < 0.5:
        return lerp(RAMP[0], RAMP[1], t / 0.5)
    return lerp(RAMP[1], RAMP[2], (t - 0.5) / 0.5)


def diagonal_gradient(size):
    """RGBA gradient along the x+y anti-diagonal (violet top-left -> coral
    bottom-right): lines of constant x+y, t = (x+y) / (2*size)."""
    grad = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(grad)
    steps = size * 2
    for i in range(steps):
        t = i / max(1, steps - 1)
        col = ramp_color(t) + (255,)
        x0 = max(0, i - size)
        y0 = i - x0
        x1 = min(i, size)
        y1 = i - x1
        d.line([(x0, y0), (x1, y1)], fill=col, width=3)
    return grad


def circle_mask(size):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    return m


def rounded_triangle(size, radius_ratio=0.16):
    """White RGBA rounded play triangle on a transparent size x size canvas."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    # Triangle with the apex right; optical centering nudges it slightly.
    cx, cy = size * 0.54, size * 0.5
    w, h = size * 0.34, size * 0.44
    p1 = (cx - w / 2, cy - h / 2)   # top-left
    p2 = (cx - w / 2, cy + h / 2)   # bottom-left
    p3 = (cx + w / 2 + w * 0.10, cy)  # apex
    d.polygon([p1, p2, p3], fill=WHITE)
    r = int(size * radius_ratio)
    for p in (p1, p2, p3):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE)
    # Square off the vertical left edge (the corner circles bulge it out).
    d.rectangle([p1[0], p1[1] + r * 0.0, p1[0] + r, p2[1]], fill=WHITE)
    return layer


def make_orb(disc_size):
    """The gradient disc + glossy rim + play glyph, on a transparent canvas."""
    orb = Image.new("RGBA", (disc_size, disc_size), (0, 0, 0, 0))
    mask = circle_mask(disc_size)
    grad = diagonal_gradient(disc_size)
    orb.paste(grad, (0, 0), mask)

    # Glossy rim: a thin bright arc hugging the top-left of the disc.
    rim = Image.new("RGBA", (disc_size, disc_size), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rim)
    inset = int(disc_size * 0.035)
    rd.arc(
        [inset, inset, disc_size - 1 - inset, disc_size - 1 - inset],
        start=170,
        end=330,
        fill=(255, 255, 255, 120),
        width=max(3, int(disc_size * 0.014)),
    )
    rim = rim.filter(ImageFilter.GaussianBlur(int(disc_size * 0.006)))
    orb.alpha_composite(rim)

    # Inner shadow at the bottom-right for depth (dark translucent crescent).
    shade = Image.new("RGBA", (disc_size, disc_size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    sd.ellipse(
        [int(-disc_size * 0.08), int(disc_size * 0.55), int(disc_size * 1.05), int(disc_size * 1.25)],
        fill=(20, 8, 24, 70),
    )
    shade = shade.filter(ImageFilter.GaussianBlur(int(disc_size * 0.05)))
    orb.alpha_composite(shade, (0, 0), (0, 0))

    # Play glyph with a soft drop shadow, scaled to ~52% of the disc.
    glyph_size = int(disc_size * 0.52)
    glyph = rounded_triangle(glyph_size)
    glyph_off = (disc_size - glyph_size) // 2
    gs = int(disc_size * 0.045)
    # The shadow must sit UNDER the glyph (offset by gs down-right), not at
    # the canvas origin — that misplaced shadow darkened the disc's top-left.
    shadow = Image.new("RGBA", (disc_size, disc_size), (0, 0, 0, 0))
    alpha = glyph.getchannel("A").point(lambda a: int(a * 0.45))
    shadow.paste((10, 4, 16, 255), (glyph_off + gs, glyph_off + gs), alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(int(disc_size * 0.018)))
    orb.alpha_composite(shadow)
    orb.alpha_composite(glyph, (glyph_off, glyph_off))
    return orb, mask


def make_bg(size):
    """Full-bleed dark background with a soft vignette."""
    bg = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(bg)
    for y in range(size):
        t = y / (size - 1)
        col = lerp(BG_TOP, BG_BOT, t) + (255,)
        d.line([(0, y), (size, y)], fill=col)
    # Gentle top-left light pool.
    pool = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pool)
    pd.ellipse([-size * 0.25, -size * 0.3, size * 0.8, size * 0.55], fill=(70, 78, 110, 46))
    pool = pool.filter(ImageFilter.GaussianBlur(int(size * 0.14)))
    bg.alpha_composite(pool)
    return bg


def make_mono(disc_size):
    """Themed/monochrome silhouette: solid white disc, play punched out."""
    disc = Image.new("RGBA", (disc_size, disc_size), (0, 0, 0, 0))
    d = ImageDraw.Draw(disc)
    d.ellipse([0, 0, disc_size - 1, disc_size - 1], fill=WHITE)
    glyph_size = int(disc_size * 0.52)
    glyph = rounded_triangle(glyph_size)
    off = (disc_size - glyph_size) // 2
    hole = Image.new("L", (disc_size, disc_size), 0)
    hole.paste(glyph.getchannel("A"), (off, off))
    from PIL import ImageChops
    disc.putalpha(ImageChops.subtract(disc.getchannel("A"), hole))
    return disc


def compose(canvas_size, orb_size, with_bg):
    """Places the orb centered on a canvas (bg or transparent)."""
    canvas = make_bg(canvas_size) if with_bg else Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    if with_bg:
        # Soft outer glow of the orb onto the background first.
        glow = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        c = canvas_size // 2
        gr = int(orb_size * 0.60)
        gd.ellipse([c - gr, c - gr, c + gr, c + gr], fill=(219, 57, 122, 110))
        glow = glow.filter(ImageFilter.GaussianBlur(int(canvas_size * 0.075)))
        canvas.alpha_composite(glow)
    orb, _ = make_orb(orb_size)
    off = (canvas_size - orb_size) // 2
    canvas.alpha_composite(orb, (off, off))
    return canvas


def main():
    # 1. icon.png — full design (dark bg + glow + orb), orb at 68% of canvas.
    icon = compose(S, int(S * 0.68), with_bg=True)
    icon.resize((OUT, OUT), Image.LANCZOS).convert("RGB").save(f"{ROOT}/icon.png", optimize=True)

    # 2. adaptive foreground — orb only, inside the ~66% safe zone.
    fg = compose(S, int(S * 0.60), with_bg=False)
    fg.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/android-icon-foreground.png", optimize=True)

    # 3. monochrome themed icon — white disc with the play punched out.
    mono = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    disc = make_mono(int(S * 0.60))
    mo = (S - disc.width) // 2
    mono.alpha_composite(disc, (mo, mo))
    mono.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/android-icon-monochrome.png", optimize=True)

    # 4. splash-icon.png — orb on transparent.
    sp = compose(S, int(S * 0.62), with_bg=False)
    sp.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/splash-icon.png", optimize=True)

    # 5. favicon.png
    icon.resize((48, 48), Image.LANCZOS).save(f"{ROOT}/favicon.png", optimize=True)

    print("ICON_SET_DONE")


if __name__ == "__main__":
    main()
