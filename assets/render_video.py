"""
Renders the TorrentX demo clip from the real captured TUI frames.

    python assets/render_video.py            # writes assets/video-frames/*.png
    ffmpeg ...                               # assembled separately into mp4/gif

Screens come from assets/frames (captured by running the app). The only thing
drawn on top is a cursor, the progress-bar fill and a "demo · time-lapse"
badge, so nothing here pretends to be a live capture.
"""
from __future__ import annotations

import os
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from render import (  # noqa: E402
    ACCENT,
    ACCENT_BRIGHT,
    FONT_MONO,
    FONT_MONO_BOLD,
    FONT_SYMBOL,
    FONT_UI,
    MUTED,
    TEXT,
    add_glow,
    compact_frame,
    draw_terminal,
    split_runs,
    style_line,
    vertical_gradient,
)

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES = os.path.join(HERE, "frames")
OUT = os.path.join(HERE, "video-frames")

W, H = 1920, 1080
FPS = 30
FONT_SIZE = 23
CHROME = 44
PAD = (32, 22)


def load(name: str) -> list[str]:
    with open(os.path.join(FRAMES, f"{name}.txt"), encoding="utf-8") as handle:
        return [line.rstrip() for line in compact_frame(handle.read().rstrip("\n").split("\n"))]


def trim_blank(lines: list[str]) -> list[str]:
    start, end = 0, len(lines)
    while start < end and not lines[start].strip():
        start += 1
    while end > start and not lines[end - 1].strip():
        end -= 1
    return lines[start:end]


def with_typed(splash: list[str], typed: str, cursor: bool) -> list[str]:
    """Put the typed text (and a cursor) into the splash search box."""
    out = list(splash)
    for index, line in enumerate(out):
        if "Type a movie or show name" in line:
            inner = line.index("❯ ")
            tail = line.rindex("│")
            content = "❯ " + typed + ("▌" if cursor else "")
            out[index] = line[:inner] + content.ljust(tail - inner) + line[tail:]
            break
    return out


def render_screen(lines: list[str], title: str) -> Image.Image:
    """One terminal window on its own, sized to content."""
    mono = ImageFont.truetype(FONT_MONO, FONT_SIZE)
    char_w = mono.getlength("M")
    line_h = int(FONT_SIZE * 1.45)
    widest = max((len(line) for line in lines), default=1)
    body_w = int(char_w * widest + PAD[0] * 2)
    body_h = CHROME + PAD[1] * 2 + len(lines) * line_h

    layer = Image.new("RGBA", (body_w, body_h), (0, 0, 0, 0))
    draw_terminal(layer, (0, 0, body_w, body_h), title, lines, FONT_SIZE, chrome=CHROME, padding=PAD)
    return layer


def base_canvas() -> Image.Image:
    canvas = vertical_gradient((W, H), "#0a1618", "#04080a")
    add_glow(canvas, (W // 2, int(H * 0.46)), int(W * 0.42), ACCENT, 0.20)
    return canvas


def draw_progress_row(
    canvas: Image.Image,
    box: tuple[int, int, int, int],
    lines: list[str],
    fraction: float,
) -> None:
    """Redraw the transfer row so the bar and the numbers agree.

    The captured frame is a single instant (1 %), so animating only the bar
    would leave a nearly-full bar next to "1 %". The size, speed and peer count
    are the real captured values; only the completion figure is animated, and
    the window carries a "demo · time-lapse" badge while it does.
    """
    left, top = box[0], box[1]
    mono = ImageFont.truetype(FONT_MONO, FONT_SIZE)
    char_w = mono.getlength("M")
    line_h = int(FONT_SIZE * 1.45)

    row = next((i for i, line in enumerate(lines) if "Downloads (1)" in line), None)
    if row is None:
        return
    item_row = row + 1
    if item_row >= len(lines):
        return
    line = lines[item_row]

    anchor = line.find("2.9 GB")
    if anchor < 0:
        anchor = line.find("GB")
    close = line.rfind("│")
    if anchor < 0 or close < 0:
        return

    y = top + CHROME + PAD[1] + item_row * line_h
    x0 = left + PAD[0] + anchor * char_w
    x1 = left + PAD[0] + close * char_w
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([x0 - 4, y - 2, x1, y + line_h - 4], fill="#080d0f")

    text = f"2.9 GB    5.3 MB/s    34 peers"
    draw.text((x0, y), text, font=mono, fill=TEXT)
    speed_x = x0 + mono.getlength("2.9 GB    ")
    draw.text((speed_x, y), "5.3 MB/s", font=mono, fill=ACCENT)


def draw_bar(
    canvas: Image.Image,
    window_box: tuple[int, int, int, int],
    lines: list[str],
    fraction: float,
) -> None:
    """Paint the progress bar over the ░ run of the downloads row."""
    left, top = window_box[0], window_box[1]
    mono = ImageFont.truetype(FONT_MONO, FONT_SIZE)
    char_w = mono.getlength("M")
    line_h = int(FONT_SIZE * 1.45)
    row = next((i for i, line in enumerate(lines) if "░" in line or "█" in line), None)
    if row is None:
        return
    line = lines[row]
    start = line.find("░")
    if start < 0:
        start = line.find("█")
    end = start
    while end < len(line) and line[end] in "░█":
        end += 1

    x0 = left + PAD[0] + start * char_w
    width = int((end - start) * char_w)
    y = top + CHROME + PAD[1] + row * line_h + int(FONT_SIZE * 0.22)
    bar_h = int(FONT_SIZE * 0.66)

    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle([x0, y, x0 + width, y + bar_h], radius=bar_h // 2, fill="#16222433")
    filled = int(width * max(0.0, min(1.0, fraction)))
    if filled > 3:
        draw.rounded_rectangle([x0, y, x0 + filled, y + bar_h], radius=bar_h // 2, fill=ACCENT)
        draw.rounded_rectangle(
            [x0, y, x0 + filled, y + bar_h // 2 + 1], radius=bar_h // 2, fill=ACCENT_BRIGHT
        )
        # leading highlight
        draw.ellipse([x0 + filled - bar_h // 2, y, x0 + filled, y + bar_h], fill="#b9fff0")

    # The percentage sits at the end of the bar row in the real UI; redraw it
    # so it agrees with the fill instead of showing the captured "1 %".
    close = line.rfind("│")
    if close > end:
        pct_x = left + PAD[0] + (end + 1) * char_w
        pct_y = top + CHROME + PAD[1] + row * line_h
        draw.rectangle(
            [pct_x, pct_y - 2, left + PAD[0] + close * char_w, pct_y + line_h - 4],
            fill="#080d0f",
        )
        draw.text((pct_x + char_w, pct_y), f"{int(fraction * 100)}%", font=mono, fill=ACCENT_BRIGHT)


def badge(canvas: Image.Image, box: tuple[int, int, int, int], label: str) -> None:
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(FONT_UI, 18)
    tw = draw.textlength(label, font=font)
    x = box[2] - tw - 46
    y = box[1] + 9
    draw.rounded_rectangle([x - 14, y - 2, x + tw + 14, y + 28], radius=15, fill="#16211f")
    draw.text((x, y + 1), label, font=font, fill="#7c8f8c")


def end_card() -> Image.Image:
    """Closing brand card."""
    canvas = vertical_gradient((W, H), "#0a1618", "#04080a")
    add_glow(canvas, (W // 2, H // 2), int(W * 0.34), ACCENT, 0.22)
    draw = ImageDraw.Draw(canvas)

    mark_font = ImageFont.truetype(FONT_MONO_BOLD, 96)
    pill_font = ImageFont.truetype(FONT_UI, 34)
    tag_font = ImageFont.truetype(FONT_UI, 30)

    mark = "TORRENTX"
    mark_w = draw.textlength(mark, font=mark_font)
    pill = "npx torrentx"
    pill_w = draw.textlength(pill, font=pill_font)

    gap = 46
    total = mark_w + gap + pill_w + 52
    x = (W - total) / 2
    y = H / 2 - 92

    draw.text((x, y), mark, font=mark_font, fill=ACCENT_BRIGHT)
    px = x + mark_w + gap
    draw.rounded_rectangle([px, y + 20, px + pill_w + 52, y + 92], radius=36, outline="#2b3d3c", width=3)
    draw.text((px + 26, y + 36), pill, font=pill_font, fill=TEXT)

    tagline = "type a name · pick the film · pick a copy · it downloads"
    tw = draw.textlength(tagline, font=tag_font)
    draw.text(((W - tw) / 2, y + 150), tagline, font=tag_font, fill="#66766f")
    return canvas


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    splash = trim_blank(load("01-splash"))
    titles = trim_blank(load("02-titles"))
    releases = trim_blank(load("03-releases"))
    good = trim_blank(load("04-good"))
    download = trim_blank(load("06-download-1")) if os.path.exists(os.path.join(FRAMES, "06-download-1.txt")) else trim_blank(load("06-download-3"))

    screens = {
        "splash": render_screen(splash, "~"),
        "splash1": render_screen(with_typed(splash, "d", True), "~"),
        "splash2": render_screen(with_typed(splash, "du", True), "~"),
        "splash3": render_screen(with_typed(splash, "dun", True), "~"),
        "splash4": render_screen(with_typed(splash, "dune", True), "~"),
        "splash4b": render_screen(with_typed(splash, "dune", False), "~"),
        "titles": render_screen(titles, "~"),
        "releases": render_screen(releases, "~"),
        "good": render_screen(good, "~"),
        "download": render_screen(download, "~"),
    }

    base = base_canvas()

    def place(screen: Image.Image) -> tuple[int, int]:
        return ((W - screen.width) // 2, (H - screen.height) // 2 - 26)

    timeline: list[tuple[str, int, dict]] = []
    # (screen key, frames, extras)
    timeline += [("splash", 26, {})]
    timeline += [("splash1", 7, {})]
    timeline += [("splash2", 7, {})]
    timeline += [("splash3", 7, {})]
    timeline += [("splash4", 10, {})]
    timeline += [("splash4b", 14, {})]
    timeline += [("titles", 54, {})]
    timeline += [("releases", 40, {})]
    timeline += [("good", 46, {})]
    timeline += [("download", 96, {"progress": True})]

    index = 0
    total = sum(count for _, count, _ in timeline)
    print(f"rendering {total} frames…")

    for key, count, extras in timeline:
        screen = screens[key]
        pos = place(screen)
        box = (pos[0], pos[1], pos[0] + screen.width, pos[1] + screen.height)
        for step in range(count):
            canvas = base.copy()
            canvas.paste(screen, pos, screen)
            if extras.get("progress"):
                fraction = min(1.0, (index / max(1, total - 1)) ** 1.05)
                draw_bar(canvas, box, download, fraction)
                draw_progress_row(canvas, box, download, fraction)
                badge(canvas, box, "demo · time-lapse")
            canvas.convert("RGB").save(
                os.path.join(OUT, f"frame-{index:05d}.png"), "PNG", compress_level=1
            )
            index += 1

    print(f"wrote {index} frames to {OUT}")

    # Closing brand card, faded in.
    card = end_card()
    for step in range(66):
        alpha = min(1.0, step / 14)
        canvas = Image.blend(base, card, alpha)
        canvas.convert("RGB").save(
            os.path.join(OUT, f"frame-{index:05d}.png"), "PNG", compress_level=1
        )
        index += 1
    print(f"total {index} frames")


if __name__ == "__main__":
    main()
