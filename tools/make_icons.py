"""Draws the icons of sol-vimium-jp: a "V" in front of the sun ("sol"). Needs Pillow.

Run it from the repository's root: python3 tools/make_icons.py
"""
from math import cos, pi, sin

from PIL import Image, ImageDraw

TILE, SUN, LIT_SUN, LEFT, RIGHT = "#15171b", "#ff9d0a", "#ffb91a", "#0ccf6d", "#0a9d8c"
# On a tile of 96 x 96, whose corners have this radius.
RADIUS, CENTER = 21, 48
RAYS, TIP, VALLEY = 12, 46, 34
# The "V" leans like the one of Vim: its left side is upright, and its right side is at 46 degrees.
LETTER = [
    (18.7, 22), (42.4, 22), (42.4, 29.3), (40.5, 29.3), (40.5, 45.7), (56.5, 29.3), (53.7, 29.3),
    (53.7, 22), (77.3, 22), (77.3, 26.6), (31.4, 74), (24.1, 74), (24.1, 29.3), (18.7, 29.3),
]
LEFT_SIDE = [*LETTER[:5], *LETTER[10:]]
# How much of the tile shows around the "V".
GAP = 2.8
# The colors of the tile and of the shapes. The sun has set where only some keys work, and the "V"
# is gray as well where none does.
LOOKS = {
    "enabled": (TILE, SUN, LIT_SUN, LEFT, RIGHT),
    "partial": (TILE, "#6b7280", "#7d8590", LEFT, RIGHT),
    "disabled": ("#8a8f98", "#b4b9c0", "#c0c5cb", "#f1f5f9", "#dfe3e8"),
}


def shapes(look):
    """The polygons from the back to the front: [(points, color, width of the outline)]."""
    tile, sun, lit_sun, left, right = LOOKS[look]
    at = lambda r, angle: (round(CENTER + r * cos(angle), 1), round(CENTER + r * sin(angle), 1))
    angles = [pi * i / RAYS - pi / 2 for i in range(2 * RAYS)]
    rim = [at(VALLEY if i % 2 else TIP, angle) for i, angle in enumerate(angles)]
    lit = [([(CENTER, CENTER), *rim[i:i + 2]], lit_sun, 0) for i in range(0, 2 * RAYS, 2)]
    # The shapes which touch are on top of each other, so that nothing shows between them.
    return [(rim, sun, 0), *lit, (LETTER, tile, 2 * GAP), (LETTER, right, 0), (LEFT_SIDE, left, 0)]


def paint(draw, look, at, scale):
    for points, color, outline in shapes(look):
        points = [at(x, y) for x, y in points]
        draw.polygon(points, color)
        if outline:
            draw.line(points + points[:2], color, round(outline * scale), "curve")


def png(path, size, look, margin=0):
    big = 16 * size
    k = (big - 2 * margin * 16) / 96
    at = lambda x, y: (margin * 16 + x * k, margin * 16 + y * k)
    image = Image.new("RGBA", (big, big))
    draw = ImageDraw.Draw(image)
    (x, y), (right, bottom) = at(0, 0), at(96, 96)
    draw.rounded_rectangle([x, y, right - 1, bottom - 1], RADIUS * k, LOOKS[look][0])
    paint(draw, look, at, k)
    image.resize((size, size), Image.LANCZOS).save(path, optimize=True)


def svg(path, look):
    polygons = "".join(
        f'<polygon points="{" ".join(f"{x},{y}" for x, y in points)}" fill="{color}"'
        + (f' stroke="{color}" stroke-width="{outline}" stroke-linejoin="round"' if outline else "")
        + "/>"
        for points, color, outline in shapes(look)
    )
    with open(path, "w") as f:
        f.write(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">'
            f'<rect width="96" height="96" rx="{RADIUS}" fill="{LOOKS[look][0]}"/>{polygons}</svg>\n'
        )


if __name__ == "__main__":
    for size, margin in ((16, 0), (48, 0), (128, 16)):
        # The Chrome Web Store wants some room around the largest one.
        png(f"icons/icon{size}.png", size, "enabled", margin)
    svg("icons/icon.svg", "enabled")
    for look in LOOKS:
        svg(f"icons/action_{look}.svg", look)
        for size in (16, 32):
            png(f"icons/action_{look}_{size}.png", size, look)
