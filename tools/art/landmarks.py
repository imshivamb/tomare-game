"""One real landmark per Yamanote station, drawn as game-palette silhouettes for the mid layer.

Rules (ART.md + playtest notes):
- Silhouettes of real places near each station, no logos, no real text on signs or screens.
- Each landmark is centred on x 240 of a 480 x 190 transparent image (canvas y 0..189), standing
  on the ground line y 178. That x sits over the stop mark when the train has stopped.
- No landmark taller than about 60% of the sky: tops at y >= 72. Shinjuku's towers are the exception.
- Solid, not flat: rectangles get a darker shade side (right) and a highlight edge (left); a final
  pass shades the right edge of every silhouette.
- Night: windows lit with lamp-300, plus each station's own lights (draw_lights: neon, screens,
  lanterns, beacons, headlights) with glows. Rain: the day shapes in the rain palette.

Each draw function returns the hero box (x0, y0, x1, y1) used to cut the stamp motif.
"""
import math, random, zlib
from PIL import Image, ImageDraw
from gen import C, mix, shade

W, IH = 480, 190
G = 178          # ground line
TOP = 72         # height cap (60% of the 178 px sky)
CX = 240         # the focus x, over the stop mark


def R(d, x0, y0, x1, y1, c):
    d.rectangle([x0, y0, x1, y1], fill=c)


def block(d, x0, y0, x1, y1, c, side=2):
    """A solid block: base colour, a 1-2 px shade side on the right, a highlight edge on the left."""
    R(d, x0, y0, x1, y1, c)
    R(d, x1 - side + 1, y0, x1, y1, shade(c, .8))
    R(d, x0, y0, x0, y1, mix(c, C['paper-100'], .3))


def windows(d, x0, y0, x1, y1, c, night, rnd, sx=4, sy=5, p=.45, w=2, h=2):
    for y in range(y0, y1 - h + 1, sy):
        for x in range(x0, x1 - w + 1, sx):
            lit = night and rnd.random() < p
            R(d, x, y, x + w - 1, y + h - 1, C['lamp-300'] if lit else shade(c, .8))


def crown(d, x, y, r, c, hi):
    """Tree crown: a blob with a lighter top-left lobe."""
    d.ellipse([x - r, y - r, x + r, y + r], fill=c)
    d.ellipse([x - r + 2, y - r + 1, x + r // 3, y], fill=hi)


def lantern(d, x, y, c, night):
    R(d, x, y, x + 3, y + 5, C['lamp-300'] if night else c)
    R(d, x, y + 2, x + 3, y + 2, shade(c, .7))


def gable_roof(d, x0, x1, y, h, c):
    """Temple roof: a wide sweep with lifted eaves."""
    d.polygon([(x0 - 6, y + h), (x0 + 6, y), (x1 - 6, y), (x1 + 6, y + h)], fill=c)
    R(d, x0 - 8, y + h - 2, x0 - 5, y + h, c)
    R(d, x1 + 5, y + h - 2, x1 + 8, y + h, c)
    R(d, x0 + 6, y, x1 - 6, y, mix(c, C['paper-100'], .25))


# ---------------------------------------------------------------- the 30 stations

def tokyo(d, col, n, rnd):
    # Marunouchi red-brick station hall with two domes, glass towers behind
    for x, top, w in ((150, 84, 34), (300, 78, 40)):
        block(d, x, top, x + w, G, col('glass-500'))
        windows(d, x + 3, top + 3, x + w - 3, G, col('glass-500'), n, rnd, sx=3, sy=3, w=1, h=1)
    brick = col('brick-500')
    block(d, 120, 138, 360, G, brick, side=3)
    R(d, 120, 136, 360, 137, col('paper-100'))
    for y in range(142, 174, 9):
        for x in range(126, 354, 8):
            R(d, x, y, x + 3, y + 4, C['lamp-300'] if n else col('paper-100'))
    for cx in (140, 340):
        block(d, cx - 18, 118, cx + 18, 138, brick)            # the octagonal drum
        R(d, cx - 18, 118, cx + 18, 119, col('paper-100'))
        d.pieslice([cx - 18, 100, cx + 18, 136], 180, 360, fill=col('ink-500'))  # the dome
        d.pieslice([cx - 14, 104, cx - 2, 128], 200, 270, fill=mix(col('ink-500'), C['paper-100'], .2))
        R(d, cx - 1, 94, cx + 1, 101, col('steel-500'))
    d.polygon([(220, 136), (240, 124), (260, 136)], fill=brick)
    return (120, 94, 360, G)


def kanda(d, col, n, rnd):
    # izakaya tucked into the brick viaduct arches: arched doorways, noren, red lanterns on the
    # piers; Kanda Myojin's vermilion gate roof behind
    for x, top, w in ((140, 104, 40), (300, 110, 46)):
        block(d, x, top, x + w, G, col('mid-300'))
        windows(d, x + 3, top + 4, x + w - 3, G - 30, col('mid-300'), n, rnd)
    v = col('vermilion-500')
    R(d, 214, 128, 266, 146, v)
    R(d, 222, 132, 230, 146, shade(v, .75)); R(d, 250, 132, 258, 146, shade(v, .75))
    gable_roof(d, 206, 274, 116, 12, col('ink-700'))
    gable_roof(d, 214, 266, 106, 10, col('ink-700'))
    brick = col('brick-500')
    block(d, 110, 146, 370, G, brick, side=3)
    R(d, 110, 146, 370, 148, shade(brick, .8))                 # deck lip
    for y in range(152, G, 6):                                  # brick courses
        R(d, 110, y, 370, y, shade(brick, .88))
    inside = C['lamp-300'] if n else col('wood-700')
    for ax in range(118, 356, 34):
        # an arched doorway: a rectangle with a round top
        d.pieslice([ax, 154, ax + 22, 176], 180, 360, fill=shade(brick, .5))
        R(d, ax, 165, ax + 22, G, shade(brick, .5))
        d.pieslice([ax + 2, 156, ax + 20, 174], 180, 360, fill=inside)
        R(d, ax + 2, 165, ax + 20, G, inside)
        R(d, ax + 2, 163, ax + 20, 167, col('stamp-indigo'))    # noren curtain
        for k in range(ax + 7, ax + 20, 5):
            R(d, k, 164, k, 167, shade(col('stamp-indigo'), .6))
        R(d, ax + 4, 172, ax + 18, 173, col('wood-500'))        # counter
        # a red lantern hanging on the pier between doorways
        lx = ax + 26
        if lx < 362:
            R(d, lx + 1, 152, lx + 1, 154, col('ink-700'))
            d.ellipse([lx - 2, 154, lx + 4, 163], fill=C['lamp-300'] if n else col('cap-500'))
            R(d, lx - 1, 154, lx + 3, 154, col('ink-900')); R(d, lx - 1, 163, lx + 3, 163, col('ink-900'))
    return (206, 106, 274, G)


def akihabara(d, col, n, rnd):
    # a wall of buildings covered in blank colourful sign panels
    signs = ['cap-500', 'glass-500', 'tactile-400', 'yamanote-300', 'pink-300', 'stamp-indigo', 'paper-100']
    x = 150
    for bw, top in ((34, 96), (40, 84), (46, 76), (36, 90), (30, 104)):
        block(d, x, top, x + bw, G, col('mid-300'))
        for y in range(top + 4, G - 8, 12):
            c = col(rnd.choice(signs))
            R(d, x + 3, y, x + bw - 4, y + 8, C['lamp-300'] if n and rnd.random() < .3 else c)
            for k in range(3):
                gx = x + 6 + k * (bw - 12) // 3
                R(d, gx, y + 3, gx + 3, y + 5, C['ink-900'] if not n else C['paper-100'])
        vx = x + bw - 8
        R(d, vx, max(TOP, top - 10), vx + 5, top + 36, col(rnd.choice(signs)))
        x += bw + 2
    return (150, 76, x, G)


def okachimachi(d, col, n, rnd):
    # Ameyoko market: stalls with striped awnings and produce under the elevated tracks
    block(d, 120, 118, 360, 128, col('concrete-300'), side=3)  # viaduct deck
    for px in range(130, 360, 46):
        R(d, px, 128, px + 6, G, col('concrete-500'))
    for i, sx in enumerate(range(124, 356, 29)):
        aw = col('cap-500' if i % 2 else 'yamanote-500')
        for k in range(0, 26, 4):
            R(d, sx + k, 140, sx + k + 1, 146, aw)
            R(d, sx + k + 2, 140, sx + k + 3, 146, col('paper-100'))
        R(d, sx, 146, sx + 26, G, shade(col('mid-200'), .6))
        R(d, sx + 2, 150, sx + 24, 156, C['lamp-300'] if n else col('paper-200'))  # blank banner
        for k in range(8):
            c = col(rnd.choice(['tactile-400', 'cap-500', 'yamanote-300', 'bag-500']))
            R(d, sx + 2 + k * 3, 166, sx + 3 + k * 3, 168, c)
        R(d, sx + 1, 169, sx + 25, G, col('wood-500'))
    return (120, 118, 360, G)


def ueno(d, col, n, rnd):
    # five-storey pagoda among cherry trees, paper lanterns strung in front
    sak = col('sakura-200') if not n else shade(C['sakura-200'], .6)
    for i in range(14):
        x = rnd.randint(110, 370)
        if abs(x - 240) < 26:
            continue
        crown(d, x, rnd.randint(146, 160), rnd.randint(10, 16), sak, mix(sak, C['paper-100'], .4))
    red = col('vermilion-500')
    for i in range(5):
        y = G - 18 - i * 18; w = 44 - i * 5
        block(d, 240 - w // 2 + 7, y, 240 + w // 2 - 7, y + 12, red)
        d.polygon([(240 - w // 2 - 4, y + 2), (240, y - 6), (240 + w // 2 + 4, y + 2)], fill=col('ink-700'))
    R(d, 239, TOP + 2, 241, G - 102, col('gold-400'))
    for lx in range(120, 360, 16):
        d.line([lx, 150, lx + 16, 152], fill=col('ink-700'))
        lantern(d, lx + 6, 152, col('paper-100'), n)
    return (210, TOP, 270, G)


def uguisudani(d, col, n, rnd):
    # Kan'ei-ji temple hall with a deep curved roof; a bush warbler on a plum branch
    wood = col('wood-500')
    block(d, 186, 140, 294, G, wood, side=3)
    for x in range(192, 290, 12):
        R(d, x, 146, x + 1, G, col('wood-700'))
    R(d, 214, 150, 266, G, shade(wood, .6))
    if n:
        R(d, 222, 156, 258, 170, C['lamp-300'])
    gable_roof(d, 176, 304, 112, 28, col('ink-700'))
    gable_roof(d, 212, 268, 100, 12, col('ink-700'))
    for cx in (150, 330):
        crown(d, cx, 144, 18, col('leaf-500'), col('leaf-300'))
    d.line([330, 128, 368, 116], fill=col('wood-700'), width=2)
    for bx, by in ((344, 121), (356, 117)):
        d.ellipse([bx, by - 3, bx + 3, by], fill=col('sakura-200'))
    R(d, 349, 115, 353, 118, col('yamanote-300'))  # the warbler (uguisu): a small green bird
    R(d, 353, 115, 354, 116, col('tactile-400'))
    return (176, 100, 304, G)


def nippori(d, col, n, rnd):
    # Yanaka: old two-storey shophouses, a temple roof, a cat on the cemetery wall
    for i, x in enumerate(range(130, 226, 32)):
        block(d, x, 140, x + 28, G, col('wood-500' if i % 2 else 'mid-200'))
        d.polygon([(x - 3, 142), (x + 14, 132), (x + 31, 142)], fill=col('ink-700'))
        R(d, x + 4, 148, x + 24, 154, C['lamp-300'] if n else col('paper-200'))
        R(d, x + 4, 162, x + 24, G, shade(col('wood-500'), .7))
    block(d, 250, 136, 330, G, col('wood-500'), side=3)
    gable_roof(d, 244, 336, 114, 22, col('ink-700'))
    R(d, 230, 166, 380, G, col('concrete-300'))
    for x in range(340, 380, 8):
        R(d, x, 156, x + 4, 166, col('steel-500'))  # cemetery stones
    c = col('ink-900')
    R(d, 300, 161, 306, 165, c); R(d, 305, 158, 308, 161, c); R(d, 305, 157, 305, 157, c); R(d, 308, 157, 308, 157, c)
    R(d, 299, 160, 299, 163, c)
    return (244, 114, 336, G)


def nishinippori(d, col, n, rnd):
    # Dokanyama hill: Suwa shrine's small torii and trees on the slope, a school clock building
    d.ellipse([110, 140, 330, 230], fill=col('leaf-500'))
    for x, y, r in ((140, 140, 16), (170, 128, 18), (300, 132, 16), (320, 146, 14)):
        crown(d, x, y, r, col('leaf-500'), col('leaf-300'))
    v = col('vermilion-500')
    R(d, 214, 120, 266, 124, v); R(d, 210, 118, 270, 120, v)
    R(d, 218, 130, 262, 132, v)
    R(d, 222, 124, 226, 152, v); R(d, 254, 124, 258, 152, v)
    block(d, 330, 120, 380, G, col('mid-100'))
    windows(d, 334, 132, 376, G - 4, col('mid-100'), n, rnd, sx=6, sy=8, w=3, h=4)
    block(d, 348, 100, 362, 120, col('mid-100'))
    d.ellipse([350, 104, 360, 114], fill=C['lamp-300'] if n else col('paper-100'))
    R(d, 355, 106, 355, 109, C['ink-900'])
    return (206, 112, 274, 160)


def tabata(d, col, n, rnd):
    # the rail yard: gantries over the tracks and a bullet train resting in the depot
    for gx in (140, 230, 320):
        R(d, gx, 110, gx + 3, G, col('steel-500'))
        R(d, gx + 50, 110, gx + 53, G, col('steel-500'))
        R(d, gx, 110, gx + 53, 113, col('steel-500'))
        for k in range(gx + 4, gx + 50, 6):
            d.line([k, 113, k + 3, 110], fill=col('steel-300'))
    # a green-and-white northern bullet train (long nose, pink waist stripe), unlike Shinagawa's
    # white-and-blue one; a second set waits on the next road behind it
    R(d, 150, 138, 300, 148, col('steel-300'))
    d.polygon([(300, 138), (330, 146), (330, 148), (300, 148)], fill=col('steel-300'))
    for x in range(156, 296, 8):
        R(d, x, 140, x + 3, 142, C['lamp-300'] if n else col('glass-500'))
    green, white = col('leaf-500'), col('paper-100')
    R(d, 120, 150, 320, 170, white)
    R(d, 120, 150, 320, 158, green)
    d.polygon([(320, 150), (376, 168), (376, 170), (320, 170)], fill=white)
    d.polygon([(320, 150), (360, 162), (320, 158)], fill=green)
    R(d, 120, 161, 376, 162, col('pink-300'))
    for x in range(126, 316, 8):
        R(d, x, 153, x + 4, 156, C['lamp-300'] if n else col('glass-500'))
    R(d, 330, 154, 342, 157, col('ink-700'))
    R(d, 120, 170, 376, 172, col('ink-700'))
    return (230, 110, 376, 172)


def komagome(d, col, n, rnd):
    # Rikugien garden: a great weeping cherry, a pond, a stone lantern, clipped azaleas
    sak = col('sakura-200') if not n else shade(C['sakura-200'], .6)
    R(d, 236, 120, 244, G, col('wood-700'))
    d.ellipse([186, 86, 294, 140], fill=sak)
    for x in range(190, 292, 5):  # the weeping curtain of blossom
        R(d, x, 120, x + 2, 130 + (x * 7) % 34, sak)
    d.ellipse([196, 90, 236, 112], fill=mix(sak, C['paper-100'], .4))
    d.ellipse([120, 168, 220, 186], fill=col('glass-500'))
    for x, r in ((300, 9), (322, 7), (340, 9), (150, 7)):
        d.ellipse([x - r, G - r, x + r, G + r], fill=col('leaf-500'))
        d.ellipse([x - r + 2, G - r + 1, x, G - 2], fill=col('cap-500'))
    s = col('steel-300')
    R(d, 356, 160, 364, 162, s); R(d, 358, 162, 362, 170, s); R(d, 354, 154, 366, 158, s)
    R(d, 357, 158, 363, 160, C['lamp-300'] if n else s); R(d, 356, 170, 364, G, s)
    return (186, 86, 294, G)


def sugamo(d, col, n, rnd):
    # "Grandma's Harajuku": Koganji temple roof behind the Jizo-dori arch with red banners
    block(d, 200, 128, 280, G, col('wood-500'), side=3)
    gable_roof(d, 192, 288, 102, 26, col('ink-700'))
    R(d, 224, 140, 256, G, shade(col('wood-500'), .6))
    if n:
        R(d, 230, 146, 250, 160, C['lamp-300'])
    arch = col('tactile-400')
    R(d, 120, 132, 360, 136, arch)
    R(d, 120, 136, 124, G, col('steel-500')); R(d, 356, 136, 360, G, col('steel-500'))
    for x in range(140, 356, 20):
        R(d, x, 142, x + 5, 160, col('vermilion-500'))  # banners
    s = col('steel-300')
    d.ellipse([300, 150, 312, 160], fill=s); R(d, 300, 158, 312, G, s)  # stone jizo
    R(d, 299, 160, 313, 164, col('cap-500'))  # its red bib
    return (192, 102, 288, G)


def otsuka(d, col, n, rnd):
    # the Toden Arakawa streetcar crossing past rose bushes
    for x in range(110, 380, 12):
        d.ellipse([x, 158, x + 14, G + 4], fill=col('leaf-500'))
        R(d, x + 4, 162, x + 6, 164, col('cap-500')); R(d, x + 9, 167, x + 11, 169, col('pink-300'))
    body = col('paper-100')
    block(d, 190, 128, 290, 168, body, side=3)
    R(d, 190, 152, 290, 156, col('vermilion-500'))
    for x in range(196, 286, 12):
        R(d, x, 134, x + 8, 146, C['lamp-300'] if n else col('glass-500'))
    R(d, 196, 124, 284, 128, col('steel-300'))
    d.line([240, 124, 252, 104], fill=col('ink-700')); d.line([252, 104, 264, 104], fill=col('ink-700'))
    R(d, 196, 168, 210, 172, col('ink-700')); R(d, 270, 168, 284, 172, col('ink-700'))
    R(d, 100, 104, 380, 104, col('ink-700'))
    return (190, 104, 290, 172)


def ikebukuro(d, col, n, rnd):
    # Sunshine 60 over Sunshine City; the Ikefukuro owl statue on its plinth by the station
    for x, top, w in ((140, 128, 40), (290, 124, 34)):
        block(d, x, top, x + w, G, col('mid-300'))
        windows(d, x + 3, top + 4, x + w - 3, G, col('mid-300'), n, rnd)
    block(d, 214, TOP, 266, G, col('steel-300'), side=3)
    for y in range(TOP + 4, G, 4):
        R(d, 218, y, 262, y, C['lamp-300'] if n and rnd.random() < .5 else shade(col('steel-300'), .85))
    R(d, 214, TOP, 266, TOP + 2, col('steel-500'))
    block(d, 176, 140, 212, G, col('mid-100'))                  # Sunshine City at its foot
    windows(d, 180, 146, 208, G, col('mid-100'), n, rnd, sx=6, sy=6, w=3, h=2)
    # the owl: 20 x 28 on a stone plinth, big round eyes, ear tufts, folded wings
    ox, oy = 336, 140
    stone, dark = col('steel-500'), shade(col('steel-500'), .7)
    R(d, ox - 4, 166, ox + 24, G, col('concrete-300'))          # plinth
    R(d, ox - 4, 166, ox + 24, 167, mix(col('concrete-300'), C['paper-100'], .3))
    d.ellipse([ox, oy + 4, ox + 20, oy + 28], fill=stone)        # body
    d.ellipse([ox + 1, oy, ox + 19, oy + 16], fill=stone)        # head
    R(d, ox + 1, oy - 3, ox + 3, oy + 2, stone); R(d, ox + 17, oy - 3, ox + 19, oy + 2, stone)  # ear tufts
    for ex in (ox + 3, ox + 11):                                  # eyes: pale discs, dark pupils
        d.ellipse([ex, oy + 4, ex + 6, oy + 10], fill=C['lamp-300'] if n else col('paper-200'))
        R(d, ex + 2, oy + 6, ex + 4, oy + 8, C['ink-900'])
    R(d, ox + 9, oy + 10, ox + 11, oy + 12, col('tactile-400'))  # beak
    d.arc([ox + 1, oy + 12, ox + 11, oy + 28], 90, 250, fill=dark)  # wing lines
    d.arc([ox + 9, oy + 12, ox + 19, oy + 28], 290, 90, fill=dark)
    for k in range(4):                                            # breast feathers
        R(d, ox + 7 + (k % 2) * 3, oy + 16 + k * 2, ox + 8 + (k % 2) * 3, oy + 16 + k * 2, dark)
    R(d, ox + 5, oy + 27, ox + 7, oy + 28, col('ink-700')); R(d, ox + 13, oy + 27, ox + 15, oy + 28, col('ink-700'))
    return (214, TOP, 266, G)


def mejiro(d, col, n, rnd):
    # the Gakushuin woods and an old western-style school hall with a gabled roof
    for x, y, r in ((130, 130, 22), (165, 116, 24), (320, 118, 24), (352, 132, 20)):
        crown(d, x, y, r, col('leaf-500'), col('leaf-300'))
        R(d, x - 2, y + r - 4, x + 2, G, col('wood-700'))
    block(d, 196, 128, 284, G, col('mid-100'), side=3)
    d.polygon([(190, 130), (240, 104), (290, 130)], fill=col('roof-500'))
    for x in range(202, 280, 12):
        R(d, x, 136, x + 5, 146, C['lamp-300'] if n else col('glass-500'))
        R(d, x, 154, x + 5, 164, C['lamp-300'] if n and x % 24 else col('glass-500'))
    d.ellipse([234, 112, 246, 124], fill=col('paper-100'))
    return (190, 104, 290, G)


def takadanobaba(d, col, n, rnd):
    # Waseda's Okuma Auditorium: a long hall and its clock tower
    brick = col('brick-500')
    block(d, 160, 146, 320, G, brick, side=3)
    for x in range(168, 314, 10):
        R(d, x, 152, x + 4, 164, C['lamp-300'] if n else col('glass-500'))
    block(d, 228, 96, 252, 146, brick)
    d.polygon([(226, 96), (240, 76), (254, 96)], fill=col('roof-500'))
    R(d, 239, TOP, 241, 77, col('steel-500'))
    d.ellipse([233, 104, 247, 118], fill=C['lamp-300'] if n else col('paper-100'))
    R(d, 240, 107, 240, 111, C['ink-900']); R(d, 240, 111, 243, 111, C['ink-900'])
    return (226, TOP, 254, G)


def shinokubo(d, col, n, rnd):
    # Koreatown street: shopfronts stacked with blank colourful signs and flag garlands
    signs = ['pink-300', 'cap-500', 'tactile-400', 'glass-500', 'yamanote-300', 'paper-100']
    x = 140
    for bw, top in ((40, 120), (50, 106), (44, 114), (38, 124)):
        block(d, x, top, x + bw, G, col('mid-200'))
        for y in range(top + 4, G - 14, 10):
            R(d, x + 3, y, x + bw - 4, y + 7, C['lamp-300'] if n and rnd.random() < .4 else col(rnd.choice(signs)))
        R(d, x + 4, G - 12, x + bw - 4, G, C['lamp-300'] if n else col('glass-500'))
        x += bw + 2
    for k, fx in enumerate(range(140, x, 6)):
        R(d, fx, 102 + (k % 2), fx + 3, 105 + (k % 2), col(signs[k % len(signs)]))
    return (140, 102, x, G)


def shinjuku(d, col, n, rnd, clear=True):
    # skyscraper cluster, the cocoon tower, a clock tower; Fuji on the horizon on clear days
    if clear and not n:
        d.polygon([(20, 150), (70, 112), (120, 150)], fill=mix(col('far-200'), col('glass-500'), .3))
        d.polygon([(58, 121), (70, 112), (82, 121), (76, 124), (70, 120), (64, 124)], fill=col('paper-100'))
    for x, top, w in ((150, 40, 34), (192, 28, 30), (290, 50, 28), (340, 44, 34)):
        block(d, x, top, x + w, G, col('far-200'), side=3)
        windows(d, x + 2, top + 4, x + w - 3, G, col('far-200'), n, rnd, sx=4, sy=5)
        if n:
            R(d, x + w // 2, top - 1, x + w // 2, top - 1, col('cap-500'))
    d.ellipse([224, 14, 256, 196], fill=col('glass-500'))
    for y in range(20, 178, 6):
        d.arc([224, y - 40, 256, y + 40], 200, 340, fill=col('steel-300'))
    d.ellipse([228, 20, 238, 60], fill=mix(col('glass-500'), C['paper-100'], .2))
    x = 262
    block(d, x, 56, x + 22, G, col('mid-300'))
    d.polygon([(x, 56), (x + 11, 38), (x + 22, 56)], fill=col('mid-300'))
    R(d, x + 10, 24, x + 12, 38, col('steel-500'))
    d.ellipse([x + 6, 62, x + 16, 72], fill=C['lamp-300'] if n else col('paper-100'))
    return (150, 14, 374, G)


def yoyogi(d, col, n, rnd):
    # the Docomo tower with its clock and spire, and the gymnasium's suspension roof
    block(d, 216, 100, 264, G, col('steel-300'), side=3)
    block(d, 224, 84, 256, 100, col('steel-300'))
    block(d, 232, 76, 248, 84, col('steel-300'))
    R(d, 239, TOP, 241, 76, col('steel-500'))
    d.ellipse([233, 87, 247, 99], fill=C['lamp-300'] if n else col('paper-100'))
    R(d, 240, 89, 240, 93, C['ink-900'])
    windows(d, 220, 104, 260, G, col('steel-300'), n, rnd, sx=4, sy=4)
    r = col('roof-300')
    d.polygon([(290, G), (300, 150), (330, 138), (360, 150), (380, G)], fill=r)
    d.line([300, 150, 330, 128], fill=col('ink-700')); d.line([330, 128, 360, 150], fill=col('ink-700'))
    R(d, 329, 126, 331, 140, col('ink-700'))
    for x in range(130, 200, 22):
        crown(d, x, 156, 14, col('leaf-500'), col('leaf-300'))
    return (216, TOP, 264, G)


def harajuku(d, col, n, rnd):
    # Meiji shrine forest with the great plain-wood torii standing inside it
    back, hi = col('leaf-500'), col('leaf-300')
    for x, y, r in ((150, 104, 24), (180, 98, 26), (220, 100, 26), (262, 100, 26), (302, 98, 26),
                    (336, 106, 24), (120, 128, 22), (366, 128, 22)):
        crown(d, x, y, r, back, hi)
    for i in range(16):
        x = rnd.randint(110, 370)
        crown(d, x, rnd.randint(126, 150), rnd.randint(12, 18), back, hi)
    # torii: ~98 px so its top beam clears the station canopy (y 111..125); posts x 214/266,
    # top beam with lifted ends, crossbar below
    wood, dark = col('wood-500'), col('wood-700')
    top = 80
    R(d, 200, top + 3, 280, top + 8, wood)                    # kasagi (top beam)
    R(d, 195, top, 201, top + 4, wood); R(d, 279, top, 285, top + 4, wood)   # lifted ends
    R(d, 200, top + 8, 280, top + 9, dark)
    R(d, 205, top + 12, 275, top + 16, wood)                  # shimaki under it
    R(d, 205, top + 16, 275, top + 16, dark)
    R(d, 208, top + 28, 272, top + 32, wood)                  # nuki (crossbar)
    R(d, 208, top + 32, 272, top + 32, dark)
    R(d, 237, top + 17, 243, top + 27, dark)                  # gakuzuka strut
    R(d, 213, top + 17, 220, G, wood); R(d, 260, top + 17, 267, G, wood)  # posts
    R(d, 218, top + 17, 220, G, dark); R(d, 265, top + 17, 267, G, dark)
    R(d, 211, G - 5, 222, G, dark); R(d, 258, G - 5, 269, G, dark)        # post feet
    # front crowns around the base so it stands in the forest, not on it
    for x, y, r in ((186, 162, 16), (296, 160, 16), (160, 158, 14), (324, 162, 14)):
        crown(d, x, y, r, back, hi)
    if n:
        d.ellipse([140, 76, 156, 92], fill=C['paper-100'])
    return (195, top, 285, G)


def shibuya(d, col, n, rnd):
    # the big-screen building, the cylinder tower with its vertical sign, the scramble crossing
    block(d, 210, 90, 280, G, col('mid-300'), side=3)
    pals = [['glass-500', 'pink-300', 'tactile-400'], ['yamanote-300', 'stamp-indigo', 'paper-100']]
    for (a, b, c_, e), p in zip(((216, 96, 274, 124), (216, 130, 274, 150)), pals):
        R(d, a - 1, b - 1, c_ + 1, e + 1, C['ink-900'])
        R(d, a, b, c_, e, col(p[0]) if n else shade(col(p[0]), .7))
        for i in range(8):
            sx, sy = rnd.randint(a, c_ - 8), rnd.randint(b, e - 4)
            c = col(p[1 + i % 2])
            R(d, sx, sy, sx + rnd.randint(3, 9), sy + rnd.randint(2, 4), c if n else shade(c, .7))
    cx = 160
    s = col('steel-100')
    d.ellipse([cx - 14, 92, cx + 14, 108], fill=s)
    R(d, cx - 14, 100, cx + 14, G, s)
    R(d, cx - 14, 100, cx - 13, G, mix(s, C['paper-100'], .4)); R(d, cx + 10, 100, cx + 14, G, shade(s, .82))
    R(d, cx - 3, 106, cx + 3, 166, col('vermilion-500'))
    for y in range(110, 162, 8):
        R(d, cx - 1, y, cx + 1, y + 3, C['paper-100'])
    for x in range(300, 380, 6):
        R(d, x, 174, x + 3, G, col('paper-100'))  # crossing stripes
    return (146, 90, 280, G)


def ebisu(d, col, n, rnd):
    # Garden Place: an arched-top glass tower and the little French-style chateau in the square
    block(d, 228, 80, 264, G, col('glass-500'), side=3)
    d.ellipse([228, 74, 264, 90], fill=col('glass-500'))
    windows(d, 232, 86, 260, G, col('glass-500'), n, rnd, sx=3, sy=3, w=1, h=1)
    c = col('mid-100')
    block(d, 150, 140, 214, G, c, side=3)
    d.polygon([(146, 142), (156, 124), (208, 124), (218, 142)], fill=col('ink-500'))
    for x in (158, 182, 204):
        R(d, x - 2, 126, x + 2, 134, c)
        d.polygon([(x - 3, 126), (x, 120), (x + 3, 126)], fill=col('ink-500'))
    for x in range(156, 210, 10):
        R(d, x, 148, x + 4, 160, C['lamp-300'] if n else col('glass-500'))
    block(d, 272, 150, 340, G, col('brick-500'), side=3)
    for x in range(278, 336, 9):
        d.ellipse([x, 154, x + 6, 166], fill=C['lamp-300'] if n else shade(col('brick-500'), .6))
    return (146, 74, 264, G)


def meguro(d, col, n, rnd):
    # the Meguro River canal lined with cherry trees and paper lanterns
    sak = col('sakura-200') if not n else shade(C['sakura-200'], .6)
    R(d, 110, 166, 370, G, col('concrete-300'))
    R(d, 110, 172, 370, G, col('glass-500'))
    for x in range(120, 370, 26):
        R(d, x + 8, 132, x + 10, 166, col('wood-700'))
        d.ellipse([x - 6, 110, x + 24, 140], fill=sak)
        d.ellipse([x - 4, 112, x + 10, 124], fill=mix(sak, C['paper-100'], .4))
        for k in range(0, 20, 4):
            R(d, x + k - 4, 138, x + k - 3, 144 + (k * 3) % 7, sak)
    for lx in range(116, 368, 14):
        lantern(d, lx, 150, col('paper-100'), n)
    d.line([110, 148, 370, 148], fill=col('ink-700'))
    return (200, 110, 280, G)


def gotanda(d, col, n, rnd):
    # the Ikegami line platform on top of a station building: a small train on the roof
    block(d, 180, 118, 300, G, col('mid-300'), side=3)
    windows(d, 184, 130, 296, G - 4, col('mid-300'), n, rnd, sx=6, sy=7, w=3, h=3)
    R(d, 180, 121, 300, 125, col('yamanote-700'))              # the station building's line-colour band
    R(d, 176, 114, 304, 118, col('concrete-300'))
    for px in (188, 290):                                       # the rooftop line's catenary
        R(d, px, 86, px + 1, 114, col('steel-500'))
    R(d, 184, 88, 296, 88, col('ink-700'))
    R(d, 238, 88, 239, 98, col('ink-700'))                      # pantograph up to the wire
    body = col('yamanote-700')
    block(d, 196, 98, 282, 114, col('paper-100'))
    R(d, 196, 108, 282, 110, body)
    for x in range(200, 280, 10):
        R(d, x, 101, x + 6, 106, C['lamp-300'] if n else col('glass-500'))
    for x, top, w in ((130, 110, 36), (320, 104, 40)):
        block(d, x, top, x + w, G, col('mid-200'))
        windows(d, x + 3, top + 4, x + w - 3, G, col('mid-200'), n, rnd)
    return (176, 98, 304, G)


def osaki(d, col, n, rnd):
    # Gate City and ThinkPark: glass towers linked by a curving deck
    for x, top, w in ((150, 90, 40), (214, 76, 50), (290, 86, 44)):
        block(d, x, top, x + w, G, col('glass-500'), side=3)
        for y in range(top + 3, G, 4):
            R(d, x + 2, y, x + w - 3, y, C['lamp-300'] if n and rnd.random() < .5 else mix(col('glass-500'), C['paper-100'], .2))
    # three different tops: a sloped crown, a flat one, a stepped one
    d.polygon([(149, 89), (191, 89), (149, 101)], fill=(0, 0, 0, 0))
    R(d, 318, 85, 334, 97, (0, 0, 0, 0))
    R(d, 214, 76, 264, 78, col('steel-100'))
    d.arc([140, 140, 340, 180], 180, 360, fill=col('steel-100'), width=3)
    # ThinkPark's planted forest along the deck
    for x, r in ((136, 9), (154, 11), (200, 9), (276, 10), (342, 11), (362, 8)):
        R(d, x - 1, G - r, x + 1, G, col('wood-700'))
        crown(d, x, G - r - 4, r, col('leaf-500'), col('leaf-300'))
    return (150, 76, 334, G)


def shinagawa(d, col, n, rnd):
    # the Intercity towers and a bullet train nose at the Shinkansen platform
    for x, top, w in ((170, 84, 34), (216, 76, 40), (268, 84, 34)):
        block(d, x, top, x + w, G, col('steel-300'), side=3)
        windows(d, x + 3, top + 4, x + w - 3, G - 20, col('steel-300'), n, rnd, sx=4, sy=4)
    body = col('paper-100')
    R(d, 120, 160, 300, G, body)
    d.polygon([(300, 160), (360, 176), (360, G), (300, G)], fill=body)
    R(d, 120, 170, 360, 172, col('stamp-indigo'))
    for x in range(126, 296, 8):
        R(d, x, 163, x + 4, 166, C['lamp-300'] if n else col('glass-500'))
    R(d, 318, 164, 330, 168, col('ink-700'))
    return (170, 76, 302, G)


def takanawa(d, col, n, rnd):
    # Takanawa Gateway: the white folded-paper station roof, new towers behind
    for x, top, w in ((150, 96, 40), (300, 90, 44)):
        block(d, x, top, x + w, G, col('glass-500'))
        windows(d, x + 3, top + 3, x + w - 3, G, col('glass-500'), n, rnd, sx=3, sy=3, w=1, h=1)
    white = col('paper-100')
    pts = [(170, 150)]
    for i, x in enumerate(range(180, 320, 14)):
        pts.append((x, 120 if i % 2 == 0 else 132))
    pts += [(320, 150)]
    d.polygon(pts + [(320, 152), (170, 152)], fill=white)
    for x, y in pts[1:-1]:
        d.line([x, y, x, 150], fill=shade(white, .82))
    R(d, 172, 152, 318, G, C['lamp-300'] if n else mix(col('glass-500'), C['paper-100'], .4))
    for x in range(176, 316, 12):
        R(d, x, 152, x + 1, G, col('steel-300'))
    return (170, 120, 320, G)


def tamachi(d, col, n, rnd):
    # Shibaura canal with roofed yakatabune boats and their lanterns, offices behind, and the
    # white towers of the Rainbow Bridge out over the bay
    br = col('steel-100')
    for tx in (196, 286):
        R(d, tx - 3, 116, tx + 3, 160, br)
        R(d, tx - 3, 124, tx + 3, 125, shade(br, .8)); R(d, tx - 3, 140, tx + 3, 141, shade(br, .8))
    R(d, 110, 158, 370, 160, br)
    for x0, y0, x1, y1, sag in ((110, 152, 196, 117, 6), (196, 117, 286, 117, 26), (286, 117, 370, 152, 6)):
        pts = []
        for k in range(21):
            t = k / 20
            pts.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + sag * 4 * t * (1 - t)))
        d.line(pts, fill=shade(br, .85))
    for x, top, w in ((140, 112, 40), (300, 104, 44), (220, 120, 40)):
        block(d, x, top, x + w, G - 14, col('mid-300'))
        windows(d, x + 3, top + 4, x + w - 3, G - 14, col('mid-300'), n, rnd)
    R(d, 110, G - 14, 370, G, col('glass-500'))
    for bx in (160, 250):
        R(d, bx, 168, bx + 60, 172, col('wood-500'))
        R(d, bx + 6, 156, bx + 54, 168, col('paper-200') if not n else C['lamp-300'])
        R(d, bx + 4, 154, bx + 56, 156, col('ink-700'))
        for k in range(bx + 8, bx + 54, 8):
            lantern(d, k, 157, col('cap-500'), n)
    return (160, 104, 344, G)


def hamamatsucho(d, col, n, rnd):
    # the red and white lattice tower, with Zojo-ji's great gate below
    red = col('vermilion-500') if not n else C['tactile-400']
    white = col('paper-100') if not n else C['lamp-300']
    for y in range(TOP + 8, G):
        t = (y - TOP) / (G - TOP); hw = int(2 + t * t * 34)
        band = red if ((y - TOP) // 16) % 2 == 0 else white
        d.point((240 - hw, y), fill=band); d.point((240 + hw, y), fill=band)
        if y % 5 == 0:
            for x in range(240 - hw, 240 + hw, 2):
                d.point((x, y), fill=band)
    R(d, 228, TOP + 40, 252, TOP + 44, red)
    R(d, 220, TOP + 66, 260, TOP + 70, red)
    R(d, 239, TOP, 241, TOP + 8, col('steel-300'))
    gv = col('vermilion-500')
    block(d, 316, 150, 364, G, gv)
    gable_roof(d, 312, 368, 136, 14, col('ink-700'))
    R(d, 334, 158, 346, G, shade(gv, .5))
    return (204, TOP, 276, G)


def shimbashi(d, col, n, rnd):
    # the SL plaza: a black steam locomotive on its plinth, the salaryman's office blocks behind
    for x, top, w in ((130, 104, 40), (300, 96, 50)):
        block(d, x, top, x + w, G, col('mid-300'))
        windows(d, x + 3, top + 4, x + w - 3, G, col('mid-300'), n, rnd)
    R(d, 176, 166, 304, G, col('concrete-300'))
    k = col('ink-700')
    R(d, 190, 140, 270, 158, k)                  # boiler + tank
    R(d, 270, 126, 296, 158, k)                  # cab
    R(d, 274, 130, 284, 138, C['lamp-300'] if n else col('glass-500'))
    R(d, 200, 128, 206, 140, k); R(d, 198, 126, 208, 128, k)   # chimney
    d.ellipse([186, 144, 194, 152], fill=C['lamp-300'] if n else col('steel-300'))  # headlamp
    R(d, 186, 158, 300, 160, col('cap-500'))
    for wx in (204, 228, 252, 276):
        d.ellipse([wx - 8, 154, wx + 8, 170], fill=col('ink-900'))
        d.point((wx, 162), fill=col('steel-300'))
    R(d, 190, 140, 270, 141, mix(k, C['paper-100'], .25))
    return (186, 126, 300, 170)


def yurakucho(d, col, n, rnd):
    # Tokyo International Forum's glass ship hall, brick arches with yakitori stalls beneath
    g = col('glass-500')
    d.polygon([(150, 140), (180, 92), (310, 92), (340, 140)], fill=g)
    for x in range(184, 310, 8):
        d.line([x, 93, x - 6 + (x - 245) // 12, 140], fill=col('steel-300'))
    R(d, 180, 92, 310, 93, col('steel-100'))
    if n:
        R(d, 190, 100, 300, 132, C['lamp-300'])
        for x in range(184, 310, 8):
            d.line([x, 100, x, 132], fill=g)
    brick = col('brick-500')
    block(d, 130, 140, 360, G, brick, side=3)
    for ax in range(136, 352, 30):
        d.ellipse([ax, 146, ax + 22, 176], fill=shade(brick, .55))
        R(d, ax + 3, 156, ax + 19, G, shade(brick, .55))
        lantern(d, ax + 9, 152, col('cap-500'), n)
        R(d, ax + 4, 172, ax + 18, G, col('wood-500'))  # counters
    return (150, 92, 340, G)


# ---------------------------------------------------------------- night lights
# Drawn on their own layer after the shading and haze, so they stay bright and keep soft glows:
# each station gets its own lights (screens, neon, lanterns, beacons, headlights), not just a darker
# palette. Glows are stepped discs of the light's own token colour at partial alpha.

def _glow_box(L, x0, y0, x1, y1, c, r, a, oval=False):
    """Stepped halo around a box (rounded) or, for big soft light, an oval around it."""
    w, h = x1 - x0 + 1 + 2 * r, y1 - y0 + 1 + 2 * r
    lay = Image.new('RGBA', (w, h)); g = ImageDraw.Draw(lay)
    k = max(1, r // 2)
    if oval:
        g.ellipse([0, 0, w - 1, h - 1], fill=c[:3] + (a // 3,))
        g.ellipse([r - k, r - k, w - 1 - r + k, h - 1 - r + k], fill=c[:3] + (a * 2 // 3,))
    else:
        g.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=c[:3] + (a // 3,))
        g.rounded_rectangle([r - k, r - k, w - 1 - r + k, h - 1 - r + k], radius=k, fill=c[:3] + (a * 2 // 3,))
    L.alpha_composite(lay, (x0 - r, y0 - r))


def light(L, x, y, c, r=3, w=1, h=1, a=120):
    """A light: a solid core w x h at (x, y) with a stepped halo of radius r."""
    if r:
        _glow_box(L, x, y, x + w - 1, y + h - 1, c, r, a)
    ImageDraw.Draw(L).rectangle([x, y, x + w - 1, y + h - 1], fill=c[:3] + (255,))


def beacon(L, x, y):
    """Red aircraft warning light on a rooftop."""
    light(L, x, y, C['cap-500'], r=2, w=2, h=2, a=150)


def chochin(L, x, y, c, r=4):
    """A lit paper lantern (4 x 6) with dark caps."""
    light(L, x, y, c, r=r, w=4, h=6)
    g = ImageDraw.Draw(L)
    g.rectangle([x + 1, y + 1, x + 2, y + 4], fill=C['lamp-300'])
    g.rectangle([x, y, x + 3, y], fill=C['ink-900']); g.rectangle([x, y + 5, x + 3, y + 5], fill=C['ink-900'])


def neon(L, x0, y0, x1, y1, c, gaps=3):
    """A blank neon sign: a glowing panel with dark blocks standing in for (unreadable) letters."""
    _glow_box(L, x0, y0, x1, y1, c, 3, 140)
    g = ImageDraw.Draw(L)
    g.rectangle([x0, y0, x1, y1], fill=c[:3] + (255,))
    vertical = (y1 - y0) > (x1 - x0)
    for k in range(gaps):
        if vertical:
            yy = y0 + 2 + k * (y1 - y0 - 2) // gaps
            g.rectangle([x0 + 1, yy, x1 - 1, yy + 1], fill=shade(c, .55))
        else:
            xx = x0 + 2 + k * (x1 - x0 - 2) // gaps
            g.rectangle([xx, y0 + 1, xx + 1, y1 - 1], fill=shade(c, .55))


def bulbs(L, pts, c, r=2):
    for x, y in pts:
        light(L, int(x), int(y), c, r=r, a=110)


def catenary_pts(x0, x1, y, sag, step):
    out = []
    for x in range(x0, x1 + 1, step):
        t = (x - x0) / max(1, x1 - x0)
        out.append((x, y + sag * 4 * t * (1 - t)))
    return out


def stone_lantern(L, x, y):
    """A toro: stone cap, lit fire box, post (y = its foot)."""
    g = ImageDraw.Draw(L); s = shade(C['steel-500'], .6)
    g.rectangle([x - 4, y - 16, x + 4, y - 14], fill=s)
    g.rectangle([x - 3, y - 13, x + 3, y - 9], fill=s)
    light(L, x - 1, y - 12, C['lamp-300'], r=5, w=3, h=2)
    g.rectangle([x - 1, y - 8, x + 1, y], fill=s)
    g.rectangle([x - 3, y - 1, x + 3, y], fill=s)


def street_lamp(L, x, y, h=30):
    g = ImageDraw.Draw(L)
    g.rectangle([x, y - h, x + 1, y], fill=shade(C['ink-700'], .8))
    light(L, x - 1, y - h - 4, C['lamp-300'], r=6, w=4, h=4)


def lights_tokyo(L, rnd):
    beacon(L, 166, 86); beacon(L, 319, 80)
    for cx in (140, 340):
        bulbs(L, [(cx + 17 * math.cos(a), 118 - 17 * math.sin(a)) for a in [i * math.pi / 8 for i in range(9)]],
              C['lamp-300'], r=1)
    light(L, 124, 174, C['lamp-300'], r=4, w=232, h=2, a=90)


def lights_kanda(L, rnd):
    for ax in range(118, 356, 34):
        lx = ax + 26
        if lx < 362:
            chochin(L, lx - 2, 155, C['cap-500'], r=5)
        light(L, ax + 4, 176, C['lamp-300'], r=3, w=15, h=1, a=90)


def lights_akihabara(L, rnd):
    cols = [C['pink-300'], C['glass-100'], C['tactile-400'], C['yamanote-300'], C['mark-500']]
    x = 150
    for i, (bw, top) in enumerate(((34, 96), (40, 84), (46, 76), (36, 90), (30, 104))):
        vx = x + bw - 8
        neon(L, vx, max(TOP + 3, top - 8), vx + 5, top + 34, cols[i % len(cols)], gaps=5)
        for y in range(top + 6, G - 10, 24):
            neon(L, x + 3, y, x + bw - 10, y + 6, cols[(i + y // 24) % len(cols)], gaps=3)
        x += bw + 2
    neon(L, 194, 120, 220, 136, C['glass-100'], gaps=0)                # the big screen
    g = ImageDraw.Draw(L)
    for k in range(5):
        g.rectangle([196 + k * 5, 124 + (k % 2) * 4, 199 + k * 5, 128 + (k % 2) * 4], fill=cols[k % 4][:3] + (255,))


def lights_okachimachi(L, rnd):
    for sx in range(124, 356, 29):
        bulbs(L, catenary_pts(sx + 1, sx + 25, 148, 3, 6), C['lamp-300'])
    for px in range(130, 360, 46):
        light(L, px + 2, 129, C['glass-100'], r=3, w=3, h=1, a=80)    # fluorescent tubes under the deck


def lights_ueno(L, rnd):
    for lx in range(120, 360, 16):
        chochin(L, lx + 6, 152, C['lamp-300'], r=5)
    for i in range(5):
        y = G - 18 - i * 18; w = 44 - i * 5
        light(L, 240 - w // 2 - 4, y + 2, C['gold-400'], r=2, a=120)
        light(L, 240 + w // 2 + 3, y + 2, C['gold-400'], r=2, a=120)


def lights_uguisudani(L, rnd):
    stone_lantern(L, 168, G); stone_lantern(L, 312, G)
    bulbs(L, [(x, 141) for x in range(196, 290, 14)], C['lamp-300'], r=2)  # hanging temple lamps
    light(L, 350, 116, C['yamanote-300'], r=3, w=2, h=1, a=120)            # the warbler, in a spotlight


def lights_nippori(L, rnd):
    for x in range(130, 226, 32):
        chochin(L, x + 12, 142, C['lamp-300'], r=4)
    light(L, 306, 159, C['tactile-400'], r=1); light(L, 308, 159, C['tactile-400'], r=1)  # the cat's eyes
    street_lamp(L, 236, G, 26)


def lights_nishinippori(L, rnd):
    chochin(L, 212, 140, C['lamp-300'], r=5); chochin(L, 264, 140, C['lamp-300'], r=5)
    bulbs(L, [(240 - k * 9, 156 + k * 3) for k in range(1, 10)], C['lamp-300'], r=2)  # path lamps down the hill
    light(L, 353, 107, C['lamp-300'], r=7, w=5, h=5, a=110)                          # the clock face


def lights_tabata(L, rnd):
    for gx in (140, 230, 320):
        for x in (gx + 1, gx + 51):
            light(L, x - 1, 106, C['steel-100'], r=6, w=3, h=2, a=110)               # floodlights on the gantries
    light(L, 112, 150, C['cap-500'], r=2, w=2, h=2); light(L, 112, 155, C['yamanote-300'], r=2, w=2, h=2)  # signal
    light(L, 372, 166, C['lamp-300'], r=7, w=3, h=2, a=150)                             # headlight


def lights_komagome(L, rnd):
    _glow_box(L, 186, 92, 294, 144, C['sakura-200'], 12, 90, oval=True)                          # the weeping cherry light-up
    for x in (222, 258):
        light(L, x, 176, C['lamp-300'], r=8, w=2, h=2, a=120)                           # spotlights at its foot
    g = ImageDraw.Draw(L)
    for y, x0, x1 in ((173, 150, 190), (177, 158, 182), (181, 164, 176)):           # reflection in the pond
        g.rectangle([x0, y, x1, y], fill=C['sakura-200'][:3] + (170,))
    light(L, 357, 158, C['lamp-300'], r=4, w=6, h=2)


def lights_sugamo(L, rnd):
    light(L, 122, 137, C['tactile-400'], r=3, w=236, h=1, a=90)                       # the arch's light strip
    for x in range(150, 350, 20):
        chochin(L, x, 138, C['cap-500'], r=4)
    light(L, 230, 146, C['lamp-300'], r=6, w=20, h=14, a=110)                           # temple doors
    light(L, 306, 166, C['lamp-300'], r=3)                                              # a candle for the jizo


def lights_otsuka(L, rnd):
    light(L, 286, 158, C['lamp-300'], r=7, w=3, h=3, a=150)                           # tram headlight
    light(L, 228, 129, C['mark-500'], r=2, w=24, h=2, a=120)                            # destination sign
    light(L, 252, 104, C['glass-100'], r=3)                                             # a spark on the wire
    street_lamp(L, 132, G, 34); street_lamp(L, 352, G, 34)


def lights_ikebukuro(L, rnd):
    beacon(L, 216, 74); beacon(L, 263, 74)
    for ex in (339, 347):
        light(L, ex + 2, 146, C['tactile-400'], r=4, w=2, h=2, a=140)                   # the owl's eyes
    neon(L, 178, 136, 210, 139, C['pink-300'], gaps=4)


def lights_mejiro(L, rnd):
    street_lamp(L, 184, G, 26); street_lamp(L, 296, G, 26)
    light(L, 236, 114, C['lamp-300'], r=6, w=9, h=9, a=110)                           # the gable's round window


def lights_takadanobaba(L, rnd):
    light(L, 236, 107, C['lamp-300'], r=8, w=9, h=9, a=130)                           # the clock
    beacon(L, 239, 74)
    light(L, 228, 144, C['lamp-300'], r=6, w=1, h=1, a=80); light(L, 252, 144, C['lamp-300'], r=6, w=1, h=1, a=80)


def lights_shinokubo(L, rnd):
    cols = [C['pink-300'], C['glass-100'], C['cap-500'], C['tactile-400']]
    x = 140
    for i, (bw, top) in enumerate(((40, 120), (50, 106), (44, 114), (38, 124))):
        neon(L, x + bw - 6, top + 2, x + bw - 3, top + 30, cols[i], gaps=4)
        neon(L, x + 4, G - 18, x + bw - 8, G - 14, cols[(i + 1) % 4], gaps=3)
        x += bw + 2
    bulbs(L, [(fx, 103 + (k % 2)) for k, fx in enumerate(range(140, x, 6))], C['lamp-300'], r=1)


def lights_shinjuku(L, rnd):
    for x, top, w in ((150, 40, 34), (192, 28, 30), (290, 50, 28), (340, 44, 34)):
        beacon(L, x + w // 2 - 1, top + 1)
    g = ImageDraw.Draw(L)
    for y in range(26, 178, 12):                                                      # the cocoon's lit lattice
        g.arc([224, y - 40, 256, y + 40], 210, 330, fill=C['glass-100'][:3] + (200,))
    beacon(L, 239, 16)
    light(L, 268, 62, C['lamp-300'], r=6, w=9, h=9, a=110)
    cols = [C['pink-300'], C['tactile-400'], C['cap-500'], C['glass-100'], C['yamanote-300']]
    for k, x in enumerate(range(122, 378, 14)):                                       # Kabukicho at street level
        neon(L, x, 168 - (k % 3) * 3, x + 8, 172 - (k % 3) * 3, cols[k % 5], gaps=2)


def lights_yoyogi(L, rnd):
    beacon(L, 239, 74); beacon(L, 224, 85); beacon(L, 255, 85)
    light(L, 235, 89, C['lamp-300'], r=6, w=11, h=9, a=110)
    bulbs(L, [(300 + k * 3, 150 - k * 2.2) for k in range(11)] + [(330 + k * 3, 128 + k * 2.2) for k in range(11)],
          C['lamp-300'], r=1)                                                         # the suspension roof's cables


def lights_harajuku(L, rnd):
    _glow_box(L, 144, 80, 152, 88, C['paper-100'], 8, 70, oval=True)                             # moonlight
    for x in (194, 286):
        stone_lantern(L, x, G)
    light(L, 216, 176, C['lamp-300'], r=5, w=48, h=1, a=70)                             # the gravel path, lit


def lights_shibuya(L, rnd):
    for (a, b, c_, e), base, dots in (((216, 96, 274, 124), C['glass-100'], [C['pink-300'], C['tactile-400']]),
                                      ((216, 130, 274, 150), C['yamanote-300'], [C['stamp-indigo'], C['paper-100']])):
        neon(L, a, b, c_, e, base, gaps=0)
        g = ImageDraw.Draw(L)
        for i in range(9):
            sx, sy = rnd.randint(a + 1, c_ - 10), rnd.randint(b + 1, e - 5)
            g.rectangle([sx, sy, sx + rnd.randint(3, 9), sy + rnd.randint(2, 4)], fill=dots[i % 2][:3] + (255,))
    neon(L, 157, 106, 163, 166, C['cap-500'], gaps=7)
    light(L, 148, 100, C['lamp-300'], r=3, w=26, h=1, a=90)                             # the cylinder's crown
    street_lamp(L, 294, G, 30)
    light(L, 300, 176, C['lamp-300'], r=4, w=78, h=1, a=70)                              # the crossing, lit


def lights_ebisu(L, rnd):
    g = ImageDraw.Draw(L)
    g.arc([228, 74, 264, 90], 180, 360, fill=C['lamp-300'][:3] + (255,))               # the tower's lit crown
    beacon(L, 245, 76)
    # the great crystal chandelier in the square
    _glow_box(L, 238, 148, 254, 172, C['lamp-300'], 7, 110, oval=True)
    for row, (y, half) in enumerate(((150, 3), (154, 6), (158, 9), (162, 10), (166, 8), (170, 4))):
        for x in range(246 - half, 247 + half, 2):
            g.point((x + row % 2, y), fill=(C['glass-100'] if (x + row) % 4 else C['paper-100'])[:3] + (255,))


def lights_meguro(L, rnd):
    g = ImageDraw.Draw(L)
    for lx in range(116, 368, 14):
        chochin(L, lx, 150, C['pink-300'], r=5)                                         # bonbori lanterns
        g.rectangle([lx, 174, lx + 3, 174], fill=C['pink-300'][:3] + (200,))            # their reflections
        g.rectangle([lx + 1, 176, lx + 2, 176], fill=C['pink-300'][:3] + (140,))


def lights_gotanda(L, rnd):
    neon(L, 160, 116, 164, 150, C['pink-300'], gaps=4)
    neon(L, 322, 110, 326, 144, C['glass-100'], gaps=4)
    light(L, 182, 122, C['lamp-300'], r=3, w=116, h=2, a=90)                             # the station's lit band
    light(L, 282, 104, C['lamp-300'], r=4, w=2, h=2, a=140)                               # the rooftop train's lamp
    light(L, 238, 89, C['glass-100'], r=3)                                                # pantograph spark


def lights_osaki(L, rnd):
    beacon(L, 168, 102); beacon(L, 238, 79); beacon(L, 306, 88)
    bulbs(L, [(240 + 99 * math.cos(a), 160 - 19 * math.sin(a)) for a in [math.pi * k / 14 for k in range(1, 14)]],
          C['lamp-300'], r=2)                                                             # lamps along the deck
    for x in (154, 276, 342):
        light(L, x, 176, C['yamanote-300'], r=6, w=1, h=1, a=70)                          # uplit trees


def lights_shinagawa(L, rnd):
    beacon(L, 186, 86); beacon(L, 235, 78); beacon(L, 284, 86)
    light(L, 356, 175, C['lamp-300'], r=7, w=3, h=2, a=150)
    light(L, 122, 172, C['glass-100'], r=3, w=236, h=1, a=60)                             # platform edge lights


def lights_takanawa(L, rnd):
    beacon(L, 169, 98); beacon(L, 321, 92)
    pts = [(170, 150)] + [(x, 120 if i % 2 == 0 else 132) for i, x in enumerate(range(180, 320, 14))] + [(320, 150)]
    ImageDraw.Draw(L).line(pts, fill=C['lamp-300'][:3] + (255,))                         # the folds, lit from below
    light(L, 174, 152, C['lamp-300'], r=5, w=142, h=1, a=90)


def lights_tamachi(L, rnd):
    for tx in (196, 286):
        beacon(L, tx - 1, 116)
    for x0, y0, x1, y1, sag in ((110, 152, 196, 117, 6), (196, 117, 286, 117, 26), (286, 117, 370, 152, 6)):
        bulbs(L, [(x0 + (x1 - x0) * k / 10, y0 + (y1 - y0) * k / 10 + sag * 4 * (k / 10) * (1 - k / 10)) for k in range(1, 10)],
              C['paper-100'], r=1)                                                         # the bridge's cable lights
    g = ImageDraw.Draw(L)
    for bx in (160, 250):
        for k in range(bx + 8, bx + 54, 8):
            chochin(L, k, 157, C['cap-500'], r=3)
            g.rectangle([k, 176, k + 3, 176], fill=C['cap-500'][:3] + (170,))            # reflections


def lights_hamamatsucho(L, rnd):
    beacon(L, 239, 74)
    _glow_box(L, 222, 100, 258, 172, C['mark-500'], 10, 60, oval=True)                             # the tower's orange glow
    light(L, 334, 160, C['lamp-300'], r=5, w=12, h=6, a=100)                              # the gate, lit


def lights_shimbashi(L, rnd):
    light(L, 186, 145, C['lamp-300'], r=8, w=6, h=6, a=150)                              # the SL's headlamp
    neon(L, 164, 110, 168, 150, C['cap-500'], gaps=5)
    neon(L, 340, 104, 344, 144, C['pink-300'], gaps=5)
    for x in (180, 300):
        light(L, x, 168, C['lamp-300'], r=6, w=2, h=1, a=90)                               # plinth spotlights


def lights_yurakucho(L, rnd):
    for ax in range(136, 352, 30):
        chochin(L, ax + 9, 152, C['cap-500'], r=5)
        light(L, ax + 5, 175, C['lamp-300'], r=3, w=12, h=1, a=90)


NIGHT_LIGHTS = {name[7:]: fn for name, fn in globals().items() if name.startswith('lights_')}


LANDMARKS = {
    'tokyo': tokyo, 'kanda': kanda, 'akihabara': akihabara, 'okachimachi': okachimachi, 'ueno': ueno,
    'uguisudani': uguisudani, 'nippori': nippori, 'nishinippori': nishinippori, 'tabata': tabata,
    'komagome': komagome, 'sugamo': sugamo, 'otsuka': otsuka, 'ikebukuro': ikebukuro, 'mejiro': mejiro,
    'takadanobaba': takadanobaba, 'shinokubo': shinokubo, 'shinjuku': shinjuku, 'yoyogi': yoyogi,
    'harajuku': harajuku, 'shibuya': shibuya, 'ebisu': ebisu, 'meguro': meguro, 'gotanda': gotanda,
    'osaki': osaki, 'shinagawa': shinagawa, 'takanawa': takanawa, 'tamachi': tamachi,
    'hamamatsucho': hamamatsucho, 'shimbashi': shimbashi, 'yurakucho': yurakucho,
}
TALL_OK = {'shinjuku'}


def solidify(im):
    """Silhouette pass: the right 1-2 px of every shape a shade darker, the left edge lighter."""
    w, h = im.size; src = im.copy().load(); px = im.load()
    for y in range(h):
        for x in range(w):
            p = src[x, y]
            if not p[3]:
                continue
            r1 = x + 1 >= w or not src[x + 1, y][3]
            r2 = x + 2 >= w or not src[x + 2, y][3]
            l1 = x == 0 or not src[x - 1, y][3]
            if r1 or r2:
                px[x, y] = shade(p, .8 if r1 else .88)
            elif l1:
                px[x, y] = mix(p, C['paper-100'], .25)
    return im


def draw_lights(station, theme):
    """Night only: the station's own lights on a transparent layer, composited after the haze."""
    if theme != 'night':
        return None
    L = Image.new('RGBA', (W, IH))
    NIGHT_LIGHTS[station](L, random.Random(zlib.crc32(station.encode()) % 1000 + 1))
    bbox = L.getbbox()
    if station not in TALL_OK and bbox and bbox[1] < TOP:
        raise ValueError(f'{station}: night lights top y {bbox[1]} above the {TOP} px cap')
    return L


def draw(station, theme, col):
    """The landmark image (480 x 190) and its hero box. Rain: day shapes without Fuji."""
    im = Image.new('RGBA', (W, IH)); d = ImageDraw.Draw(im)
    rnd = random.Random(zlib.crc32(station.encode()) % 1000)
    night = theme == 'night'
    fn = LANDMARKS[station]
    hero = fn(d, col, night, rnd, clear=(theme == 'day')) if station == 'shinjuku' else fn(d, col, night, rnd)
    solidify(im)
    bbox = im.getbbox()
    if station not in TALL_OK and bbox and bbox[1] < TOP:
        raise ValueError(f'{station}: landmark top y {bbox[1]} above the {TOP} px cap')
    return im, hero
