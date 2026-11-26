"""Draws the three launcher icons (calculator, notes, weather): adaptive
background/foreground, a monochrome layer for themed icons, and the legacy
192px icon. Everything is drawn at 4x and downsampled. Run: python3 scripts/gen-facade-icons.py"""
from PIL import Image, ImageDraw, ImageFilter
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'app-icons')
S = 432
K = 4
W = S * K


def canvas():
    return Image.new('RGBA', (W, W), (0, 0, 0, 0))


def vgrad(top, bottom):
    img = Image.new('RGBA', (W, W))
    px = ImageDraw.Draw(img)
    for y in range(W):
        t = y / (W - 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,)
        px.line([(0, y), (W, y)], fill=c)
    return img


def rr(d, box, r, fill):
    x0, y0, x1, y1 = [v * K for v in box]
    d.rounded_rectangle([x0, y0, x1, y1], radius=r * K, fill=fill)


def circle(d, cx, cy, r, fill):
    d.ellipse([(cx - r) * K, (cy - r) * K, (cx + r) * K, (cy + r) * K], fill=fill)


def shadow(layer, blur, dy, alpha):
    a = layer.split()[3].point(lambda v: int(v * alpha))
    sh = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    sh.putalpha(a)
    sh = sh.filter(ImageFilter.GaussianBlur(blur * K))
    off = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    off.paste(sh, (0, dy * K))
    return Image.alpha_composite(off, layer)


def save(img, name):
    img.resize((S, S), Image.LANCZOS).save(os.path.join(OUT, name))


# ---------- calculator ----------
def calc_fg(mono=False):
    im = canvas()
    d = ImageDraw.Draw(im)
    # body 88..344, display, 4x4 keys, all inside the 264dp safe circle
    if mono:
        rr(d, (96, 100, 336, 332), 30, (255, 255, 255, 255))
        hole = (0, 0, 0, 0)
        rr(d, (116, 120, 316, 168), 12, hole)
        for r in range(4):
            for c in range(4):
                x = 118 + c * 50
                y = 184 + r * 36
                rr(d, (x, y, x + 40, y + 28), 9, hole)
        return im
    rr(d, (96, 100, 336, 332), 30, (58, 58, 62, 255))
    im = shadow(im, 7, 6, 0.45)
    d = ImageDraw.Draw(im)
    rr(d, (116, 120, 316, 168), 12, (28, 28, 30, 255))
    for r in range(4):
        for c in range(4):
            x = 118 + c * 50
            y = 184 + r * 36
            if c == 3:
                col = (255, 159, 10, 255)
            elif r == 0:
                col = (165, 165, 170, 255)
            else:
                col = (110, 110, 116, 255)
            rr(d, (x, y, x + 40, y + 28), 9, col)
    return im


def calc_bg():
    return vgrad((44, 44, 48), (22, 22, 24))


# ---------- notes ----------
def notes_fg(mono=False):
    im = canvas()
    d = ImageDraw.Draw(im)
    if mono:
        rr(d, (122, 98, 310, 334), 22, (255, 255, 255, 255))
        rr(d, (122, 98, 310, 140), 22, (255, 255, 255, 255))
        for i in range(4):
            y = 170 + i * 38
            rr(d, (146, y, 286 if i < 3 else 226, y + 12), 6, (0, 0, 0, 0))
        rr(d, (146, 112, 286, 124), 6, (0, 0, 0, 0))
        return im
    rr(d, (122, 98, 310, 334), 22, (255, 255, 255, 255))
    im = shadow(im, 6, 5, 0.35)
    d = ImageDraw.Draw(im)
    # yellow header band: rounded top, square bottom
    d.rounded_rectangle([122 * K, 98 * K, 310 * K, 146 * K], radius=22 * K, fill=(255, 196, 0, 255))
    d.rectangle([122 * K, 124 * K, 310 * K, 146 * K], fill=(255, 196, 0, 255))
    rr(d, (146, 112, 250, 126), 7, (255, 255, 255, 235))
    for i in range(4):
        y = 172 + i * 38
        rr(d, (146, y, 286 if i < 3 else 226, y + 11), 5.5, (205, 205, 210, 255))
    return im


def notes_bg():
    return vgrad((255, 224, 60), (255, 200, 20))


# ---------- weather ----------
def cloud(d, ox, oy, fill):
    circle(d, ox + 62, oy + 70, 40, fill)
    circle(d, ox + 118, oy + 48, 54, fill)
    circle(d, ox + 176, oy + 72, 38, fill)
    rr(d, (ox + 30, oy + 70, ox + 206, oy + 110), 20, fill)


def weather_fg(mono=False):
    im = canvas()
    d = ImageDraw.Draw(im)
    if mono:
        circle(d, 250, 168, 44, (255, 255, 255, 255))
        cloud(d, 86, 170, (255, 255, 255, 255))
        # gap ring between sun and cloud
        ring = canvas()
        rd = ImageDraw.Draw(ring)
        cloud(rd, 86, 170, (255, 255, 255, 255))
        ring = ring.filter(ImageFilter.MaxFilter(9 * K // 2 * 2 + 1))
        a = ring.split()[3]
        cut = Image.new('RGBA', im.size, (0, 0, 0, 0))
        base = canvas()
        bd = ImageDraw.Draw(base)
        circle(bd, 250, 168, 44, (255, 255, 255, 255))
        base.paste((0, 0, 0, 0), mask=a)
        cl = canvas()
        cloud(ImageDraw.Draw(cl), 86, 170, (255, 255, 255, 255))
        return Image.alpha_composite(base, cl)
    # sun with soft glow
    glow = canvas()
    gd = ImageDraw.Draw(glow)
    circle(gd, 250, 168, 78, (255, 214, 10, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(16 * K))
    im = Image.alpha_composite(im, glow)
    d = ImageDraw.Draw(im)
    circle(d, 250, 168, 46, (255, 204, 0, 255))
    circle(d, 250, 168, 38, (255, 224, 70, 255))
    cl = canvas()
    cloud(ImageDraw.Draw(cl), 86, 170, (255, 255, 255, 255))
    cl = shadow(cl, 8, 8, 0.28)
    return Image.alpha_composite(im, cl)


def weather_bg():
    return vgrad((36, 108, 214), (112, 196, 246))


def legacy(bg, fg, name):
    comp = Image.alpha_composite(bg, fg).resize((192, 192), Image.LANCZOS)
    mask = Image.new('L', (192 * 4, 192 * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, 192 * 4 - 1, 192 * 4 - 1], radius=44 * 4, fill=255)
    mask = mask.resize((192, 192), Image.LANCZOS)
    comp.putalpha(mask)
    comp.save(os.path.join(OUT, name))


for key, bg, fg in (
    ('calculator', calc_bg, calc_fg),
    ('notes', notes_bg, notes_fg),
    ('weather', weather_bg, weather_fg),
):
    b, f, m = bg(), fg(), fg(mono=True)
    save(b, f'ic_alias_{key}_background.png')
    save(f, f'ic_alias_{key}_foreground.png')
    save(m, f'ic_alias_{key}_monochrome.png')
    legacy(b, f, f'ic_alias_{key}.png')
print('done')
