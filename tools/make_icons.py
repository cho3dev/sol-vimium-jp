"""Draws the icons of sol-vimium-jp: a prompt whose cursor is a sun ("sol"). Needs Pillow.

Run it from the repository's root: python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw

WHITE, SUN = "#f1f5f9", "#ff9f1c"
# The colors of the tile, of the prompt and of the sun, and whether the sun is only a ring.
LOOKS = {
    "enabled": ("#22335e", WHITE, SUN, False),
    "partial": ("#22335e", WHITE, SUN, True),
    "disabled": ("#8a8f98", WHITE, "#d5d8dd", False),
}
# On a tile of 96 x 96.
RADIUS, PROMPT, WIDTH, CENTER, SUN_RADIUS, RING = 21, [(23, 27), (43, 48), (23, 69)], 11, (66, 58), 16, 8


def png(path, size, look, margin=0):
    tile, prompt, sun, is_ring = LOOKS[look]
    big = 16 * size
    k = (big - 2 * margin * 16) / 96
    at = lambda v: margin * 16 + v * k
    image = Image.new("RGBA", (big, big))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle([at(0), at(0), at(96) - 1, at(96) - 1], RADIUS * k, tile)
    draw.line([(at(x), at(y)) for x, y in PROMPT], prompt, round(WIDTH * k), "curve")
    for x, y in (PROMPT[0], PROMPT[-1]):
        r = WIDTH / 2
        draw.ellipse([at(x - r), at(y - r), at(x + r), at(y + r)], prompt)
    (x, y), r = CENTER, SUN_RADIUS
    draw.ellipse([at(x - r), at(y - r), at(x + r), at(y + r)], sun)
    if is_ring:
        r -= RING
        draw.ellipse([at(x - r), at(y - r), at(x + r), at(y + r)], tile)
    image.resize((size, size), Image.LANCZOS).save(path, optimize=True)


def svg(path, look, margin=0):
    tile, prompt, sun, is_ring = LOOKS[look]
    size, (x, y) = 96 + 2 * margin, CENTER
    circle = (
        f'<circle cx="{x}" cy="{y}" r="{SUN_RADIUS - RING / 2}" fill="none" stroke="{sun}" stroke-width="{RING}"/>'
        if is_ring else f'<circle cx="{x}" cy="{y}" r="{SUN_RADIUS}" fill="{sun}"/>'
    )
    points = " ".join(f"{a},{b}" for a, b in PROMPT)
    with open(path, "w") as f:
        f.write(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-margin} {-margin} {size} {size}">'
            f'<rect width="96" height="96" rx="{RADIUS}" fill="{tile}"/>'
            f'<polyline points="{points}" fill="none" stroke="{prompt}" stroke-width="{WIDTH}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>{circle}</svg>\n'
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
