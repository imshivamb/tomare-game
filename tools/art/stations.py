"""Per-station landmarks for the Yamanote line. Each station gets one signature silhouette
that rises above the canopy into the open sky, plus a night version with its own lights."""
import random, zlib
from PIL import Image, ImageDraw
import gen
from gen import C, hx, mix, shade, W, H

def R(d, x0, y0, x1, y1, c): d.rectangle([x0, y0, x1, y1], fill=c)

def lit(theme): return theme == 'night'

# ---------------- landmarks ----------------
def shibuya(d, th, col, rnd):
    # big-screen tower with three screens + cylindrical fashion tower with a vertical sign
    x0 = 300; R(d, x0, 40, x0 + 60, 178, col('mid-300'))
    for y in range(48, 176, 6): R(d, x0 + 2, y, x0 + 58, y, shade(col('mid-300'), .9))
    scr = [(x0 + 6, 54, x0 + 54, 84), (x0 + 6, 90, x0 + 54, 112), (x0 + 6, 118, x0 + 30, 140)]
    pals = [['#3fc1d9', '#f25f8b', '#ffd34d'], ['#7be07b', '#3f6fd9', '#ffffff'], ['#ff8a3d', '#f25f8b', '#3fc1d9']]
    for (a, b, c_, e), p in zip(scr, pals):
        R(d, a - 1, b - 1, c_ + 1, e + 1, C['ink-900'])
        base = hx(p[0]) if lit(th) else mix(hx(p[0]), C['ink-700'], .45)
        R(d, a, b, c_, e, base)
        for i in range(10):  # abstract shapes, no text, no logos
            sx, sy = rnd.randint(a, c_ - 8), rnd.randint(b, e - 5)
            R(d, sx, sy, sx + rnd.randint(3, 10), sy + rnd.randint(2, 5), hx(p[1 + i % 2]) if lit(th) else mix(hx(p[1 + i % 2]), C['ink-700'], .45))
    # cylinder tower
    cx = 150
    d.ellipse([cx - 14, 60, cx + 14, 80], fill=col('steel-100'))
    R(d, cx - 14, 70, cx + 14, 178, col('steel-100'))
    R(d, cx - 14, 70, cx - 10, 178, shade(col('steel-100'), .82)); R(d, cx + 10, 70, cx + 14, 178, shade(col('steel-100'), .9))
    R(d, cx - 3, 76, cx + 3, 160, C['tie-500'] if not lit(th) else hx('#ff5a5a'))
    for y in range(80, 158, 8): R(d, cx - 1, y, cx + 1, y + 3, C['paper-100'])

def harajuku(d, th, col, rnd):
    # Meiji forest: a dark band of big tree crowns, and a huge plain-wood torii
    for i in range(26):
        x = rnd.randint(-10, W); r = rnd.randint(14, 26); y = rnd.randint(96, 128)
        d.ellipse([x - r, y - r, x + r, y + r + 30], fill=col('leaf-500' if i % 3 else 'leaf-300'))
    wood = col('bag-500') if not lit(th) else shade(C['bag-500'], .55)
    x0, y0 = 330, 52
    R(d, x0 - 6, y0, x0 + 86, y0 + 6, wood); R(d, x0 - 10, y0 - 3, x0 - 4, y0 + 2, wood); R(d, x0 + 84, y0 - 3, x0 + 90, y0 + 2, wood)
    R(d, x0 + 2, y0 + 7, x0 + 78, y0 + 10, shade(wood, .8))
    R(d, x0, y0 + 20, x0 + 80, y0 + 25, wood)
    R(d, x0 + 10, y0 + 7, x0 + 17, 178, wood); R(d, x0 + 63, y0 + 7, x0 + 70, 178, wood)
    R(d, x0 + 37, y0 + 10, x0 + 43, y0 + 20, shade(wood, .8))
    if lit(th): d.ellipse([60, 20, 80, 40], fill=C['paper-100'])  # moon over the forest

def shinjuku(d, th, col, rnd):
    if not lit(th):  # rare clear-day Fuji on the horizon, far left
        d.polygon([(10, 150), (60, 112), (110, 150)], fill=mix(hx('#7d93b5'), C['sky-100'], .35))
        d.polygon([(48, 121), (60, 112), (72, 121), (66, 124), (60, 120), (54, 124)], fill=C['paper-100'])
    towers = [(170, 30, 34), (212, 18, 30), (250, 44, 26), (390, 36, 32)]
    for x, top, w in towers:
        R(d, x, top, x + w, 178, col('far-200'))
        for y in range(top + 4, 176, 5):
            for wx in range(x + 2, x + w - 2, 4):
                c = C['lamp-300'] if lit(th) and rnd.random() < .45 else shade(col('far-200'), .85)
                d.point((wx, y), fill=c); d.point((wx + 1, y), fill=c)
        if lit(th): d.point((x + w // 2, top - 1), fill=hx('#ff4040'))
    # the cocoon tower: a tall rounded lattice
    cx = 310
    d.ellipse([cx - 16, 8, cx + 16, 190], fill=col('glass-500'))
    for y in range(14, 178, 6): d.arc([cx - 16, y - 40, cx + 16, y + 40], 200, 340, fill=col('steel-300'))
    if lit(th): d.point((cx, 8), fill=hx('#ff4040'))
    # clock tower with spire
    x = 350
    R(d, x, 40, x + 22, 178, col('mid-300')); d.polygon([(x, 40), (x + 11, 22), (x + 22, 40)], fill=col('mid-300'))
    R(d, x + 10, 6, x + 12, 22, col('steel-500')); d.ellipse([x + 6, 46, x + 16, 56], fill=C['paper-100'] if not lit(th) else C['lamp-300'])
    R(d, x + 10, 48, x + 11, 51, C['ink-900'])

def akihabara(d, th, col, rnd):
    # a wall of signboard buildings: every face covered in colourful blank sign panels
    signs = ['#d9483b', '#3f6fd9', '#f2c230', '#7be07b', '#f25f8b', '#3fc1d9', '#ffffff']
    x = 120
    for bw in (44, 36, 52, 40, 48):
        top = rnd.randint(52, 80); R(d, x, top, x + bw, 178, col('mid-300'))
        for y in range(top + 4, 172, 14):
            c = hx(rnd.choice(signs)); c = c if lit(th) else mix(c, C['paper-100'], .15)
            R(d, x + 3, y, x + bw - 3, y + 10, c)
            for k in range(3):  # glyph-ish marks, not real text
                gx = x + 6 + k * (bw - 12) // 3
                R(d, gx, y + 3, gx + 4, y + 7, C['ink-900'] if not lit(th) else C['paper-100'])
        vx = x + bw - 8; R(d, vx, top - 14, vx + 6, top + 40, hx(rnd.choice(signs)) if lit(th) else col('cap-500'))
        x += bw + 2

def ueno(d, th, col, rnd):
    # park: cherry trees, a five-storey pagoda, a row of paper lanterns
    for i in range(18):
        x = rnd.randint(-10, W); r = rnd.randint(10, 18); y = rnd.randint(130, 150)
        d.ellipse([x - r, y - r, x + r, y + r], fill=hx('#f4b6c2') if not lit(th) else hx('#b98a9a'))
    x0, base = 340, 178
    for i in range(5):
        y = base - 20 - i * 20; w = 52 - i * 6
        R(d, x0 - w // 2 + 6, y, x0 + w // 2 - 6, y + 14, col('cap-500') if not lit(th) else hx('#8a3b33'))
        d.polygon([(x0 - w // 2 - 4, y + 2), (x0, y - 8), (x0 + w // 2 + 4, y + 2)], fill=col('ink-700'))
    R(d, x0 - 1, base - 120, x0 + 1, base - 96, col('gold-400'))
    for lx in range(60, 300, 18):
        d.line([lx, 96, lx + 18, 98], fill=col('ink-700'))
        R(d, lx + 6, 98, lx + 11, 105, hx('#ffb04a') if lit(th) else C['paper-100'])
        R(d, lx + 6, 101, lx + 11, 101, C['tie-500'])

def tokyo(d, th, col, rnd):
    # glass towers behind a long red-brick station hall with two domes
    for x, top, w in ((120, 30, 40), (300, 20, 46), (380, 46, 36)):
        R(d, x, top, x + w, 178, col('glass-500'))
        for y in range(top + 3, 176, 4):
            R(d, x + 2, y, x + w - 2, y, C['lamp-300'] if lit(th) and rnd.random() < .5 else shade(col('glass-500'), 1.15))
    brick = hx('#b5553c') if not lit(th) else hx('#7a3a2c')
    R(d, 60, 120, 440, 178, brick)
    for y in range(124, 176, 8):
        for x in range(64, 436, 10): R(d, x, y, x + 5, y + 4, C['paper-100'] if not lit(th) else C['lamp-300'])
    for cx in (110, 390):
        R(d, cx - 22, 104, cx + 22, 120, brick); d.ellipse([cx - 22, 84, cx + 22, 124], fill=col('ink-500'))
        R(d, cx - 1, 78, cx + 1, 86, col('steel-500'))
    R(d, 60, 118, 440, 119, C['paper-100'])

def hamamatsucho(d, th, col, rnd):
    # the red and white lattice tower
    cx, top = 330, 6
    red = hx('#e0482f') if not lit(th) else hx('#ff9a3c'); white = C['paper-100'] if not lit(th) else hx('#ffd08a')
    for y in range(top + 20, 178):
        t = (y - top) / (178 - top); hw = int(3 + t * t * 44)
        band = red if ((y - top) // 24) % 2 == 0 else white
        d.point((cx - hw, y), fill=band); d.point((cx + hw, y), fill=band)
        if y % 6 == 0:
            for x in range(cx - hw, cx + hw, 2): d.point((x, y), fill=band)
    for dy, w in ((60, 18), (100, 26)):
        R(d, cx - w, top + dy, cx + w, top + dy + 6, red)
    R(d, cx - 1, top, cx + 1, top + 20, col('steel-300'))

LANDMARKS = {'shibuya': shibuya, 'harajuku': harajuku, 'shinjuku': shinjuku, 'akihabara': akihabara,
             'ueno': ueno, 'tokyo': tokyo, 'hamamatsucho': hamamatsucho}

# hook into the scene composer: draw the landmark after the generic city, before the station
_orig_scene = gen.scene
def scene_with(station):
    def s(theme='day', seed=7):
        im, col = _orig_scene(theme, seed)
        d = ImageDraw.Draw(im); rnd = random.Random(zlib.crc32(station.encode()) % 1000)  # stable across runs (hash() is salted per process)
        # clear a little of the generic city where the landmark stands, then draw it
        LANDMARKS[station](d, theme, col, rnd)
        # redraw canopy over landmark bases so layering stays right
        d.rectangle([0, 112, W, 121], fill=col('roof-300')); d.rectangle([0, 121, W, 123], fill=col('roof-500'))
        d.rectangle([0, 111, W, 111], fill=col('ink-700'))
        for lx in range(20, W, 60):
            d.rectangle([lx, 124, lx + 10, 125], fill=C['lamp-300'] if theme != 'day' else col('paper-100'))
        return im, col
    return s

NEW_MOTIFS = {
 'akihabara-joystick': [
  "....................", "........XXXX........", ".......XXXXXX.......", ".......XXXXXX.......",
  "........XXXX........", ".........XX.........", ".........XX.........", ".........XX.........",
  "..XXXXXXXXXXXXXXXX..", ".XXXXXXXXXXXXXXXXXX.", ".XX..XXXXXXXXX..XXX.", ".X....XXXXXXX....XX.",
  ".XX..XXXXXXXXX..XXX.", ".XXXXXXXXXXXXXXXXXX.", ".XXXXXXX....XXXXXXX.", ".XXXXXX.XX.X.XXXXXX.",
  ".XXXXXXXXXXXXXXXXXX.", "..XXXXXXXXXXXXXXXX..", "....................", "...................."],
 'hamamatsucho-tower': [
  ".........XX.........", ".........XX.........", "........XXXX........", "........X..X........",
  ".......XXXXXX.......", ".......X.XX.X.......", "......XXXXXXXX......", "......X..XX..X......",
  ".....XXXXXXXXXX.....", ".....X.X.XX.X.X.....", "....XXXXXXXXXXXX....", "....X..X.XX.X..X....",
  "...XXXXXXXXXXXXXX...", "...X.X..XXXX..X.X...", "..XX...XX..XX...XX..", "..X...XX....XX...X..",
  ".XX..XX......XX..XX.", ".X..XX........XX..X.", "XXXXXX........XXXXXX", "...................."],
}

if __name__ == '__main__':
    OUT = gen.OUT
    gen.MOTIFS.update(NEW_MOTIFS)
    for i, m in enumerate(NEW_MOTIFS):
        gen.stamp(m, 'stamp-indigo' if i % 2 == 0 else 'stamp-red', seed=20 + i).save(f'{OUT}/stamp-{m}.png')
    for st in LANDMARKS:
        gen.scene = scene_with(st)
        for th in ('day', 'night'):
            gen.compose(th, seed=7 + len(st)).save(f'{OUT}/station-{st}-{th}.png')
    gen.scene = _orig_scene
    print('ok')
