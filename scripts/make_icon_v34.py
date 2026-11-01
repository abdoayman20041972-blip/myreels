#!/usr/bin/env python3
"""v3.4 app icon set — dark tile + accent gradient squircle + white play.

Outputs (all under assets/images/):
  icon.png                    1024  full design (dark bg + glow + motif)
  android-icon-foreground.png 1024  motif only, transparent, adaptive safe zone
  android-icon-monochrome.png 1024  white silhouette with punched play+slash
  splash-icon.png             1024  motif on transparent (splash bg is black)
  favicon.png                  48   downscale of icon.png

Design: a rounded-square "reel tile" filled with the app accent gradient
(#FF5A6E -> #FF3B5C), a bold white play triangle, and an Instagram-Reels
style diagonal slash across the top-left corner. Supersampled 3x and
downscaled with LANCZOS for crisp edges at every launcher size.
"""
from PIL import Image, ImageDraw, ImageFilter

ROOT = "/home/z/my-project/myreels/assets/images"
S = 3072          # supersampled canvas
OUT = 1024        # final size
SS = S // OUT     # supersample factor

ACCENT_TOP = (255, 106, 125)   # light end of the accent ramp
ACCENT_BOT = (240, 52, 88)     # deep end (close to the app's #FF3B5C)
BG_TOP = (30, 32, 40)          # #1E2028
BG_BOT = (9, 10, 14)           # #090A0E
WHITE = (255, 255, 255, 255)


def diagonal_gradient(size, top, bot):
    """RGBA gradient along the x+y diagonal (light top-left -> deep bottom-right)."""
    grad = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(grad)
    # Diagonal gradient via wide strokes across the perpendicular axis.
    steps = size * 2
    for i in range(steps):
        t = i / max(1, steps - 1)
        col = tuple(int(top[c] + (bot[c] - top[c]) * t) for c in range(3)) + (255,)
        # Perpendicular lines of the x+y diagonal: y = i - x, drawn as 2px steps.
        d.line([(i - size, 0), (i, size)] if i <= size else [(i - size, 0), (size, 2 * size - i)],
               fill=col, width=3)
    return grad


def make_tile(size):
    """The rounded 'reel tile': gradient fill + slash + play triangle."""
    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    radius = int(size * 0.30)
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)

    grad = diagonal_gradient(size, ACCENT_TOP, ACCENT_BOT)
    tile.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(tile)

    # Reels corner slash: anchored ACROSS the top-left corner curve and
    # clipped by the tile mask (Instagram-Reels style corner mark).
    band = int(size * 0.08)
    p1 = (int(size * 0.40), int(size * -0.04))
    p2 = (int(size * -0.04), int(size * 0.40))
    d.line([p1, p2], fill=WHITE, width=band)
    r = band // 2
    for p in (p1, p2):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE)

    # Bold white play triangle, optically centered, clear of the slash.
    cx, cy = int(size * 0.58), int(size * 0.56)
    w, h = int(size * 0.30), int(size * 0.40)
    d.polygon(
        [(cx - w // 2, cy - h // 2), (cx - w // 2, cy + h // 2), (cx + w, cy)],
        fill=WHITE,
    )

    # Subtle top-edge highlight for depth (thin translucent white stroke).
    hl = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    hd.rounded_rectangle(
        [int(size * 0.015), int(size * 0.015), size - int(size * 0.015), size - int(size * 0.015)],
        radius=int(radius * 0.95),
        outline=(255, 255, 255, 46),
        width=max(2, int(size * 0.006)),
    )
    tile.alpha_composite(hl, (0, 0), (0, 0))
    tile.putalpha(mask)  # hard-clip anything to the tile shape
    return tile, mask


def punch_hole(canvas, polygon_fn, box):
    """Cut a shape out of the canvas alpha (for the monochrome silhouette)."""
    hole = Image.new("L", canvas.size, 0)
    hd = ImageDraw.Draw(hole)
    polygon_fn(hd, box)
    alpha = canvas.getchannel("A")
    from PIL import ImageChops
    canvas.putalpha(ImageChops.subtract(alpha, hole))


def main():
    os_ok = True
    # ---------- 1. icon.png (full design) ----------
    icon = Image.new("RGBA", (S, S))
    bg = Image.new("RGBA", (S, S))
    bd = ImageDraw.Draw(bg)
    for y in range(S):
        t = y / (S - 1)
        col = tuple(int(BG_TOP[c] + (BG_BOT[c] - BG_TOP[c]) * t) for c in range(3)) + (255,)
        bd.line([(0, y), (S, y)], fill=col)
    icon.alpha_composite(bg)

    # Soft accent glow behind the tile.
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    c = S // 2
    gr = int(S * 0.33)
    gd.ellipse([c - gr, c - gr, c + gr, c + gr], fill=ACCENT_BOT + (85,))
    glow = glow.filter(ImageFilter.GaussianBlur(int(S * 0.10)))
    icon.alpha_composite(glow)

    tile_size = int(S * 0.62)
    tile, _ = make_tile(tile_size)
    off = (S - tile_size) // 2
    icon.alpha_composite(tile, (off, off))
    icon = icon.resize((OUT, OUT), Image.LANCZOS).convert("RGB")
    icon.save(f"{ROOT}/icon.png", optimize=True)

    # ---------- 2. android-icon-foreground.png (adaptive, safe zone) ----------
    # Adaptive layers get cropped to a circle/rounded mask by the launcher:
    # the motif must fit well inside the central ~66% — tile = 58% of canvas.
    fg_size = int(S * 0.58)
    fg_tile, _ = make_tile(fg_size)
    fg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fo = (S - fg_size) // 2
    fg.alpha_composite(fg_tile, (fo, fo))
    fg = fg.resize((OUT, OUT), Image.LANCZOS)
    fg.save(f"{ROOT}/android-icon-foreground.png", optimize=True)

    # ---------- 3. android-icon-monochrome.png (themed icon silhouette) ----------
    mono_size = int(S * 0.58)
    mono, mono_mask = make_tile(mono_size)
    # Silhouette: solid white tile, play triangle + slash punched as holes.
    mono = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    white_tile = Image.new("RGBA", (mono_size, mono_size), (0, 0, 0, 0))
    wd = ImageDraw.Draw(white_tile)
    wr = int(mono_size * 0.30)
    wd.rounded_rectangle([0, 0, mono_size - 1, mono_size - 1], radius=wr, fill=(255, 255, 255, 255))
    # Punch the slash (same corner-anchored geometry as the color tile).
    band = int(mono_size * 0.08)
    p1 = (int(mono_size * 0.40), int(mono_size * -0.04))
    p2 = (int(mono_size * -0.04), int(mono_size * 0.40))
    wd.line([p1, p2], fill=(0, 0, 0, 0), width=band)
    r = band // 2
    for p in (p1, p2):
        wd.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=(0, 0, 0, 0))
    # Punch the play triangle.
    cx, cy = int(mono_size * 0.58), int(mono_size * 0.56)
    w, h = int(mono_size * 0.30), int(mono_size * 0.40)
    wd.polygon(
        [(cx - w // 2, cy - h // 2), (cx - w // 2, cy + h // 2), (cx + w, cy)],
        fill=(0, 0, 0, 0),
    )
    mo = (S - mono_size) // 2
    mono.alpha_composite(white_tile, (mo, mo))
    mono = mono.resize((OUT, OUT), Image.LANCZOS)
    mono.save(f"{ROOT}/android-icon-monochrome.png", optimize=True)

    # ---------- 4. splash-icon.png (motif on transparent) ----------
    sp_size = int(S * 0.62)
    sp_tile, _ = make_tile(sp_size)
    splash = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    so = (S - sp_size) // 2
    splash.alpha_composite(sp_tile, (so, so))
    splash = splash.resize((OUT, OUT), Image.LANCZOS)
    splash.save(f"{ROOT}/splash-icon.png", optimize=True)

    # ---------- 5. favicon.png ----------
    icon.resize((48, 48), Image.LANCZOS).save(f"{ROOT}/favicon.png", optimize=True)

    print("ICON_SET_DONE")


if __name__ == "__main__":
    main()
