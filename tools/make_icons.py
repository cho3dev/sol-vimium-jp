"""Draws the icons of sol-vimium-jp: a "V" under a sun ("sol"). Needs Pillow.

Run it from the repository's root: python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw

TILE, SUN, LIT_SUN, LEFT, RIGHT = "#15171b", "#ff9d0a", "#ffb91a", "#0ccf6d", "#0a9d8c"
# On a tile of 96 x 96, whose corners have this radius.
RADIUS = 21
# The "V" leans like the one of Vim: its left side is upright, and its right side is at 46 degrees.
SHAPES = {
    "sun": [(38, 49.4), (55.8, 31), (76, 31), (82, 15), (60, 26), (50, 4), (40, 26), (18, 15), (24, 31), (38, 31)],
    "lit_sun": [(50, 37), (55.8, 31), (76, 31), (82, 15), (60, 26), (50, 4), (50, 4)],
    "left": [(18, 36), (33, 36), (33, 62), (20, 93), (18, 93)],
    "right": [(75.2, 36), (58.2, 36), (33, 62), (20, 93)],
}
# The colors of the tile and of the shapes. The sun has set where only some keys work, and the "V"
# is gray as well where none does.
LOOKS = {
    "enabled": (TILE, SUN, LIT_SUN, LEFT, RIGHT),
    "partial": (TILE, "#6b7280", "#7d8590", LEFT, RIGHT),
    "disabled": ("#8a8f98", "#c3c7cd", "#d5d8dd", "#f1f5f9", "#dfe3e8"),
}


def png(path, size, look, margin=0):
    tile, *colors = LOOKS[look]
    big = 16 * size
    k = (big - 2 * margin * 16) / 96
    at = lambda v: margin * 16 + v * k
    image = Image.new("RGBA", (big, big))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle([at(0), at(0), at(96) - 1, at(96) - 1], RADIUS * k, tile)
    for points, color in zip(SHAPES.values(), colors):
        draw.polygon([(at(x), at(y)) for x, y in points], color)
    image.resize((size, size), Image.LANCZOS).save(path, optimize=True)


def svg(path, look):
    tile, *colors = LOOKS[look]
    shapes = "".join(
        f'<polygon points="{" ".join(f"{x},{y}" for x, y in points)}" fill="{color}"/>'
        for points, color in zip(SHAPES.values(), colors)
    )
    with open(path, "w") as f:
        f.write(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">'
            f'<rect width="96" height="96" rx="{RADIUS}" fill="{tile}"/>{shapes}</svg>\n'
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
