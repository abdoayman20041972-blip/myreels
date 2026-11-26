"""Generates the 3 disguise icons (calculator, notes, weather).
Per icon: legacy square (192px) + adaptive foreground/background (432px)."""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'app-icons')
os.makedirs(OUT, exist_ok=True)

def rr(d, box, r, fill):
    d.rounded_rectangle(box, radius=r, fill=fill)

def calc(size, fg_only=False, bg_only=False):
    s = size
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg_only:
        d.rectangle([0, 0, s, s], fill=(38, 40, 46, 255)); return img
    if not fg_only:
        d.rectangle([0, 0, s, s], fill=(38, 40, 46, 255))
    u = s / 108.0
    rr(d, [30*u, 28*u, 78*u, 44*u], 3*u, (78, 84, 94, 255))
    cols = [(110, 116, 128, 255)] * 3 + [(255, 149, 0, 255)]
    for r in range(4):
        for c in range(4):
            x = (30 + c * 12.5) * u; y = (49 + r * 10) * u
            fill = (255, 149, 0, 255) if c == 3 else (110, 116, 128, 255)
            rr(d, [x, y, x + 10.5*u, y + 8*u], 2.5*u, fill)
    return img

def notes(size, fg_only=False, bg_only=False):
    s = size
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if bg_only:
        d.rectangle([0, 0, s, s], fill=(255, 214, 10, 255)); return img
    if not fg_only:
        d.rectangle([0, 0, s, s], fill=(255, 214, 10, 255))
    u = s / 108.0
    rr(d, [30*u, 24*u, 78*u, 84*u], 5*u, (255, 255, 255, 255))
    d.rectangle([30*u, 24*u, 78*u, 36*u], fill=(240, 180, 0, 255))
    for i in range(4):
        y = (46 + i * 9) * u
        d.rectangle([37*u, y, 71*u, y + 2*u], fill=(200, 200, 205, 255))
    return img

def weather(size, fg_only=False, bg_only=False):
    s = size
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    def sky():
        for y in range(s):
            t = y / s
            c = (int(70 + 60 * t), int(150 + 50 * t), int(235 - 10 * t), 255)
            d.line([0, y, s, y], fill=c)
    if bg_only:
        sky(); return img
    if not fg_only:
        sky()
    u = s / 108.0
    d.ellipse([52*u, 26*u, 76*u, 50*u], fill=(255, 214, 10, 255))
    w = (255, 255, 255, 255)
    d.ellipse([28*u, 50*u, 54*u, 76*u], fill=w)
    d.ellipse([44*u, 42*u, 72*u, 74*u], fill=w)
    d.ellipse([60*u, 52*u, 82*u, 74*u], fill=w)
    d.rectangle([40*u, 62*u, 72*u, 75*u], fill=w)
    return img

for name, fn in (('calculator', calc), ('notes', notes), ('weather', weather)):
    fn(192).convert('RGBA').save(f'{OUT}/ic_alias_{name}.png')
    fn(432, fg_only=True).save(f'{OUT}/ic_alias_{name}_foreground.png')
    fn(432, bg_only=True).save(f'{OUT}/ic_alias_{name}_background.png')
print('ok')
