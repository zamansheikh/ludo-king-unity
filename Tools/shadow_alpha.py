"""Make Figma drop shadows blend in Unity like they do in Figma.

The project renders in linear colour space, so a translucent dark pixel lets more of
the background through than Figma's sRGB blending does and shadows look washed out.
For a near-black pixel the fix is exact whatever the background: raise its alpha to
1 - (1 - a) ** 2.2. Only dark, partly transparent pixels (the shadows) are changed;
anti-aliased edges of the artwork itself are left alone.

Usage: python Tools/shadow_alpha.py <png> [<png> ...]   (files are rewritten in place)
"""
import sys

from PIL import Image

DARK = 60  # brightest channel at or below this counts as shadow


def fix(path: str) -> int:
    im = Image.open(path).convert("RGBA")
    px = im.load()
    changed = 0
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if 0 < a < 255 and max(r, g, b) <= DARK:
                na = round(255 * (1 - (1 - a / 255) ** 2.2))
                if na != a:
                    px[x, y] = (r, g, b, na)
                    changed += 1
    im.save(path)
    return changed


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(p, fix(p))
