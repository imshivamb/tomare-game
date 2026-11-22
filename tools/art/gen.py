"""Tomare! pixel art generator: sprites, stamps, parallax layers, composite scenes.
All art is authored at 1x (one art pixel = one image pixel). Scale with nearest-neighbour only."""
import json, random, os
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'art')
SRC = os.path.join(ROOT, 'art')  # machine-readable sources (sprites.json) stay out of public assets
os.makedirs(OUT, exist_ok=True)

def hx(s):
    s = s.lstrip('#'); return tuple(int(s[i:i+2], 16) for i in (0, 2, 4)) + (255,)

# ---------- master palette (day) ----------
P = {
 'ink-900': '#1b1d2a', 'ink-700': '#3a3f58', 'ink-500': '#5f6482',
 'paper-100': '#f4efe4', 'paper-200': '#e6dcc8',
 'sky-100': '#cfeaf2', 'sky-200': '#a6d8e8', 'sky-300': '#7fc3dc',
 'far-100': '#b7cddb', 'far-200': '#9db7ca',
 'mid-100': '#efd9bd', 'mid-200': '#e0bd98', 'mid-300': '#c7d3dc', 'mid-400': '#d98b6b', 'mid-500': '#8fa6b8',
 'leaf-300': '#6fae5a', 'leaf-500': '#4b8a45',
 'steel-100': '#e3e8ee', 'steel-300': '#b0b9c5', 'steel-500': '#76818f',
 'glass-500': '#45607d', 'glass-100': '#cfe7f5',
 'yamanote-300': '#9bd15a', 'yamanote-500': '#6fb03a', 'yamanote-700': '#477a26',
 'concrete-100': '#cfc8b8', 'concrete-300': '#aaa290', 'concrete-500': '#857e6e',
 'tactile-400': '#f2c230', 'mark-500': '#f07b2c',
 'roof-300': '#7d8b99', 'roof-500': '#56626f',
 'lamp-300': '#ffe39a',
 'skin-300': '#f1c7a3', 'skin-500': '#d9a47f',
 'hair-900': '#2b2430', 'hair-300': '#c9c6cf',
 'shirt-100': '#f6f4ee', 'suit-700': '#2e3a5c', 'suit-500': '#47557d',
 'gakuran-900': '#262a36', 'cardigan-500': '#8a64a8', 'tee-400': '#f2c230', 'shorts-300': '#c9a97a',
 'bag-500': '#8a5a3a', 'tie-500': '#c8323a', 'cap-500': '#d9483b', 'gold-400': '#e8b23a',
 'stamp-red': '#c43b3b', 'stamp-indigo': '#2f4b8f',
 # Stage 2 polish: weathered shrine wood, cherry blossom, brick, new cast
 'wood-500': '#5e5246', 'wood-700': '#463d34',
 'sakura-200': '#f4b6c2', 'brick-500': '#b5553c', 'vermilion-500': '#c8473a',
 'pink-300': '#f49ac1', 'kimono-500': '#3f5fa8',
}
C = {k: hx(v) for k, v in P.items()}
T = (0, 0, 0, 0)

def from_map(rows, legend):
    h = len(rows); w = max(len(r) for r in rows)
    im = Image.new('RGBA', (w, h), T); px = im.load()
    for y, r in enumerate(rows):
        for x, ch in enumerate(r):
            if ch != '.':
                px[x, y] = C[legend[ch]]
    return im

# ---------- passengers (9 x 17), palette-indexed maps ----------
PEOPLE = {
 'salaryman': (["...ooo...", "..ohhho..", ".ohhhhho.", ".ohssssho", ".osososo.", ".ossssso.",
                "..ooooo..", ".onwrwno.", "onnwrwnno", "onnwrwnno", "onnnnnnno", "osnnnnnso",
                ".onnnnno.", ".onnonno.", ".onnonno.", ".onnonno.", ".ooo.ooo."],
               {'o': 'ink-900', 'h': 'hair-900', 's': 'skin-300', 'n': 'suit-700', 'w': 'shirt-100', 'r': 'tie-500'}),
 'student':   (["...ooo...", "..ohhho..", ".ohhhhho.", ".ohssssho", ".osososo.", ".ossssso.",
                "..ooooo..", ".odwwwdo.", "oddddddbo", "oddddddbo", "oddddddbo", "osddddsbo",
                ".odddddo.", ".oddoddo.", ".oddoddo.", ".oddoddo.", ".ooo.ooo."],
               {'o': 'ink-900', 'h': 'hair-900', 's': 'skin-300', 'd': 'gakuran-900', 'w': 'shirt-100', 'b': 'bag-500'}),
 'grandma':   ([".........", "...ooo...", "..oHHHo..", ".oHHHHHo.", ".oHssssHo", ".osososo.",
                ".ossssso.", "..ooooo..", ".opppppo.", "opppppppo", "opppppppo", "osppppps.",
                ".opppppo.", ".opppppo.", "..ossso..", "..os.so..", "..oo.oo.."],
               {'o': 'ink-900', 'H': 'hair-300', 's': 'skin-300', 'p': 'cardigan-500'}),
 'fashion':   (["..o...o..", ".oPoooPo.", "oPPPPPPPo", "oPPssssPo", ".osososo.", ".ossssso.",
                "..ooooo..", ".owPPPwo.", "owPPPPPwo", "owPPPPPwo", "owwwwwwwo", "oswPwPwso",
                ".owPwPwo.", "..os.so..", "..os.so..", ".oPPoPPo.", ".ooo.ooo."],
               {'o': 'ink-900', 'P': 'pink-300', 's': 'skin-300', 'w': 'shirt-100'}),
 'kimono':    (["...ooo...", "..ohhho..", ".ohhhhho.", ".ohssssho", ".osososo.", ".ossssso.",
                "..ooooo..", ".oKwKKKo.", "oKKKwKKKo", "oKKKKwKKo", "ogggggggo", "osKKKKKso",
                ".oKKKKKo.", ".oKKKKKo.", ".oKKKKKo.", "..oKKKo..", "..ow.wo.."],
               {'o': 'ink-900', 'h': 'hair-900', 's': 'skin-300', 'K': 'kimono-500', 'w': 'shirt-100', 'g': 'gold-400'}),
 'gamer':     (["..ooooo..", ".ohhhhho.", "rohhhhhor", "rohssssor", ".ooosooo.", ".ossssso.",
                "..ooooo..", ".ocwcwco.", "occcwcccb", "owcccccwb", "occcwcccb", "osccccccb",
                ".oyyyyyo.", ".oyyoyyo.", ".oyyoyyo.", ".oyyoyyo.", ".ooo.ooo."],
               {'o': 'ink-900', 'h': 'hair-900', 's': 'skin-300', 'r': 'tie-500', 'c': 'suit-500', 'w': 'shirt-100', 'b': 'bag-500', 'y': 'gakuran-900'}),
 'tourist':   (["..oooo...", ".occcco..", "ocoooooo.", ".ohssssho", ".osososo.", ".ossssso.",
                "..ooooo..", ".ottttob.", "ottttttbo", "ottttttbo", "ottttttbo", "osttttsbo",
                ".otttttob", ".oyyoyyo.", ".osoosso.", ".osoosso.", ".ooo.ooo."],
               {'o': 'ink-900', 'c': 'cap-500', 'h': 'hair-900', 's': 'skin-300', 't': 'tee-400', 'b': 'bag-500', 'y': 'shorts-300'}),
}

def lean(im, d):
    """Sway frame: shift the upper body d px (passengers lurch when you brake hard)."""
    w, h = im.size; out = Image.new('RGBA', (w + 2, h), T)
    for y in range(h):
        row = im.crop((0, y, w, y + 1))
        off = 1 + (d if y < 10 else (d // 2 if y < 13 else 0))
        out.paste(row, (off, y), row)
    return out

# ---------- station attendant pointing and calling (14 x 19) ----------
ATTENDANT = ([
 "...ooooo......", "..onnnnno.....", ".ooyyyyyoo....", "..ohhhhho.....", "..ossssso.....",
 "..osososo.....", "..ossssso.....", "...ooooo......", "..onnwnnoooooo", ".onnnwnnngggo.",
 ".onnnwnnoooo..", ".ognnnnno.....", "..onnnnno.....", "..onnnnno.....", "..onnonno.....",
 "..onnonno.....", "..onnonno.....", "..onnonno.....", "..ooo.ooo....."],
 {'o': 'ink-900', 'n': 'suit-700', 'y': 'gold-400', 'h': 'hair-900', 's': 'skin-300', 'w': 'shirt-100', 'g': 'shirt-100'})

# ---------- eki stamp motifs (20 x 20, one ink) ----------
MOTIFS = {
 'shibuya-dog': [
  "....................", ".....XX.............", "....XXXX............", "....XXXXXX..........",
  "...XXX.XXXX.........", "..XXXXXXXXX.........", "...XXXXXXXX.........", ".....XXXXXX.........",
  "......XXXXXX........", "......XXXXXXXXXX....", "......XXXXXXXXXXXX..", "......XXXXXXXXXXXXX.",
  "......XXXXXXXXXXXXXX", "......XXXX.XXXXXXXX.", "......XXXX.XXXXXXX..", "......XXXX.XXXXXXX..",
  "......XXXX..XXXXXX..", ".....XXXXX.XXXXXXX..", ".....XXXXX.XXXXXXX..", "...................."],
 'harajuku-torii': [
  "....................", "X..................X", "XXXXXXXXXXXXXXXXXXXX", ".XXXXXXXXXXXXXXXXXX.",
  "..XXXXXXXXXXXXXXXX..", "....XX...XX...XX....", "....XX...XX...XX....", "..XXXXXXXXXXXXXXXX..",
  "..XXXXXXXXXXXXXXXX..", "....XX........XX....", "....XX........XX....", "....XX........XX....",
  "....XX........XX....", "....XX........XX....", "....XX........XX....", "....XX........XX....",
  "....XX........XX....", "...XXXX......XXXX...", "XXXXXXXXXXXXXXXXXXXX", "...................."],
 'shinjuku-towers': [
  "........X...........", "........X...........", ".......XXX..........", "......XXXXX.........",
  "......X.X.X.........", "......XXXXX....XXX..", "......X.X.X....X.X..", "..XXX.XXXXX....XXX..",
  "..X.X.X.X.X....X.X..", "..XXX.XXXXX.XX.XXX..", "..X.X.X.X.X.XX.X.X..", "..XXX.XXXXX.XX.XXX..",
  "..X.X.X.X.X.XX.X.X..", "..XXX.XXXXX.XX.XXX..", "..X.X.X.X.X.XX.X.X..", "..XXX.XXXXX.XX.XXX..",
  "..X.X.X.X.X.XX.X.X..", "..XXX.XXXXX.XX.XXX..", "XXXXXXXXXXXXXXXXXXXX", "...................."],
 'ueno-panda': [
  "....................", "..XXXX........XXXX..", ".XXXXXX......XXXXXX.", ".XXXXXXXXXXXXXXXXXX.",
  "..XXX..........XXX..", "..X..............X..", ".X................X.", ".X...XXX....XXX...X.",
  "X...XXXXX..XXXXX...X", "X...XX.XX..XX.XX...X", "X...XXXXX..XXXXX...X", "X....XXX....XXX....X",
  "X........XX........X", "X.......XXXX.......X", ".X........XX......X.", ".X.....X....X.....X.",
  "..X.....XXXX.....X..", "...XX..........XX...", ".....XXXXXXXXXX.....", "...................."],
 'tokyo-station': [
  "....................", "..X.............X...", ".XXX...........XXX..", "XXXXX....X....XXXXX.",
  "XXXXX...XXX...XXXXX.", "X.X.X..XXXXX..X.X.X.", "XXXXXXXXXXXXXXXXXXXX", "X.X.X.X.X.X.X.X.X.X.",
  "XXXXXXXXXXXXXXXXXXXX", "X.X.X.X.X.X.X.X.X.X.", "XXXXXXXXXXXXXXXXXXXX", "X..X..X..XX..X..X..X",
  "X..X..X..XX..X..X..X", "XXXXXXXXXXXXXXXXXXXX", "....................", "XXXXXXXXXXXXXXXXXXXX",
  "...................."] + ["...................."] * 3,
}

def stamp(motif, ink, gold=True, seed=1):
    """48x48 eki stamp: double ring + motif, with ink dropout for a hand-pressed feel."""
    rnd = random.Random(seed); s = 48
    im = Image.new('RGBA', (s, s), T); px = im.load(); c = C[ink]
    cx = cy = 23.5
    for y in range(s):
        for x in range(s):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** .5
            if 21.5 <= d < 23.5 or (gold and 18.5 <= d < 19.5):
                px[x, y] = c
    m = MOTIFS[motif]
    for y, r in enumerate(m):
        for x, ch in enumerate(r):
            if ch == 'X': px[14 + x, 13 + y] = c
    # dropout: 6% of ink pixels missing, never in the outer ring's first pixel row
    for y in range(s):
        for x in range(s):
            if px[x, y][3] and rnd.random() < .06: px[x, y] = T
    return im

# ---------- train car (side view, 160 x 44), lead car has the cab on the right ----------
def train_car(lead=False):
    w, h = 160, 44
    im = Image.new('RGBA', (w, h), T); d = ImageDraw.Draw(im)
    body_r = w - 1 if not lead else w - 1
    # roof + equipment
    d.rectangle([2, 4, w - 3, 7], fill=C['steel-500'])
    for x0 in (30, 100):
        d.rectangle([x0, 1, x0 + 22, 4], fill=C['steel-300']); d.rectangle([x0, 1, x0 + 22, 1], fill=C['ink-700'])
    # body
    d.rectangle([1, 8, w - 2, 37], fill=C['steel-100'])
    d.rectangle([1, 8, w - 2, 9], fill=C['steel-300'])
    # windows band
    for x0 in range(6, w - 10, 20):
        d.rectangle([x0, 13, x0 + 9, 21], fill=C['glass-500'])
        d.point([(x0 + 1, 14), (x0 + 2, 14), (x0 + 1, 15)], fill=C['glass-100'])
    # line colour band
    d.rectangle([1, 26, w - 2, 28], fill=C['yamanote-500'])
    d.rectangle([1, 29, w - 2, 29], fill=C['yamanote-700'])
    # 4 doors, each 12 px wide, green framed, with windows: door centres are the stop reference
    doors = [22, 62, 102, 142]
    for cx in doors:
        x0 = cx - 6
        d.rectangle([x0, 11, x0 + 11, 37], fill=C['yamanote-500'])
        d.rectangle([x0 + 1, 12, x0 + 10, 37], fill=C['steel-100'])
        d.rectangle([x0 + 2, 13, x0 + 4, 22], fill=C['glass-500'])
        d.rectangle([x0 + 7, 13, x0 + 9, 22], fill=C['glass-500'])
        d.line([x0 + 5, 12, x0 + 5, 37], fill=C['steel-300']); d.line([x0 + 6, 12, x0 + 6, 37], fill=C['steel-300'])
    # skirt + bogies
    d.rectangle([3, 38, w - 4, 39], fill=C['steel-500'])
    for bx in (18, 126):
        d.rectangle([bx, 40, bx + 16, 41], fill=C['ink-700'])
        for wx in (bx + 1, bx + 11):
            d.ellipse([wx, 39, wx + 4, 43], fill=C['ink-900']); d.point((wx + 2, 41), fill=C['steel-300'])
    if lead:
        # cab nose on the right: dark windscreen, headlight, green front
        d.rectangle([w - 12, 8, w - 2, 37], fill=C['yamanote-500'])
        d.polygon([(w - 12, 10), (w - 3, 12), (w - 3, 23), (w - 12, 23)], fill=C['ink-700'])
        d.point([(w - 10, 12), (w - 9, 12)], fill=C['glass-100'])
        d.rectangle([w - 6, 28, w - 3, 30], fill=C['lamp-300'])
        d.rectangle([w - 12, 33, w - 2, 37], fill=C['ink-700'])
    # outline
    for y in range(h):
        for x in range(w):
            pass
    out = outline(im)
    return out, doors

def outline(im):
    """1px ink-900 outline around opaque shape (selective outlining, 3DS-era style)."""
    w, h = im.size; src = im.load()
    out = Image.new('RGBA', (w, h), T); out.paste(im, (0, 0)); o = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] == 0:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3]:
                        o[x, y] = C['ink-900']; break
    return out

# ---------- scene composer (480 x 270) ----------
W, H = 480, 270

def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c[:3]) + (255,)

def mix(a, b, t):
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3)) + (255,)

THEMES = {
 'day':   {'sky': ['sky-100', 'sky-200', 'sky-300'], 'dark': 1.0, 'tint': None, 'lit': .08},
 'rain':  {'sky': None, 'dark': .82, 'tint': (150, 160, 175), 'lit': .25},
 'night': {'sky': None, 'dark': .45, 'tint': (40, 50, 90), 'lit': .7},
}

def scene(theme='day', seed=7):
    rnd = random.Random(seed); th = THEMES[theme]
    def col(k):
        c = C[k]
        if th['tint']: c = mix(c, th['tint'] + (255,), .35 if theme == 'rain' else .55)
        return shade(c, th['dark']) if theme != 'day' else c
    im = Image.new('RGBA', (W, H), C['sky-100']); d = ImageDraw.Draw(im)
    skyc = {'day': C['sky-100'], 'rain': hx('#adb4be'), 'night': hx('#2e3b63')}[theme]
    def haze(c, t): return mix(c, skyc, t)
    # sky: flat bands (no gradients), dithered seams
    if theme == 'day': bands = [C['sky-300'], C['sky-200'], C['sky-100']]
    elif theme == 'rain': bands = [hx('#7d8796'), hx('#959eab'), hx('#adb4be')]
    else: bands = [hx('#141a33'), hx('#1f2a4a'), hx('#2e3b63')]
    edges = [0, 50, 100, 175]
    for i, c in enumerate(bands):
        d.rectangle([0, edges[i], W, edges[i + 1]], fill=c)
        if i:
            for x in range(0, W, 2):
                d.point((x + (edges[i] % 2), edges[i]), fill=bands[i - 1])
    if theme == 'night':
        for _ in range(40): d.point((rnd.randrange(W), rnd.randrange(80)), fill=C['paper-100'])
    # far skyline
    x = 0
    while x < W:
        bw = rnd.randint(14, 34); bh = rnd.randint(30, 80)
        d.rectangle([x, 160 - bh, x + bw, 175], fill=haze(col('far-200' if rnd.random() < .5 else 'far-100'), .3))
        if theme == 'night':
            for _ in range(bw * bh // 60):
                d.point((x + rnd.randint(2, bw - 2), 160 - bh + rnd.randint(3, bh)), fill=C['lamp-300'])
        x += bw + rnd.randint(0, 3)
    # mid buildings: apartments with balconies, billboard, trees
    x = -6
    while x < W:
        kind = rnd.random(); bw = rnd.randint(36, 64); bh = rnd.randint(36, 62); top = 178 - bh
        base = rnd.choice(['mid-100', 'mid-200', 'mid-300', 'mid-400'])
        bc = haze(col(base), .28)
        d.rectangle([x, top, x + bw, 178], fill=bc)
        d.rectangle([x, top, x + bw, top + 1], fill=shade(bc, .85))
        for fy in range(top + 6, 176, 8):
            d.rectangle([x + 2, fy + 4, x + bw - 2, fy + 4], fill=shade(bc, .8))  # balcony rail
            for wx in range(x + 4, x + bw - 6, 9):
                lit = rnd.random() < th['lit']
                d.rectangle([wx, fy, wx + 4, fy + 3], fill=C['lamp-300'] if lit else haze(col('glass-500'), .35))
        if kind < .25 and bw >= 44:  # rooftop billboard, blank shapes only (no text, no brands)
            d.rectangle([x + 6, top - 12, x + bw - 6, top - 3], fill=col('paper-100'))
            d.rectangle([x + 9, top - 10, x + 20, top - 5], fill=col('cap-500'))
            d.rectangle([x + 23, top - 9, x + bw - 9, top - 8], fill=col('ink-500'))
            d.rectangle([x + 23, top - 6, x + bw - 14, top - 6], fill=col('ink-500'))
            d.line([x + 10, top - 3, x + 10, top], fill=col('ink-700')); d.line([x + bw - 10, top - 3, x + bw - 10, top], fill=col('ink-700'))
        x += bw + rnd.randint(2, 10)
        if rnd.random() < .3:
            tx = x - 2
            d.ellipse([tx, 160, tx + 14, 178], fill=col('leaf-300')); d.ellipse([tx + 3, 166, tx + 15, 178], fill=col('leaf-500'))
    # track bed behind platform
    d.rectangle([0, 178, W, 214], fill=col('concrete-500'))
    d.rectangle([0, 210, W, 211], fill=col('steel-500'))
    # canopy roof + pillars (station structure, drawn before train so the train sits under it)
    d.rectangle([0, 112, W, 121], fill=col('roof-300')); d.rectangle([0, 121, W, 123], fill=col('roof-500'))
    d.rectangle([0, 111, W, 111], fill=col('ink-700'))
    for lx in range(20, W, 60):
        d.rectangle([lx, 124, lx + 10, 125], fill=C['lamp-300'] if theme != 'day' else col('paper-100'))
    return im, col

def compose(theme='day', train_x=150, mark_x=None, crowd=True, seed=7):
    im, col = scene(theme, seed); d = ImageDraw.Draw(im); rnd = random.Random(seed + 1)
    lead, doors = train_car(lead=True); car, _ = train_car(False)
    # train: two cars, lead on the right
    ty = 170
    im.alpha_composite(car, (train_x - 162, ty))
    im.alpha_composite(lead, (train_x, ty))
    # platform (near side): top surface + tactile strip + front face
    d.rectangle([0, 196, W, 205], fill=col('concrete-100'))
    d.rectangle([0, 197, W, 199], fill=col('tactile-400'))
    for x in range(0, W, 3): d.point((x, 198), fill=shade(col('tactile-400'), .85))
    d.rectangle([0, 206, W, 241], fill=col('concrete-300'))
    d.rectangle([0, 206, W, 208], fill=col('concrete-500'))  # shadow under the platform lip
    for x in range(0, W, 24): d.rectangle([x, 209, x, 241], fill=col('concrete-500'))
    for x in range(6, W, 48):  # cable trough lids
        d.rectangle([x, 226, x + 30, 229], fill=shade(col('concrete-300'), .9))
    d.rectangle([0, 196, W, 196], fill=col('concrete-500'))
    # pillars in front of train, from canopy to platform
    for px_ in range(40, W, 120):
        d.rectangle([px_, 124, px_ + 4, 196], fill=col('roof-500')); d.rectangle([px_, 124, px_, 196], fill=col('ink-700'))
    # hanging station name board (blank: text is drawn in the pixel font at runtime)
    bx = 300
    d.line([bx + 6, 124, bx + 6, 132], fill=col('ink-700')); d.line([bx + 50, 124, bx + 50, 132], fill=col('ink-700'))
    d.rectangle([bx, 132, bx + 56, 150], fill=col('paper-100'))
    d.rectangle([bx, 132, bx + 56, 132], fill=col('ink-700')); d.rectangle([bx, 150, bx + 56, 150], fill=col('ink-700'))
    d.rectangle([bx, 145, bx + 56, 147], fill=col('yamanote-500'))
    # stop position mark: orange plate on a post at the platform edge
    if mark_x is None: mark_x = train_x + doors[2]
    d.rectangle([mark_x - 4, 182, mark_x + 4, 190], fill=col('mark-500'))
    d.rectangle([mark_x - 4, 182, mark_x + 4, 182], fill=col('ink-900'))
    d.line([mark_x, 190, mark_x, 196], fill=col('ink-700'))
    d.point([(mark_x - 1, 185), (mark_x, 185), (mark_x + 1, 185), (mark_x + 1, 186), (mark_x, 187), (mark_x, 188)], fill=col('paper-100'))
    # waiting passengers on the platform, lined up by the marked door
    if crowd:
        order = ['salaryman', 'student', 'grandma', 'tourist', 'salaryman', 'student']
        for i, name in enumerate(order):
            rows, leg = PEOPLE[name]; p = from_map(rows, leg)
            if theme != 'day':
                p = Image.eval(p, lambda v: v)  # keep sprites readable; scene light handles mood
            xx = 20 + i * 70 + rnd.randint(-8, 8)
            im.alpha_composite(p, (xx, 204 - p.size[1]))
        att = from_map(*ATTENDANT)
        im.alpha_composite(att, (mark_x + 10, 204 - att.size[1]))
    # foreground: catenary pole + wire + fence, fastest layer
    d.rectangle([0, 241, W, H], fill=col('concrete-500'))
    for x in range(0, W, 6): d.rectangle([x, 246, x + 3, 247], fill=col('steel-500'))
    for x in range(0, W, 6): d.rectangle([x, 258, x + 3, 259], fill=col('steel-500'))
    d.rectangle([0, 250, W, 251], fill=col('steel-300')); d.rectangle([0, 262, W, 263], fill=col('steel-300'))
    for fx in (12, 452):
        d.rectangle([fx, 70, fx + 7, H], fill=col('ink-700')); d.rectangle([fx + 1, 70, fx + 2, H], fill=col('ink-500'))
        d.rectangle([fx - 10, 84, fx + 18, 86], fill=col('ink-700'))
    d.line([0, 92, W, 95], fill=col('ink-700'))
    # rain streaks angled by speed
    if theme == 'rain':
        for _ in range(260):
            x0, y0 = rnd.randrange(W + 40), rnd.randrange(H)
            d.line([x0, y0, x0 - 4, y0 + 7], fill=hx('#dfe7f0'))
        for x in range(0, W, 7):  # wet platform glints
            if rnd.random() < .5: d.rectangle([x, 201, x + 3, 201], fill=hx('#e6edf3'))
    if theme == 'night':  # lamp pools on the platform
        for lx in range(20, W, 60):
            d.rectangle([lx - 4, 200, lx + 14, 204], fill=mix(col('concrete-100'), C['lamp-300'], .5))
    return im

def up(im, k):
    return im.resize((im.size[0] * k, im.size[1] * k), Image.NEAREST)

if __name__ == '__main__':
    files = {}
    for t in ('day', 'rain', 'night'):
        compose(t).save(f'{OUT}/scene-{t}.png')
    lead, doors = train_car(True); car, _ = train_car(False)
    lead.save(f'{OUT}/train-lead-car.png'); car.save(f'{OUT}/train-car.png')
    for name, (rows, leg) in PEOPLE.items():
        p = from_map(rows, leg); p.save(f'{OUT}/passenger-{name}.png')
        lean(p, 1).save(f'{OUT}/passenger-{name}-lean.png')
    from_map(*ATTENDANT).save(f'{OUT}/attendant-pointing.png')
    for i, m in enumerate(MOTIFS):
        stamp(m, 'stamp-red' if i % 2 == 0 else 'stamp-indigo', seed=i + 3).save(f'{OUT}/stamp-{m}.png')
    # sprite sheet of characters for docs (4x)
    sheet = Image.new('RGBA', (8 + 6 * 14, 24), T)
    for i, name in enumerate(PEOPLE):
        sheet.alpha_composite(from_map(*PEOPLE[name]), (4 + i * 14, 4))
    sheet.alpha_composite(from_map(*ATTENDANT), (4 + 4 * 14, 3))
    sheet.save(f'{OUT}/cast-sheet.png')
    # machine-readable source maps for Claude Code
    src = {'palette': P,
           'note': 'Palette-indexed pixel maps. "." = transparent. Render 1 char = 1 art pixel, scale with nearest-neighbour.',
           'passengers': {k: {'rows': v[0], 'legend': v[1]} for k, v in PEOPLE.items()},
           'attendant': {'rows': ATTENDANT[0], 'legend': ATTENDANT[1]},
           'stampMotifs': MOTIFS,
           'train': {'carSize': [160, 44], 'doorCentersX': doors, 'note': 'Generated procedurally in gen.py (train_car). Door centre x is the stop reference.'}}
    # merge into the existing file so keys added by other scripts (stationLandmarks, extra motifs) survive
    path = f'{SRC}/sprites.json'
    prev = json.load(open(path)) if os.path.exists(path) else {}
    motifs = {**prev.get('stampMotifs', {}), **src['stampMotifs']}
    prev.update(src); prev['stampMotifs'] = motifs
    json.dump(prev, open(path, 'w'), indent=1)
    print('ok', doors)
