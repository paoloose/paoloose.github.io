#!/usr/bin/env python3
"""Generates the site's pixel gifs: 88x31 button, blinkies, turtle sprite, under-construction sign.

usage: python3 scripts/art/make_gifs.py [path/to/Silkscreen-Regular.ttf]
Outputs to public/gifs and public/buttons. Everything is drawn here, no external art.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
FONT = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / 'scripts/art/Silkscreen-Regular.ttf')
GIFS = ROOT / 'public/gifs'
BTNS = ROOT / 'public/buttons'
GIFS.mkdir(parents=True, exist_ok=True)
BTNS.mkdir(parents=True, exist_ok=True)

# ── the turtle (pixel take on the favicon emoji) ──────────────────────
# . transparent  K outline  D dark shell  S shell  L light shell  G skin  g skin shade  W eye white  E eye
TURTLE_BODY = [
    "......KKKKKK........",
    "....KKDSLLSDKK......",
    "...KDSSLLLSSDK......",
    "..KDSLSSDSSLSDK.KKK.",
    ".KSSDSSSDSSSDSSKGGEK",
    ".KDSSDSSSDSSDSDKGGGK",
    "KKKKKKKKKKKKKKKKgGK.",
]
TURTLE_A = TURTLE_BODY + [
    "..KGgK.....KGgK.....",
    "..KKKK.....KKKK.....",
]
TURTLE_B = TURTLE_BODY + [
    "...KGgK...KGgK......",
    "...KKKK...KKKK......",
]
PAL = {
    'K': (34, 38, 30), 'D': (70, 84, 40), 'S': (117, 127, 63), 'L': (170, 182, 86),
    'G': (138, 191, 86), 'g': (96, 150, 60), 'W': (255, 255, 255), 'E': (20, 20, 20),
}


def sprite(rows, scale=1):
    w = max(len(r) for r in rows)
    im = Image.new('RGBA', (w, len(rows)), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            if c in PAL:
                im.putpixel((x, y), PAL[c] + (255,))
    return im.resize((w * scale, len(rows) * scale), Image.NEAREST) if scale > 1 else im


def font(size):
    return ImageFont.truetype(FONT, size)


def save_gif(frames, path, durations, loop=0):
    """Save RGBA frames as a gif with a transparent index when needed."""
    pal_frames = []
    for f in frames:
        f = f.convert('RGBA')
        alpha = f.getchannel('A')
        p = f.convert('RGB').convert('P', palette=Image.ADAPTIVE, colors=255)
        pal = p.getpalette()[: 255 * 3]
        p.putpalette(pal + [0] * (768 - len(pal)))  # always 256 entries, index 255 = transparent
        mask = Image.eval(alpha, lambda a: 255 if a < 128 else 0)
        p.paste(255, mask)
        pal_frames.append(p)
    pal_frames[0].save(path, save_all=True, append_images=pal_frames[1:], duration=durations,
                       loop=loop, transparency=255, disposal=2, optimize=False)


def text(draw, xy, s, size, fill, anchor='la'):
    draw.fontmode = '1'  # crisp, no antialiasing
    draw.text(xy, s, font=font(size), fill=fill, anchor=anchor)


# ── turtle walk sprite (transparent) ──────────────────────────────────
for scale in (2, 4):
    a, b = sprite(TURTLE_A, scale), sprite(TURTLE_B, scale)
    save_gif([a, b], GIFS / f'turtle-walk-{scale}x.gif', [260, 260])
sprite(TURTLE_A, 1).save(GIFS / 'turtle-1x.png')

# ── 88x31 button: turtle walks under the name ────────────────────────
frames, durs = [], []
for i in range(22):
    im = Image.new('RGBA', (88, 31), (24, 30, 22, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 87, 30], outline=(138, 191, 86))
    d.rectangle([1, 1, 86, 29], outline=(60, 74, 40))
    text(d, (44, 4), 'PAOLOOSE', 8, (236, 240, 214), 'ma')
    d.line([3, 26, 84, 26], fill=(60, 74, 40))
    x = -18 + i * 5
    im.alpha_composite(sprite(TURTLE_A if i % 2 else TURTLE_B), (x, 16))
    if i in (0, 11):
        text(d, (44, 4), 'PAOLOOSE', 8, (138, 191, 86), 'ma')
    frames.append(im)
    durs.append(160)
save_gif(frames, BTNS / 'paoloose.gif', durs)

# ── blinkies (150x20, two-frame blink) ───────────────────────────────
BLINKIES = [
    ('turtle powered', (138, 191, 86), (24, 30, 22), True),
    ('i love databases', (255, 214, 102), (58, 40, 12), False),
    ('linux user', (255, 255, 255), (30, 30, 46), False),
    ('segfault survivor', (255, 120, 120), (50, 14, 18), False),
    ('it works on my machine', (160, 220, 255), (14, 34, 52), False),
    ('hand coded html', (255, 190, 230), (60, 18, 48), False),
]
for label, fg, bg, turtle in BLINKIES:
    frames = []
    for k in range(2):
        im = Image.new('RGBA', (150, 20), bg + (255,))
        d = ImageDraw.Draw(im)
        border = fg if k == 0 else tuple(int(c * 0.55 + b * 0.45) for c, b in zip(fg, bg))
        d.rectangle([0, 0, 149, 19], outline=border)
        for sx in range(3, 147, 6):  # sparkle dots
            if (sx // 6 + k) % 2 == 0:
                im.putpixel((sx, 2), border + (255,))
                im.putpixel((sx + 3, 17), border + (255,))
        tx = 75 + (9 if turtle else 0)
        text(d, (tx, 6), label, 8, fg if k == 0 else border, 'ma')
        if turtle:
            im.alpha_composite(sprite(TURTLE_A if k else TURTLE_B), (4, 6))
        frames.append(im)
    slug = label.replace(' ', '-')
    save_gif(frames, GIFS / f'blinkie-{slug}.gif', [500, 500])

# ── under construction ───────────────────────────────────────────────
frames = []
for k in range(4):
    im = Image.new('RGBA', (120, 60), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(60, 2), (118, 58), (2, 58)], fill=(255, 196, 0), outline=(30, 24, 0))
    d.polygon([(60, 6), (113, 56), (7, 56)], outline=(30, 24, 0))
    for sx in range(-60, 120, 10):  # hazard stripe base
        off = (k * 3) % 10
        d.polygon([(sx + off, 58), (sx + off + 5, 58), (sx + off + 10, 50), (sx + off + 5, 50)], fill=(30, 24, 0))
    d.rectangle([0, 50, 119, 51], fill=(30, 24, 0))
    im2 = Image.new('RGBA', im.size, (0, 0, 0, 0))
    tri = Image.new('L', im.size, 0)
    ImageDraw.Draw(tri).polygon([(60, 2), (118, 58), (2, 58)], fill=255)
    im2.paste(im, mask=tri)
    im = im2
    t = sprite(TURTLE_A if k % 2 else TURTLE_B, 1)
    im.alpha_composite(t, (52, 26))
    d = ImageDraw.Draw(im)
    text(d, (60, 18), 'WIP', 8, (30, 24, 0), 'ma')
    frames.append(im)
save_gif(frames, GIFS / 'under-construction.gif', [220] * 4)

# ── new! ─────────────────────────────────────────────────────────────
frames = []
for k, (fg, bg) in enumerate([((255, 255, 255), (230, 40, 70)), ((255, 240, 0), (230, 40, 70))]):
    im = Image.new('RGBA', (30, 13), bg + (255,))
    d = ImageDraw.Draw(im)
    text(d, (15, 3), 'new!', 8, fg, 'ma')
    frames.append(im)
save_gif(frames, GIFS / 'new.gif', [400, 400])

print('gifs written to', GIFS, 'and', BTNS)
