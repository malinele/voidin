"""
VoidIn — generate icon assets (16/48/128 PNGs).

Design: dark charcoal rounded square with a lime-green ring + filled void dot
matching the popup UI accent (`#c1f148`).
"""

from PIL import Image, ImageDraw, ImageFilter
import os
import math

BG = (15, 15, 16, 255)        # #0f0f10
PANEL = (35, 35, 39, 255)     # #232327
ACCENT = (193, 241, 72, 255)  # #c1f148


def rounded_square(size, radius):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=BG)
    return img


def draw_void(draw, size):
    # Outer ring (the "void" circle)
    cx = cy = size / 2
    pad = size * 0.22
    ring_w = max(2, int(size * 0.08))
    bbox = (pad, pad, size - pad, size - pad)
    draw.ellipse(bbox, outline=ACCENT, width=ring_w)

    # Inner filled dot
    inner_r = size * 0.13
    draw.ellipse(
        (cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r),
        fill=ACCENT,
    )


def render(size, radius_frac=0.22):
    img = rounded_square(size, max(2, int(size * radius_frac)))
    draw = ImageDraw.Draw(img)
    draw_void(draw, size)
    return img


def main(out_dir):
    for s in (16, 48, 128):
        img = render(s)
        path = os.path.join(out_dir, f"icon{s}.png")
        img.save(path, "PNG", optimize=True)
        print(f"wrote {path} ({s}x{s})")


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    main(here)