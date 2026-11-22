"""Separate, tileable pieces of the station scene for the in-game renderer.

gen.compose() bakes everything into one 480x270 picture (a style reference). The game needs the
pieces apart so the world can scroll. Stage 1 exports only: sky, track bed, platform, plain ground,
platform end and the stop mark. Parallax layers and landmarks get added here later.

Vertical layout matches gen.compose (base canvas y):
  0..177    sky (3 flat bands, dithered seams)
  178..213  track bed behind the train (train sprite top at y 170)
  196..269  near side: platform (top 196, tactile strip, front face, near rails) or plain ground
"""
import json, os
from PIL import Image, ImageDraw
import gen
from gen import C, W, OUT, hx, shade, mix

TILE = 48           # horizontal repeat of every ground tile
NEAR_Y = 196        # top of the near-side strip (platform top edge)
NEAR_H = 270 - NEAR_Y
BED_Y, BED_H = 178, 36
THEMES = ('day', 'rain', 'night')


def theme_col(theme):
    _, col = gen.scene(theme)
    return col


SKY_TOP = 240     # the sky texture starts this far above canvas y 0 (tall portrait views)
TOKENS = json.load(open(os.path.join(gen.ROOT, 'art', 'tokens.json')))


def token(name, theme):
    for t in TOKENS['color']['tokens']:
        if t['name'] == name:
            v = t['value']
            return hx(v[theme] if isinstance(v, dict) else v)
    raise KeyError(name)


def sky(theme):
    """Four flat bands with dithered seams, from canvas y -240 down to the horizon at y 178."""
    names = ['sky-400', 'sky-300', 'sky-200', 'sky-100']
    cols = [token(n, theme) for n in names]
    edges = [-SKY_TOP, -110, 50, 100, BED_Y]  # canvas y; the lower three match gen.compose
    im = Image.new('RGBA', (W, SKY_TOP + BED_Y), cols[-1]); d = ImageDraw.Draw(im)
    for i, c in enumerate(cols):
        y0, y1 = edges[i] + SKY_TOP, edges[i + 1] + SKY_TOP
        d.rectangle([0, y0, W, y1], fill=c)
        if i:
            for x in range(0, W, 2):
                d.point((x + (y0 % 2), y0), fill=cols[i - 1])
    if theme == 'night':
        import random
        rnd = random.Random(3)
        for _ in range(90):
            d.point((rnd.randrange(W), rnd.randrange(80 + SKY_TOP)), fill=C['paper-100'])
    return im


def track_bed(col):
    im = Image.new('RGBA', (TILE, BED_H), col('concrete-500')); d = ImageDraw.Draw(im)
    d.rectangle([0, 32, TILE, 33], fill=col('steel-500'))  # far rail (y 210 on the canvas)
    for x in range(0, TILE, 8):
        d.rectangle([x, 34, x + 4, 35], fill=shade(col('concrete-500'), .85))  # sleepers
    return im


def near_rails(d, col, y0):
    """Near track in front of the platform face (canvas y 241..269)."""
    d.rectangle([0, y0, TILE, y0 + 29], fill=col('concrete-500'))
    for x in range(0, TILE, 6):
        d.rectangle([x, y0 + 5, x + 3, y0 + 6], fill=col('steel-500'))
        d.rectangle([x, y0 + 17, x + 3, y0 + 18], fill=col('steel-500'))
    d.rectangle([0, y0 + 9, TILE, y0 + 10], fill=col('steel-300'))
    d.rectangle([0, y0 + 21, TILE, y0 + 22], fill=col('steel-300'))


FACE_H = 45        # platform top + face: canvas y 196..240; the near rails below are foreground


def platform(col, theme='day'):
    """Same drawing as gen.compose, cut to a 48 px repeat. Rain: wet glints; night: a lamp pool
    under each canopy lamp (lamps sit at x 24 of every 48 px canopy tile)."""
    im = Image.new('RGBA', (TILE, FACE_H)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, TILE, 9], fill=col('concrete-100'))
    d.rectangle([0, 1, TILE, 3], fill=col('tactile-400'))
    for x in range(0, TILE, 3):
        d.point((x, 2), fill=shade(col('tactile-400'), .85))
    d.rectangle([0, 10, TILE, 45], fill=col('concrete-300'))
    d.rectangle([0, 10, TILE, 12], fill=col('concrete-500'))
    for x in range(0, TILE, 24):
        d.rectangle([x, 13, x, 45], fill=col('concrete-500'))
    d.rectangle([6, 30, 36, 33], fill=shade(col('concrete-300'), .9))
    d.rectangle([0, 0, TILE, 0], fill=col('concrete-500'))
    if theme == 'night':
        pool = mix(col('concrete-100'), C['lamp-300'], .45)
        d.rectangle([12, 4, 36, 9], fill=pool)
        d.rectangle([16, 1, 32, 3], fill=mix(col('tactile-400'), C['lamp-300'], .5))
    if theme == 'rain':
        glint = mix(col('concrete-100'), C['paper-100'], .7)
        for x, y, w in ((3, 5, 3), (17, 7, 5), (30, 5, 2), (39, 8, 4)):
            d.rectangle([x, y, x + w, y], fill=glint)
        d.rectangle([8, 14, 20, 14], fill=shade(col('concrete-300'), .85))  # damp streak on the face
    return im


def ground(col):
    """Near side where there is no platform: ballast; the train's bogies show."""
    im = Image.new('RGBA', (TILE, FACE_H)); d = ImageDraw.Draw(im)
    base = mix(col('concrete-500'), col('concrete-300'), .3)
    d.rectangle([0, 18, TILE, 45], fill=base)
    for i, x in enumerate(range(1, TILE, 5)):  # gravel speckle, fixed pattern so the tile repeats
        d.point((x, 22 + (i * 7) % 20), fill=shade(base, .8))
        d.point(((x + 2) % TILE, 26 + (i * 11) % 16), fill=shade(base, 1.1))
    return im


DEEP_H = 200   # below the near rails: canvas y 270..470, for tall portrait views


def deep_ground(col):
    """Below the near track: a second track, ballast, a retaining wall, then plain ground. 48 px repeat."""
    im = Image.new('RGBA', (TILE, DEEP_H), col('concrete-500')); d = ImageDraw.Draw(im)
    base = mix(col('concrete-500'), col('concrete-300'), .3)
    d.rectangle([0, 4, TILE, 34], fill=base)
    for i, x in enumerate(range(1, TILE, 5)):
        d.point((x, 8 + (i * 7) % 24), fill=shade(base, .8))
        d.point(((x + 2) % TILE, 10 + (i * 11) % 20), fill=shade(base, 1.1))
    for x in range(0, TILE, 6):
        d.rectangle([x, 12, x + 3, 14], fill=col('steel-500'))
        d.rectangle([x, 26, x + 3, 28], fill=col('steel-500'))
    d.rectangle([0, 16, TILE, 17], fill=col('steel-300'))
    d.rectangle([0, 30, TILE, 31], fill=col('steel-300'))
    # retaining wall
    d.rectangle([0, 40, TILE, 70], fill=col('concrete-300'))
    d.rectangle([0, 40, TILE, 41], fill=shade(col('concrete-300'), 1.08))
    d.rectangle([0, 70, TILE, 72], fill=shade(col('concrete-500'), .85))
    for x in range(0, TILE, 24):
        d.rectangle([x, 42, x, 69], fill=col('concrete-500'))
    # ground below, sparse speckle
    for i, x in enumerate(range(3, TILE, 7)):
        d.point((x, 80 + (i * 13) % 110), fill=shade(col('concrete-500'), .85))
    return im


def platform_end(col):
    """8 px ramp that closes either end of the platform (draw flipped for the far end)."""
    w = 8; im = Image.new('RGBA', (w, FACE_H)); d = ImageDraw.Draw(im)
    for x in range(w):
        top = x  # sloped end, rises left to right
        d.rectangle([x, top, x, 45], fill=col('concrete-300'))
        d.point((x, top), fill=col('concrete-500'))
    d.rectangle([w - 1, 0, w - 1, 45], fill=col('concrete-500'))
    return im


def stop_mark(col):
    """Stop mark: a 13 x 11 orange plate with a paper rim and a down arrow, on a 2 px post.
    15 x 19 with the ink outline; the post foot (x 7) stands on the platform edge."""
    im = Image.new('RGBA', (15, 19)); d = ImageDraw.Draw(im)
    d.rectangle([1, 1, 13, 11], fill=C['paper-100'])
    d.rectangle([2, 2, 12, 10], fill=C['mark-500'])
    for i, (x0, x1) in enumerate(((4, 10), (5, 9), (6, 8), (7, 7))):  # down arrow
        d.line([x0, 4 + i, x1, 4 + i], fill=C['paper-100'])
    d.rectangle([6, 12, 8, 18], fill=C['ink-700'])
    return gen.outline(im)


def door_marker():
    """Small orange down-pointer floating over the judged door, 9 x 6 with outline."""
    im = Image.new('RGBA', (9, 6)); d = ImageDraw.Draw(im)
    for i, (x0, x1) in enumerate(((1, 7), (2, 6), (3, 5), (4, 4))):
        d.line([x0, 1 + i, x1, 1 + i], fill=C['mark-500'])
    return gen.outline(im)


def hint_arrow():
    """First-approach hint: a paper down-arrow (not orange: that colour is the mark's), 11 x 12."""
    im = Image.new('RGBA', (11, 12)); d = ImageDraw.Draw(im)
    d.rectangle([4, 1, 6, 5], fill=C['paper-100'])
    for i, (x0, x1) in enumerate(((1, 9), (2, 8), (3, 7), (4, 6), (5, 5))):
        d.line([x0, 6 + i, x1, 6 + i], fill=C['paper-100'])
    return gen.outline(im)


def attendant_stand():
    """Standing frame: the pointing sprite with the arm lowered (arm pixels removed, outline closed)."""
    rows, legend = gen.ATTENDANT
    rows = list(rows)
    for y in (8, 9, 10):
        r = list(rows[y])
        for x in range(9, len(r)):
            r[x] = '.'
        r[8] = 'o'
        rows[y] = ''.join(r)
    return gen.from_map(rows, legend)


def strap():
    """Hanging strap seen through a train window, 3 x 6: strap then a hand ring. Pivot at the top centre."""
    im = Image.new('RGBA', (3, 6)); d = ImageDraw.Draw(im)
    d.line([1, 0, 1, 2], fill=C['ink-700'])
    d.rectangle([0, 3, 2, 5], outline=C['paper-100'])
    return im


# ---------------- Stage 2: parallax layers, station structure, landmarks ----------------
import random, zlib
import landmarks

FAR_Y = 60      # far skyline strip: canvas y 60..177
MID_Y = 96      # mid city strip: canvas y 96..177
LM_Y = 0        # landmark images: canvas y 0..189
FG_Y = 241      # foreground strip: near rails, second track, wall + fence, canvas y 241..469
LIT = {'day': .08, 'rain': .25, 'night': .7}


def haze_to(theme):
    sky = token('sky-100', theme)
    return lambda c, t: mix(c, sky, t)


def far_skyline(theme):
    """Layer 1: hazed tower silhouettes in the far blues. Tileable 480 px."""
    col = theme_col(theme); haze = haze_to(theme); rnd = random.Random(11)
    im = Image.new('RGBA', (W, BED_Y - FAR_Y)); d = ImageDraw.Draw(im)
    x = 0
    while x < W:
        bw = min(rnd.randint(14, 34), W - x); bh = rnd.randint(30, 96)
        top = BED_Y - 18 - bh - FAR_Y
        d.rectangle([x, top, x + bw - 1, im.size[1]], fill=haze(col('far-200' if rnd.random() < .5 else 'far-100'), .3))
        if theme == 'night':
            for _ in range(bw * bh // 60):
                d.point((x + rnd.randint(1, max(1, bw - 2)), top + rnd.randint(3, bh)), fill=C['lamp-300'])
        x += bw + rnd.randint(0, 3)
    return im


def mid_city(theme):
    """Layer 2: apartment blocks with balconies, blank billboards, trees. Tileable 480 px."""
    col = theme_col(theme); haze = haze_to(theme); rnd = random.Random(5)
    h = BED_Y - MID_Y; im = Image.new('RGBA', (W, h)); d = ImageDraw.Draw(im)
    x = 2
    while x < W - 30:
        bw = min(rnd.randint(36, 64), W - 8 - x); bh = rnd.randint(36, 66); top = h - bh
        base = rnd.choice(['mid-100', 'mid-200', 'mid-300', 'mid-400'])
        bc = haze(col(base), .28)
        d.rectangle([x, top, x + bw, h], fill=bc)
        d.rectangle([x, top, x + bw, top + 1], fill=shade(bc, .85))
        for fy in range(top + 6, h - 2, 8):
            d.rectangle([x + 2, fy + 4, x + bw - 2, fy + 4], fill=shade(bc, .8))
            for wx in range(x + 4, x + bw - 6, 9):
                lit = rnd.random() < LIT[theme]
                d.rectangle([wx, fy, wx + 4, fy + 3], fill=C['lamp-300'] if lit else haze(col('glass-500'), .35))
        roof = rnd.random()
        if roof < .3 and top > 10:  # water tank on legs
            tx = x + rnd.randint(4, max(5, bw - 14))
            d.rectangle([tx, top - 8, tx + 8, top - 4], fill=col('steel-300'))
            d.rectangle([tx + 7, top - 8, tx + 8, top - 4], fill=shade(col('steel-300'), .8))
            d.line([tx + 1, top - 3, tx + 1, top - 1], fill=col('ink-700')); d.line([tx + 7, top - 3, tx + 7, top - 1], fill=col('ink-700'))
        elif roof < .65 and top > 4:  # AC units
            for k in range(rnd.randint(2, 4)):
                ax = x + 3 + k * 6
                if ax + 4 < x + bw:
                    d.rectangle([ax, top - 3, ax + 4, top - 1], fill=col('steel-300'))
                    d.point((ax + 2, top - 2), fill=col('ink-500'))
        if rnd.random() < .45:  # a small blank sign on the facade
            sc = col(rnd.choice(['cap-500', 'glass-500', 'tactile-400', 'yamanote-300', 'paper-100']))
            if rnd.random() < .5:
                vx = x + bw - 5
                d.rectangle([vx, top + 4, vx + 3, min(h - 6, top + 22)], fill=sc)
            else:
                d.rectangle([x + 4, h - 10, x + min(bw - 4, 22), h - 7], fill=sc)
        if rnd.random() < .3 and bw >= 44 and top > 14:  # blank rooftop billboard, no text or brands
            d.rectangle([x + 6, top - 12, x + bw - 6, top - 3], fill=col('paper-100'))
            d.rectangle([x + 9, top - 10, x + 20, top - 5], fill=col('cap-500'))
            d.rectangle([x + 23, top - 9, x + bw - 9, top - 8], fill=col('ink-500'))
            d.rectangle([x + 23, top - 6, x + bw - 14, top - 6], fill=col('ink-500'))
            d.line([x + 10, top - 3, x + 10, top], fill=col('ink-700')); d.line([x + bw - 10, top - 3, x + bw - 10, top], fill=col('ink-700'))
        x += bw + rnd.randint(2, 10)
        if rnd.random() < .4 and x < W - 16:
            d.ellipse([x - 2, h - 18, x + 12, h], fill=col('leaf-300')); d.ellipse([x + 1, h - 12, x + 13, h], fill=col('leaf-500'))
    return im


def landmark(station, theme):
    """Station landmark on a transparent 480 x 190 image (canvas y 0..189), from landmarks.py,
    lightly hazed toward the sky so the train stays the hero."""
    col = theme_col(theme)
    im, hero = landmarks.draw(station, theme, col)
    sky = token('sky-100', theme)
    px = im.load()
    for y in range(im.size[1]):
        for x in range(im.size[0]):
            p = px[x, y]
            if p[3]:
                px[x, y] = mix(p, sky, .12)
    return im, hero


# Hand-drawn eki stamp motifs (gen.py / stations.py); every other station's motif is cut from
# its landmark silhouette.
HAND_STAMPS = {
    'tokyo': 'tokyo-station', 'akihabara': 'akihabara-joystick', 'ueno': 'ueno-panda',
    'shibuya': 'shibuya-dog', 'harajuku': 'harajuku-torii', 'shinjuku': 'shinjuku-towers',
    'hamamatsucho': 'hamamatsucho-tower', 'yoyogi': 'yoyogi-ginkgo',
}


def motif_from(im, hero):
    """A 20 x 20 one-ink motif: the landmark's hero box, scaled to fit, thresholded."""
    a = im.crop(hero).split()[3]
    w, h = a.size; k = 20 / max(w, h)
    tw, th = max(1, round(w * k)), max(1, round(h * k))
    small = a.resize((tw, th), Image.BOX)
    rows = []
    ox, oy = (20 - tw) // 2, 20 - th - (20 - th) // 2
    for y in range(20):
        r = ''
        for x in range(20):
            sx, sy = x - ox, y - oy
            r += 'X' if 0 <= sx < tw and 0 <= sy < th and small.getpixel((sx, sy)) > 100 else '.'
        rows.append(r)
    return rows


CANOPY_H = 15   # canvas y 111..125: roof, fascia, lamp


def canopy(theme):
    """Station canopy roof with one lamp, 48 px repeat (lamp centre x 24)."""
    col = theme_col(theme)
    im = Image.new('RGBA', (TILE, CANOPY_H)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, TILE, 0], fill=col('ink-700'))
    d.rectangle([0, 1, TILE, 10], fill=col('roof-300'))
    for x in range(0, TILE, 8):
        d.line([x, 2, x, 9], fill=shade(col('roof-300'), .9))
    d.rectangle([0, 10, TILE, 12], fill=col('roof-500'))
    lamp = C['lamp-300'] if theme != 'day' else col('paper-100')
    d.rectangle([19, 13, 29, 14], fill=lamp)
    return im


def pillar(theme):
    """Canopy pillar, 5 x 72 (canvas y 125..196), stands on the platform in front of the train."""
    col = theme_col(theme)
    im = Image.new('RGBA', (5, 196 - 125)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 4, im.size[1]], fill=col('roof-500'))
    d.rectangle([0, 0, 0, im.size[1]], fill=col('ink-700'))
    d.rectangle([1, 0, 3, 1], fill=col('roof-300'))
    return im


BOARD_W, BOARD_H = 84, 38


def station_board():
    """Hanging station name board, blank: the name is drawn in DotGothic16 at runtime.
    84 x 42: two hangers (4 px) then the panel with a line-colour band along the bottom."""
    im = Image.new('RGBA', (BOARD_W, BOARD_H + 4)); d = ImageDraw.Draw(im)
    d.line([8, 0, 8, 3], fill=C['ink-700']); d.line([BOARD_W - 9, 0, BOARD_W - 9, 3], fill=C['ink-700'])
    d.rectangle([0, 4, BOARD_W - 1, BOARD_H + 3], fill=C['ink-700'])
    d.rectangle([1, 5, BOARD_W - 2, BOARD_H + 2], fill=C['paper-100'])
    d.rectangle([1, BOARD_H - 1, BOARD_W - 2, BOARD_H + 1], fill=C['yamanote-500'])
    return im


def foreground(theme):
    """Layer 5 (scroll 1.6): near rails, a second track, the retaining wall with a fence, ground.
    48 px repeat, canvas y 241..469."""
    col = theme_col(theme)
    im = Image.new('RGBA', (TILE, 29 + DEEP_H)); d = ImageDraw.Draw(im)
    near_rails(d, col, 0)
    deep = deep_ground(col)
    im.paste(deep, (0, 29))
    # fence on the retaining wall (wall top at deep y 40)
    fy = 29 + 40
    for x in range(0, TILE, 12):
        d.rectangle([x, fy - 12, x + 1, fy - 1], fill=col('ink-700'))
    d.rectangle([0, fy - 11, TILE, fy - 11], fill=col('steel-500'))
    d.rectangle([0, fy - 6, TILE, fy - 6], fill=col('steel-500'))
    return im


def catenary_pole(theme):
    """Layer 5: a catenary pole with its arm, 30 x 190 (canvas y 60..249). Whips past at speed."""
    col = theme_col(theme)
    im = Image.new('RGBA', (30, 190)); d = ImageDraw.Draw(im)
    d.rectangle([11, 0, 18, 189], fill=col('ink-700'))
    d.rectangle([12, 0, 13, 189], fill=col('ink-500'))
    d.rectangle([0, 14, 29, 16], fill=col('ink-700'))
    d.line([2, 17, 2, 22], fill=col('ink-500')); d.line([27, 17, 27, 22], fill=col('ink-500'))
    return im


def cheer(name):
    """Cheer frame: both arms up (skin hands above the shoulders), 11 px wide like the lean frame."""
    rows, legend = gen.PEOPLE[name]
    base = gen.from_map(rows, legend)
    w, h = base.size
    im = Image.new('RGBA', (w + 2, h)); im.paste(base, (1, 0), base)
    d = ImageDraw.Draw(im)
    top = 1 if name != 'grandma' else 2
    for x in (0, w + 1):
        d.rectangle([x, top + 2, x, 9], fill=C['ink-900'])
        d.point((x, top + 1), fill=C['skin-300'])
        d.point((x, top), fill=C['ink-900'])
    return im


EXTRA_MOTIFS = {
 # Yoyogi: a ginkgo leaf (generic, no logo)
 'yoyogi-ginkgo': [
  "....................", "....................", "..XXXXXXXXXXXXXXXX..", ".XXXXXXXX.XXXXXXXXX.",
  ".XXXXXXXX.XXXXXXXXX.", "..XXXXXXX.XXXXXXXX..", "..XXXXXXX.XXXXXXXX..", "...XXXXXX.XXXXXXX...",
  "...XXXXXXXXXXXXXX...", "....XXXXXXXXXXXX....", ".....XXXXXXXXXX.....", "......XXXXXXXX......",
  ".......XXXXXX.......", "........XXXX........", ".........XX.........", ".........XX.........",
  ".........XX.........", ".........XX.........", "....................", "...................."],
}


if __name__ == '__main__':
    for t in THEMES:
        far_skyline(t).save(f'{OUT}/far-{t}.png')
        mid_city(t).save(f'{OUT}/mid-{t}.png')
        canopy(t).save(f'{OUT}/canopy-{t}.png')
        pillar(t).save(f'{OUT}/pillar-{t}.png')
        foreground(t).save(f'{OUT}/fg-{t}.png')
        catenary_pole(t).save(f'{OUT}/pole-{t}.png')
    heroes = {}
    for st in landmarks.LANDMARKS:
        for t in THEMES:
            im, hero = landmark(st, t)
            im.save(f'{OUT}/landmark-{st}-{t}.png')
            if t == 'day':
                heroes[st] = (im, hero)
    for i, st in enumerate(landmarks.LANDMARKS):
        if st in HAND_STAMPS:
            continue
        im, hero = heroes[st]
        gen.MOTIFS[st] = motif_from(im, hero)
        gen.stamp(st, 'stamp-red' if i % 2 == 0 else 'stamp-indigo', seed=40 + i).save(f'{OUT}/stamp-{st}.png')
    station_board().save(f'{OUT}/station-board.png')
    for name in gen.PEOPLE:
        cheer(name).save(f'{OUT}/passenger-{name}-cheer.png')
    gen.MOTIFS.update(EXTRA_MOTIFS)
    for m in EXTRA_MOTIFS:
        gen.stamp(m, 'stamp-red', seed=31).save(f'{OUT}/stamp-{m}.png')


if __name__ == '__main__':
    for t in THEMES:
        col = theme_col(t)
        sky(t).save(f'{OUT}/sky-{t}.png')
        track_bed(col).save(f'{OUT}/trackbed-{t}.png')
        platform(col, t).save(f'{OUT}/platform-{t}.png')
        ground(col).save(f'{OUT}/ground-{t}.png')
        platform_end(col).save(f'{OUT}/platform-end-{t}.png')
    stop_mark(theme_col('day')).save(f'{OUT}/stop-mark.png')
    door_marker().save(f'{OUT}/door-marker.png')
    hint_arrow().save(f'{OUT}/hint-arrow.png')
    attendant_stand().save(f'{OUT}/attendant-stand.png')
    strap().save(f'{OUT}/strap.png')
    print('ok')
