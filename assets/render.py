"""
Renders TorrentX's real TUI output as marketing stills and an animated clip.

Everything drawn here comes from frames captured by running the actual app
(scripts/capture-frames.tsx and scripts/capture-download.tsx); this script only
paints them — it never invents terminal content.

    python assets/render.py stills
"""
from __future__ import annotations

import os
import re
import sys
from dataclasses import dataclass
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES = os.path.join(HERE, "frames")
OUT = HERE

# ---- palette, taken from src/ui/tui-theme.ts -------------------------------
ACCENT = "#42d3b5"
ACCENT_BRIGHT = "#84f1d9"
TEXT = "#f2f5f4"
MUTED = "#7f8b88"
RULE = "#45514e"
GOOD = "#8bd49c"
WARN = "#f4c76b"
BAD = "#f07f86"
BLUE = "#79b8ff"

SOURCE_COLOURS = {
    "LIME": "#c3e88d",
    "TPB": BLUE,
    "T-IO": ACCENT_BRIGHT,
    "YTS": GOOD,
    "NYAA": ACCENT_BRIGHT,
    "CSV": "#8be9c4",
    "DHT": "#e0a458",
    "EZTV": WARN,
    "SP": ACCENT,
    "TGX": "#4ecdc4",
    "FMHY": MUTED,
}

FONT_MONO = r"C:\Windows\Fonts\consola.ttf"
FONT_MONO_BOLD = r"C:\Windows\Fonts\consolab.ttf"
FONT_SYMBOL = r"C:\Windows\Fonts\seguisym.ttf"
FONT_UI = r"C:\Windows\Fonts\seguisb.ttf"


@dataclass
class Span:
    text: str
    colour: str
    bold: bool = False


# ---- styling rules ---------------------------------------------------------
RULES: list[tuple[re.Pattern[str], str, bool]] = [
    (re.compile(r"TORRENTX"), ACCENT_BRIGHT, True),
    (re.compile(r"[─═]+"), RULE, False),
    (re.compile(r"[╭╮╰╯│║▌]"), RULE, False),
    (re.compile(r"❯"), ACCENT, True),
    (re.compile(r"★"), ACCENT_BRIGHT, True),
    (re.compile(r"✓"), GOOD, True),
    (re.compile(r"↓(?=\s)"), ACCENT, True),
    (re.compile(r"≡"), MUTED, False),
    (re.compile(r"\b(?:BEST|GOOD|SMALL|ALL)\b"), TEXT, True),
    (re.compile(r"\b\d+(?:\.\d+)?\s*(?:MB|GB|KB)/s\b"), ACCENT, True),
    (re.compile(r"\b\d+\s+peers?\b"), MUTED, False),
    (re.compile(r"\b\d{1,2}m\d{2}s\b"), MUTED, False),
    (re.compile(r"\b(?:4K|2160p|1080p|1080i|720p|480p)\b"), TEXT, False),
    (re.compile(r"\b\d[\d,]*\s+seeds\b"), GOOD, True),
    (re.compile(r"\b\d{1,3}%\b"), ACCENT_BRIGHT, True),
    (re.compile(r"[░]+"), "#22302e", False),
    (re.compile(r"[█]+"), ACCENT, False),
    (re.compile(r"\b(?:sharpest|most seeds|smallest)\b"), MUTED, False),
    (re.compile(r"\b(?:Downloads|Which one\?|Popular|Season \d+|All seasons)\b"), TEXT, True),
    (re.compile(r"\bsee all\b"), MUTED, False),
]
for _tag, _colour in SOURCE_COLOURS.items():
    RULES.append((re.compile(rf"\b{re.escape(_tag)}\b"), _colour, False))
RULES.append((re.compile(r"\b\d+ releases?\b"), MUTED, False))
RULES.append((re.compile(r"\b(?:searching|enter to open|looking up…)\b"), MUTED, False))
RULES.append((re.compile(r"[↑↓]{1,2}\s*(?=choose|move|pick)"), ACCENT, True))


def style_line(line: str) -> list[Span]:
    spans: list[Span] = []
    index = 0
    while index < len(line):
        best: tuple[int, int, str, bool] | None = None
        for pattern, colour, bold in RULES:
            match = pattern.search(line, index)
            if not match or match.end() == match.start():
                continue
            if best is None or match.start() < best[0]:
                best = (match.start(), match.end(), colour, bold)
        if best is None:
            spans.append(Span(line[index:], TEXT))
            break
        start, end, colour, bold = best
        if start > index:
            spans.append(Span(line[index:start], TEXT))
        spans.append(Span(line[start:end], colour, bold))
        index = end
    return spans


# ---- fonts with automatic fallback ----------------------------------------
@lru_cache(maxsize=512)
def _signature(path: str, ch: str) -> str:
    font = ImageFont.truetype(path, 40)
    image = Image.new("L", (90, 90), 0)
    ImageDraw.Draw(image).text((12, 12), ch, font=font, fill=255)
    return image.tobytes().hex()


@lru_cache(maxsize=2048)
def mono_has(ch: str) -> bool:
    """True when Consolas really draws `ch` (a .notdef box is not coverage)."""
    if ch in " \t":
        return True
    return _signature(FONT_MONO, ch) != _signature(FONT_MONO, "\ue000")


def split_runs(text: str) -> list[tuple[bool, str]]:
    """Group a string into (uses_symbol_font, chunk) runs."""
    runs: list[tuple[bool, str]] = []
    for ch in text:
        symbol = not mono_has(ch)
        if runs and runs[-1][0] == symbol:
            runs[-1] = (symbol, runs[-1][1] + ch)
        else:
            runs.append((symbol, ch))
    return runs


# ---- drawing helpers -------------------------------------------------------
def vertical_gradient(size: tuple[int, int], top: str, bottom: str) -> Image.Image:
    width, height = size
    top_rgb = tuple(int(top[i : i + 2], 16) for i in (1, 3, 5))
    bottom_rgb = tuple(int(bottom[i : i + 2], 16) for i in (1, 3, 5))
    strip = Image.new("RGB", (1, height))
    for y in range(height):
        t = y / max(1, height - 1)
        strip.putpixel(
            (0, y),
            tuple(int(top_rgb[c] + (bottom_rgb[c] - top_rgb[c]) * t) for c in range(3)),
        )
    return strip.resize((width, height), Image.BILINEAR)


def add_glow(canvas: Image.Image, centre: tuple[int, int], radius: int, colour: str, strength: float) -> None:
    layer = Image.new("RGB", canvas.size, "#000000")
    draw = ImageDraw.Draw(layer)
    rgb = tuple(int(colour[i : i + 2], 16) for i in (1, 3, 5))
    steps = 30
    for step in range(steps, 0, -1):
        r = int(radius * step / steps)
        alpha = int(255 * strength * (1 - step / steps) ** 1.7)
        draw.ellipse(
            [centre[0] - r, centre[1] - int(r * 0.6), centre[0] + r, centre[1] + int(r * 0.6)],
            fill=tuple(int(c * alpha / 255) for c in rgb),
        )
    layer = layer.filter(ImageFilter.GaussianBlur(max(8, radius // 6)))
    canvas.paste(ImageChops.add(canvas, layer))


def rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=255)
    return mask


BLANK_INTERIOR = re.compile(r"^ │\s*│\s*$")


def compact_frame(lines: list[str]) -> list[str]:
    """Collapse runs of empty interior rows inside a box.

    The TUI renders its results box at a fixed height, which leaves a block of
    blank rows under four short rows. Collapsing those runs changes only the
    box's height — every character of real content is kept.
    """
    out: list[str] = []
    blank_run = 0
    for line in lines:
        if BLANK_INTERIOR.match(line):
            blank_run += 1
            if blank_run > 1:
                continue
        else:
            blank_run = 0
        out.append(line)
    return out


def draw_terminal(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    title: str,
    lines: list[str],
    font_size: int,
    radius: int = 20,
    chrome: int = 52,
    padding: tuple[int, int] = (40, 26),
) -> None:
    left, top, right, bottom = box
    width, height = right - left, bottom - top

    shadow = Image.new("RGBA", (width + 140, height + 140), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [70, 80, width + 70, height + 80], radius=radius + 10, fill=(0, 0, 0, 180)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(38))
    canvas.paste(shadow, (left - 70, top - 70), shadow)

    body = Image.new("RGB", (width, height), "#080d0f")
    draw = ImageDraw.Draw(body)

    draw.rounded_rectangle([0, 0, width - 1, chrome], radius=radius, fill="#101a1c")
    draw.rectangle([0, chrome - radius, width, chrome], fill="#101a1c")
    draw.line([(0, chrome), (width, chrome)], fill="#1e2c2e", width=2)
    for index, colour in enumerate(("#ff5f57", "#febc2e", "#28c840")):
        cx = 32 + index * 28
        draw.ellipse([cx - 8, chrome // 2 - 8, cx + 8, chrome // 2 + 8], fill=colour)
    ui = ImageFont.truetype(FONT_UI, 21)
    label = f"torrentx — {title}"
    draw.text(((width - draw.textlength(label, font=ui)) / 2, chrome / 2 - 13), label, font=ui, fill="#6d7d7b")

    mono = ImageFont.truetype(FONT_MONO, font_size)
    mono_bold = ImageFont.truetype(FONT_MONO_BOLD, font_size)
    symbol = ImageFont.truetype(FONT_SYMBOL, int(font_size * 1.02))
    char_w = mono.getlength("M")
    line_h = int(font_size * 1.45)
    x0, y0 = padding[0], chrome + padding[1]

    for row, line in enumerate(lines):
        y = y0 + row * line_h
        if y + line_h > height:
            break
        x = x0
        for span in style_line(line):
            primary = mono_bold if span.bold else mono
            for is_symbol, chunk in split_runs(span.text):
                font = symbol if is_symbol else primary
                draw.text((x, y), chunk, font=font, fill=span.colour)
                x += char_w * len(chunk)

    # Stitch the box borders: a terminal's vertical bar fills its whole cell, so
    # with generous line spacing the glyphs leave gaps. Drawing a segment per
    # row makes them continuous at any line height.
    border = ImageDraw.Draw(body)
    for row, line in enumerate(lines):
        y = y0 + row * line_h
        if y + line_h > height:
            break
        for column, ch in enumerate(line):
            if ch in "│║":
                bx = int(x0 + column * char_w + char_w * 0.34)
                border.rectangle([bx, y, bx + 1, y + line_h], fill=RULE)

    mask = rounded_mask((width, height), radius)
    canvas.paste(body, (left, top), mask)

    edge = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    ImageDraw.Draw(edge).rounded_rectangle(
        [0, 0, width - 1, height - 1], radius=radius, outline=(255, 255, 255, 30), width=2
    )
    canvas.paste(edge, (left, top), edge)


def brand_line(canvas: Image.Image, centre_x: int, y: int, subtitle: str) -> None:
    """Wordmark + tagline under the window."""
    draw = ImageDraw.Draw(canvas)
    mark_font = ImageFont.truetype(FONT_MONO_BOLD, 44)
    tag_font = ImageFont.truetype(FONT_UI, 26)

    mark = "TORRENTX"
    pill = "npx torrentx"
    mark_w = draw.textlength(mark, font=mark_font)
    pill_w = draw.textlength(pill, font=tag_font)
    gap = 34
    total = mark_w + gap + pill_w + 44
    x = centre_x - total / 2

    draw.text((x, y), mark, font=mark_font, fill=ACCENT_BRIGHT)
    px = x + mark_w + gap
    draw.rounded_rectangle([px, y + 6, px + pill_w + 40, y + 52], radius=23, outline="#2b3d3c", width=2)
    draw.text((px + 20, y + 14), pill, font=tag_font, fill=TEXT)

    sub_w = draw.textlength(subtitle, font=tag_font)
    draw.text((centre_x - sub_w / 2, y + 74), subtitle, font=tag_font, fill="#5f6f6d")


def load_frame(name: str) -> list[str]:
    with open(os.path.join(FRAMES, f"{name}.txt"), encoding="utf-8") as handle:
        lines = compact_frame(handle.read().rstrip("\n").split("\n"))
    # Trailing spaces only pad the terminal's width; dropping them lets the
    # window hug the content instead of showing a band of empty cells.
    return [line.rstrip() for line in lines]


def make_still(
    name: str,
    frame: str,
    title: str,
    subtitle: str,
    size: tuple[int, int] = (2400, 1350),
    font_size: int = 30,
) -> str:
    canvas = vertical_gradient(size, "#0a1618", "#04080a")
    add_glow(canvas, (size[0] // 2, int(size[1] * 0.44)), int(size[0] * 0.44), ACCENT, 0.20)

    lines = load_frame(frame)
    chrome, pad = 52, (40, 26)
    line_h = int(font_size * 1.45)
    mono = ImageFont.truetype(FONT_MONO, font_size)
    char_w = mono.getlength("M")
    widest = max(len(line) for line in lines)

    body_w = int(char_w * widest + pad[0] * 2)
    body_h = chrome + pad[1] * 2 + len(lines) * line_h
    max_w = size[0] - 260
    if body_w > max_w:
        body_w = max_w

    # Centre the window + brand lockup as one block.
    brand_h = 150
    group_h = body_h + 46 + brand_h
    top = max(60, (size[1] - group_h) // 2)
    left = (size[0] - body_w) // 2
    box = (left, top, left + body_w, top + body_h)

    draw_terminal(canvas, box, title, lines, font_size, chrome=chrome, padding=pad)
    brand_line(canvas, size[0] // 2, box[3] + 46, subtitle)

    path = os.path.join(OUT, f"{name}.png")
    canvas.save(path, "PNG", optimize=True)
    print(f"wrote {path}  {size[0]}x{size[1]}")
    return path


def main() -> None:
    what = sys.argv[1] if len(sys.argv) > 1 else "stills"
    if what != "stills":
        print("video is rendered by assets/render_video.py")
        return
    make_still(
        "shot-hero", "04-good", "~",
        "type a name · pick the film · pick a copy · it downloads",
    )
    make_still(
        "shot-titles", "02-titles", "~",
        "“dune” resolves to the exact film before a single source is queried",
    )
    make_still(
        "shot-downloads", "06-download-3", "~",
        "a real transfer, mid-flight: 5.3 MB/s across 34 peers",
    )
    make_still(
        "shot-browse", "05-browse", "~",
        "press enter on an empty box to browse what people are actually watching",
    )


if __name__ == "__main__":
    main()
