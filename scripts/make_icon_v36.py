#!/usr/bin/env python3
"""v3.6 app icon set — the user's reference design, recreated.

Reference (uploaded file_00000000a31881f4a4dda2681e36fcba.png):
a black squircle; a thick glossy rainbow ribbon sweeping around a play
triangle (cyan at the top -> blue -> purple at the apex -> magenta ->
pink -> orange/amber at the bottom-left) with a soft neon bloom; a solid
white rounded play triangle centered inside the loop; and a badge
overlapping the bottom-right — a dark disc with a rainbow ring and a
white download arrow (arrow-down + tray).

Outputs (assets/images/):
  icon.png                        1024  full design, black bg (full square)
  android-icon-foreground.png     1024  mark only, transparent, safe-zone sized
  android-icon-monochrome.png     1024  white silhouette (alpha-only layer)
  splash-icon.png                 1024  mark only on transparent (splash mark)
  favicon.png                      48   downscale of icon.png

Geometry: the ribbon path is a sharp play-triangle smoothed by 6 rounds
of Chaikin corner-cutting (robust — no hand-rolled arc math), stroked
segment-by-segment with round caps so the rainbow ramp can follow the
path length. Supersampled 3x, LANCZOS downscale.
"""
from PIL import Image, ImageDraw, ImageFilter
import math

ROOT = "/home/z/my-project/myreels/assets/images"
S = 3072          # supersampled canvas
OUT = 1024        # final size

BG = (5, 2, 10)            # #050208 — near-black with an indigo hint
BADGE_FILL = (16, 8, 28)   # very dark plum disc
WHITE = (255, 255, 255, 255)

# The ribbon spectrum (sampled from the reference): cyan -> blue -> purple
# -> magenta -> pink -> orange -> amber.
RAMP = [
    (0.00, (46, 255, 243)),    # cyan
    (0.16, (109, 217, 255)),   # sky
    (0.34, (44, 91, 255)),     # blue
    (0.52, (155, 76, 255)),    # violet
    (0.66, (224, 5, 255)),     # magenta
    (0.78, (255, 108, 156)),   # hot pink
    (0.90, (255, 140, 27)),    # orange
    (1.00, (255, 223, 73)),    # amber
]


def lerp(a, b, t):
    return tuple(int(a[c] + (b[c] - a[c]) * t) for c in range(3))


def ramp_color(t):
    t = min(1.0, max(0.0, t))
    for i in range(len(RAMP) - 1):
        t0, c0 = RAMP[i]
        t1, c1 = RAMP[i + 1]
        if t <= t1 or i == len(RAMP) - 2:
            span = max(1e-6, t1 - t0)
            return lerp(c0, c1, (t - t0) / span)
    return RAMP[-1][1]


def chaikin(points, rounds=6):
    """Closed-polyline corner cutting -> a smooth rounded path.

    NOTE: each round drifts the first point 25% along the perimeter, so the
    caller must re-anchor the start (see rounded_play_path)."""
    pts = list(points)
    for _ in range(rounds):
        nxt = []
        n = len(pts)
        for i in range(n):
            p, q = pts[i], pts[(i + 1) % n]
            nxt.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            nxt.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        pts = nxt
    return pts


def rounded_play_path(cx, cy, w, h, rounds=3, subdivide=3):
    """Chaikin-smoothed play-triangle outline whose parameter t=0 sits at
    the TOP-LEFT vertex, walking toward the apex first.

    Plain Chaikin cuts 25% of each EDGE at every corner — for this aspect
    ratio that is so much material that the triangle reads as a circle (the
    first v3.6 attempt). Pre-subdividing each edge into `subdivide` collinear
    parts shrinks the corner cut to 25%/subdivide ≈ 8% of the edge: visibly
    a triangle, with softly rounded corners like the reference."""
    verts = play_triangle_vertices(cx, cy, w, h)
    dense = []
    n = len(verts)
    for i in range(n):
        p, q = verts[i], verts[(i + 1) % n]
        for k in range(subdivide):
            t = k / subdivide
            dense.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    pts = chaikin(dense, rounds=rounds)
    # Re-anchor: rotate so pts[0] is the point closest to the top-left vertex.
    anchor = verts[0]
    best = min(range(len(pts)), key=lambda i: (pts[i][0] - anchor[0]) ** 2 + (pts[i][1] - anchor[1]) ** 2)
    pts = pts[best:] + pts[:best]
    return pts


def path_length(pts, closed=True):
    n = len(pts)
    total = 0.0
    last = n if closed else n - 1
    for i in range(last):
        p, q = pts[i], pts[(i + 1) % n]
        total += math.hypot(q[0] - p[0], q[1] - p[1])
    return total


def stroke_gradient(draw, pts, thickness, t_start=0.0, t_span=1.0, closed=True):
    """Round-capped polyline stroked in ramp colors along its length."""
    half = thickness / 2
    length = path_length(pts, closed)
    acc = 0.0
    n = len(pts)
    last = n if closed else n - 1
    for i in range(n):
        p = pts[i]
        t = t_start + t_span * (acc / length if length > 0 else 0)
        col = ramp_color(min(1.0, t)) + (255,)
        draw.ellipse([p[0] - half, p[1] - half, p[0] + half, p[1] + half], fill=col)
        if i < last:
            q = pts[(i + 1) % n]
            if q != p:
                draw.line([p, q], fill=col, width=int(thickness))
                acc += math.hypot(q[0] - p[0], q[1] - p[1])


def play_triangle_vertices(cx, cy, w, h):
    """Sharp play-triangle vertices: apex points right."""
    return [
        (cx - w / 2, cy - h / 2),          # top-left
        (cx + w / 2 + w * 0.02, cy),       # apex (right)
        (cx - w / 2, cy + h / 2),          # bottom-left
    ]


def draw_ribbon(size, thickness):
    """The rainbow ribbon layer (RGBA, full canvas), glow included."""
    cx, cy = size * 0.485, size * 0.475
    tri_w = size * 0.52
    tri_h = tri_w * 1.08
    pts = rounded_play_path(cx, cy, tri_w, tri_h)
    length = path_length(pts)

    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # --- neon bloom: blurred fat gradient strokes under the crisp one ---
    for blur_radius, fat, alpha_scale in (
        (size * 0.024, 1.55, 0.34),
        (size * 0.006, 1.22, 0.55),
    ):
        glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        stroke_gradient(gd, pts, thickness * fat, closed=True)
        r, g, b, a = glow.split()
        a = a.point(lambda v: int(v * alpha_scale))
        glow = Image.merge("RGBA", (r, g, b, a))
        glow = glow.filter(ImageFilter.GaussianBlur(blur_radius))
        layer.alpha_composite(glow)

    # --- crisp ribbon ---
    d = ImageDraw.Draw(layer)
    stroke_gradient(d, pts, thickness, closed=True)

    # --- glass gloss: a thin bright core riding one consistent side of the
    # tube (path normal), softly blurred — reads as a cylindrical sheen. ---
    core = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cd = ImageDraw.Draw(core)
    core_w = max(4, int(thickness * 0.22))
    off = thickness * 0.26
    shade_w = max(4, int(thickness * 0.30))
    gloss_pts = []
    shade_pts = []
    n = len(pts)
    for i, p in enumerate(pts):
        prev = pts[(i - 1) % n]
        nxt = pts[(i + 1) % n]
        tx, ty = nxt[0] - prev[0], nxt[1] - prev[1]
        tn = math.hypot(tx, ty) or 1
        nx, ny = -ty / tn, tx / tn  # consistent side all the way around
        gloss_pts.append((p[0] + nx * off, p[1] + ny * off))
        shade_pts.append((p[0] - nx * off * 0.9, p[1] - ny * off * 0.9))
    # underside shade first (dark, on the opposite side of the tube)
    cd.line(shade_pts, fill=(10, 2, 24, 120), width=shade_w, joint="curve")
    # then the bright gloss core on the lit side
    cd.line(gloss_pts, fill=(255, 255, 255, 165), width=core_w, joint="curve")
    core = core.filter(ImageFilter.GaussianBlur(size * 0.0016))
    layer.alpha_composite(core)

    return layer


def draw_white_triangle(size):
    """Solid white play triangle centered inside the ribbon loop, corners
    rounded by a tiny cut of the SAME path machinery (2% of the edge — the
    hand-rolled polygon+circles approach left sharp polygon tips poking
    through the corner discs, which read as vector anchor-point dots)."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = size * 0.485, size * 0.475
    w = size * 0.52 * 0.56
    h = size * 0.52 * 1.08 * 0.58
    # Apex points right; optical nudge like the v3.5 glyph.
    glyph = rounded_play_path(cx + w * 0.03, cy, w, h, rounds=3, subdivide=14)
    # soft shadow behind the glyph
    sh = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.polygon(glyph, fill=(0, 0, 0, 150))
    sh = sh.filter(ImageFilter.GaussianBlur(size * 0.005))
    layer.alpha_composite(sh, (int(size * 0.004), int(size * 0.006)))
    # the glyph
    d.polygon(glyph, fill=WHITE)
    return layer


def draw_badge(size):
    """Badge overlapping the ribbon's bottom-right sweep: dark disc +
    rainbow ring + white download arrow."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy = size * 0.765, size * 0.755
    r_disc = size * 0.148
    ring = size * 0.031

    # drop shadow
    sh = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse(
        [cx - r_disc, cy - r_disc, cx + r_disc, cy + r_disc], fill=(0, 0, 0, 180))
    sh = sh.filter(ImageFilter.GaussianBlur(size * 0.010))
    layer.alpha_composite(sh, (int(size * 0.004), int(size * 0.008)))

    # disc with a soft vertical gradient (lighter top -> darker bottom)
    for i in range(40):
        t = i / 39
        y0 = cy - r_disc + (2 * r_disc) * (i / 40)
        y1 = cy - r_disc + (2 * r_disc) * ((i + 1) / 40)
        shade = int(255 * (0.30 + 0.34 * (1 - t)))
        col = tuple(min(255, int(c * (0.55 + 0.45 * (1 - t)))) for c in BADGE_FILL)
        d.ellipse(
            [cx - r_disc, y0, cx + r_disc, y1 + 2],
            fill=col + (min(255, shade + 120),),
        )
    d.ellipse([cx - r_disc, cy - r_disc, cx + r_disc, cy + r_disc], fill=None)

    # rainbow ring: arc segments around the disc edge (top -> clockwise)
    segs = 180
    a0 = -math.pi / 2
    for i in range(segs):
        t0 = i / segs
        t1 = (i + 1) / segs
        col = ramp_color(t0) + (255,)
        d.arc(
            [cx - r_disc, cy - r_disc, cx + r_disc, cy + r_disc],
            start=math.degrees(a0 + t0 * 2 * math.pi),
            end=math.degrees(a0 + t1 * 2 * math.pi) + 0.5,
            fill=col,
            width=int(ring),
        )

    # white download arrow: shaft + chevron head + tray line, round-capped
    arrow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ad = ImageDraw.Draw(arrow)
    aw = r_disc * 0.30
    cap = aw / 2

    def rline(p, q):
        ad.line([p, q], fill=WHITE, width=int(aw))
        for e in (p, q):
            ad.ellipse([e[0] - cap, e[1] - cap, e[0] + cap, e[1] + cap], fill=WHITE)

    top = cy - r_disc * 0.50
    bot = cy + r_disc * 0.14
    rline((cx, top), (cx, bot))
    head = r_disc * 0.36
    rline((cx - head, bot - head * 0.9), (cx, bot + aw * 0.1))
    rline((cx + head, bot - head * 0.9), (cx, bot + aw * 0.1))
    tray_y = cy + r_disc * 0.50
    tray_w = r_disc * 0.52
    rline((cx - tray_w, tray_y), (cx + tray_w, tray_y))
    layer.alpha_composite(arrow)
    return layer


def build_mark(size, thickness):
    """Ribbon + triangle + badge on one transparent layer."""
    mark = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mark.alpha_composite(draw_ribbon(size, thickness))
    mark.alpha_composite(draw_white_triangle(size))
    mark.alpha_composite(draw_badge(size))
    return mark


def paste_mark(canvas_size, mark, scale, center=None):
    """Scale the mark and paste it centered (default) on a transparent canvas."""
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    m = int(canvas_size * scale)
    scaled = mark.resize((m, m), Image.LANCZOS)
    cx, cy = center or (canvas_size / 2, canvas_size / 2)
    canvas.alpha_composite(scaled, (int(cx - m / 2), int(cy - m / 2)))
    return canvas


def main():
    thickness = S * 0.112
    mark = build_mark(S, thickness)

    # --- icon.png: full-bleed black square + subtle center lift ---
    icon = Image.new("RGBA", (S, S), BG + (255,))
    bloom = Image.new("L", (S, S), 0)
    ImageDraw.Draw(bloom).ellipse([S * 0.18, S * 0.12, S * 0.88, S * 0.92], fill=40)
    bloom = bloom.filter(ImageFilter.GaussianBlur(S * 0.12))
    lift = Image.new("RGBA", (S, S), (26, 14, 52, 255))
    icon = Image.composite(lift, icon, bloom)
    icon.alpha_composite(mark)
    icon.resize((OUT, OUT), Image.LANCZOS).convert("RGB").save(f"{ROOT}/icon.png")

    # --- adaptive foreground: mark inside the ~66% safe zone ---
    fg = paste_mark(S, mark, 0.66)
    fg.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/android-icon-foreground.png")

    # --- monochrome: white silhouette; the play glyph reads as a hole ---
    mono_src = build_mark(S, thickness)
    alpha = mono_src.split()[3]
    white = Image.new("RGBA", (S, S), (255, 255, 255, 255))
    mono = Image.composite(white, Image.new("RGBA", (S, S), (0, 0, 0, 0)), alpha)
    punch = Image.new("L", (S, S), 0)
    pd = ImageDraw.Draw(punch)
    cx, cy = S * 0.485, S * 0.475
    w = S * 0.52 * 0.56
    h = S * 0.52 * 1.08 * 0.58
    glyph = rounded_play_path(cx + w * 0.03, cy, w, h, rounds=3, subdivide=14)
    pd.polygon(glyph, fill=255)
    blank = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mono = Image.composite(blank, mono, punch)
    mono_out = paste_mark(S, mono, 0.66)
    mono_out.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/android-icon-monochrome.png")

    # --- splash mark: slightly larger than the adaptive safe zone ---
    splash = paste_mark(S, mark, 0.72)
    splash.resize((OUT, OUT), Image.LANCZOS).save(f"{ROOT}/splash-icon.png")

    # --- favicon ---
    icon.resize((48, 48), Image.LANCZOS).convert("RGB").save(f"{ROOT}/favicon.png")

    print("wrote icon.png, android-icon-foreground.png, android-icon-monochrome.png,")
    print("      splash-icon.png, favicon.png")


if __name__ == "__main__":
    main()
