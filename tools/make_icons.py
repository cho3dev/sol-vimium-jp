"""Draws the icons of sol-vimium-jp: a "V" in front of the sun ("sol"). Needs Pillow.

Run it from the repository's root: python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw

# In a square of 96 x 96. The "V" leans like the one of Vim: its left side is upright, and its right
# side is at 46 degrees.
CENTER, SUN_RADIUS = 48, 36
LETTER = [
    (5.5, 10.2), (39.8, 10.2), (39.8, 20.8), (37.2, 20.8), (37.2, 44.7), (60.3, 20.8), (56.3, 20.8),
    (56.3, 10.2), (90.5, 10.2), (90.5, 16.9), (23.9, 85.8), (13.2, 85.8), (13.2, 20.8), (5.5, 20.8),
]
LEFT_SIDE = [*LETTER[:5], *LETTER[10:]]
# How wide the edge around the "V" is.
EDGE = 4.5
# The colors of the sun, and of the left side, the right side and the edge of the "V". The sun has set
# where only some keys work, and the "V" is gray as well where none does.
LOOKS = {
    "enabled": ("#ffb020", "#0ccf6d", "#0a9d8c", "#15171b"),
    "partial": ("#a9afb8", "#0ccf6d", "#0a9d8c", "#15171b"),
    "disabled": ("#c9cdd3", "#b4b9c0", "#9ba1aa", "#646a73"),
}


def paint(draw, look, at, scale):
    sun, left, right, edge = LOOKS[look]
    (x, y), r = at(CENTER, CENTER), SUN_RADIUS * scale
    draw.ellipse([x - r, y - r, x + r, y + r], sun)
    # The left side is on top of the whole letter, so that nothing shows between the two sides.
    letter = [at(x, y) for x, y in LETTER]
    draw.line(letter + letter[:2], edge, round(2 * EDGE * scale), "curve")
    draw.polygon(letter, right)
    draw.polygon([at(x, y) for x, y in LEFT_SIDE], left)


def png(path, size, look, margin=0):
    big = 16 * size
    k = (big - 2 * margin * 16) / 96
    image = Image.new("RGBA", (big, big))
    paint(ImageDraw.Draw(image), look, lambda x, y: (margin * 16 + x * k, margin * 16 + y * k), k)
    image.resize((size, size), Image.LANCZOS).save(path, optimize=True)


def svg(path, look):
    sun, left, right, edge = LOOKS[look]
    points = lambda shape: " ".join(f"{x},{y}" for x, y in shape)
    with open(path, "w") as f:
        f.write(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">'
            f'<circle cx="{CENTER}" cy="{CENTER}" r="{SUN_RADIUS}" fill="{sun}"/>'
            f'<polygon points="{points(LETTER)}" fill="{edge}" stroke="{edge}" '
            f'stroke-width="{2 * EDGE}" stroke-linejoin="round"/>'
            f'<polygon points="{points(LETTER)}" fill="{right}"/>'
            f'<polygon points="{points(LEFT_SIDE)}" fill="{left}"/></svg>\n'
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
