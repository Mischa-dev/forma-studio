"""Draw the small fonts used by the font tests. Needs fontTools.

Every letter is a plain block, so a test can tell from a few pixels whether
text used the font or a stand-in. Usage: python3 scripts/render-test-fonts.py
"""

from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

OUT = Path(__file__).parent.parent / "tests" / "fixtures" / "fonts"
CHARACTERS = [chr(c) for c in range(32, 127)]


def block(width, height):
    pen = TTGlyphPen(None)
    if height:
        for n, point in enumerate([(0, 0), (0, height), (width, height), (width, 0)]):
            (pen.lineTo if n else pen.moveTo)(point)
        pen.closePath()
    return pen.glyph()


def build(filename, family, style, weight, height, restricted=False):
    names = [".notdef"] + [f"c{ord(c)}" for c in CHARACTERS]
    font = FontBuilder(1000, isTTF=True)
    font.setupGlyphOrder(names)
    font.setupCharacterMap({ord(c): f"c{ord(c)}" for c in CHARACTERS})
    font.setupGlyf({n: block(1000, 0 if n in (".notdef", "c32") else height) for n in names})
    font.setupHorizontalMetrics({n: (1000, 0) for n in names})
    font.setupHorizontalHeader(ascent=900, descent=-200)
    font.setupNameTable(
        {
            "familyName": family,
            "styleName": style,
            "uniqueFontIdentifier": f"{family} {style}",
            "fullName": f"{family} {style}",
            "psName": f"{family.replace(' ', '')}-{style}",
            "version": "1.0",
        }
    )
    font.setupOS2(
        usWeightClass=weight, sTypoAscender=900, sTypoDescender=-200, usWinAscent=900, usWinDescent=200,
        fsType=2 if restricted else 0,
    )
    font.setupPost()
    font.save(OUT / filename)


OUT.mkdir(parents=True, exist_ok=True)
build("FormaBlocks-Regular.ttf", "Forma Blocks", "Regular", 400, 700)
build("FormaBlocks-Bold.ttf", "Forma Blocks", "Bold", 700, 900)
build("FormaPrivate-Regular.ttf", "Forma Private", "Regular", 400, 500, restricted=True)
