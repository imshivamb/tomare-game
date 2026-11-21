"""Subset DotGothic16 to the glyphs the game uses, as WOFF2 (the full font is ~2 MB).

Keeps: printable ASCII, every non-ASCII character in src/ (literal or written as a \\uXXXX escape),
hiragana, katakana, CJK punctuation, and the names of all 30 Yamanote stations (for later days).
Source font: tools/fonts/DotGothic16-Regular.ttf. Output: public/fonts/DotGothic16.woff2.
Run via `npm run art`.
"""
import glob, os, re
from fontTools import subset

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC_FONT = os.path.join(ROOT, 'tools', 'fonts', 'DotGothic16-Regular.ttf')
OUT = os.path.join(ROOT, 'public', 'fonts', 'DotGothic16.woff2')

YAMANOTE = ('東京 有楽町 新橋 浜松町 田町 高輪ゲートウェイ 品川 大崎 五反田 目黒 恵比寿 渋谷 原宿 代々木 '
            '新宿 新大久保 高田馬場 目白 池袋 大塚 巣鴨 駒込 田端 西日暮里 日暮里 鶯谷 上野 御徒町 秋葉原 神田 '
            'とまれ 山手線')


def used_chars():
    chars = set(chr(c) for c in range(0x20, 0x7F))
    chars |= set(chr(c) for c in range(0x3000, 0x3040))  # CJK punctuation
    chars |= set(chr(c) for c in range(0x3040, 0x30A0))  # hiragana
    chars |= set(chr(c) for c in range(0x30A0, 0x3100))  # katakana
    chars |= set(YAMANOTE.replace(' ', ''))
    for f in glob.glob(os.path.join(ROOT, 'src', '**', '*.*'), recursive=True):
        text = open(f, encoding='utf8').read()
        chars |= set(c for c in text if ord(c) > 127)
        chars |= set(chr(int(h, 16)) for h in re.findall(r'\\u([0-9a-fA-F]{4})', text))
    return chars


if __name__ == '__main__':
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    font = subset.load_font(SRC_FONT, opts)
    s = subset.Subsetter(opts)
    s.populate(unicodes=[ord(c) for c in used_chars()])
    s.subset(font)
    subset.save_font(font, OUT, opts)
    print('font', os.path.getsize(OUT) // 1024, 'KB')
