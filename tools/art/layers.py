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
    d.rectangle([0, y0, TILE, NEAR_H], fill=col('concrete-500'))
    for x in range(0, TILE, 6):
        d.rectangle([x, y0 + 5, x + 3, y0 + 6], fill=col('steel-500'))
        d.rectangle([x, y0 + 17, x + 3, y0 + 18], fill=col('steel-500'))
    d.rectangle([0, y0 + 9, TILE, y0 + 10], fill=col('steel-300'))
    d.rectangle([0, y0 + 21, TILE, y0 + 22], fill=col('steel-300'))


def platform(col):
    """Same drawing as gen.compose, cut to a 48 px repeat."""
    im = Image.new('RGBA', (TILE, NEAR_H)); d = ImageDraw.Draw(im)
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
    near_rails(d, col, 45)
    return im


def ground(col):
    """Near side where there is no platform: ballast and the near rails, the train's bogies show."""
    im = Image.new('RGBA', (TILE, NEAR_H)); d = ImageDraw.Draw(im)
    base = mix(col('concrete-500'), col('concrete-300'), .3)
    d.rectangle([0, 18, TILE, 45], fill=base)
    for i, x in enumerate(range(1, TILE, 5)):  # gravel speckle, fixed pattern so the tile repeats
        d.point((x, 22 + (i * 7) % 20), fill=shade(base, .8))
        d.point(((x + 2) % TILE, 26 + (i * 11) % 16), fill=shade(base, 1.1))
    near_rails(d, col, 45)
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
    w = 8; im = Image.new('RGBA', (w, NEAR_H)); d = ImageDraw.Draw(im)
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


if __name__ == '__main__':
    for t in THEMES:
        col = theme_col(t)
        sky(t).save(f'{OUT}/sky-{t}.png')
        track_bed(col).save(f'{OUT}/trackbed-{t}.png')
        platform(col).save(f'{OUT}/platform-{t}.png')
        ground(col).save(f'{OUT}/ground-{t}.png')
        deep_ground(col).save(f'{OUT}/deep-{t}.png')
        platform_end(col).save(f'{OUT}/platform-end-{t}.png')
    stop_mark(theme_col('day')).save(f'{OUT}/stop-mark.png')
    door_marker().save(f'{OUT}/door-marker.png')
    hint_arrow().save(f'{OUT}/hint-arrow.png')
    attendant_stand().save(f'{OUT}/attendant-stand.png')
    strap().save(f'{OUT}/strap.png')
    print('ok')
