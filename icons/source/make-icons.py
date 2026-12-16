"""Draws Lingon's icon and writes icons/icon{16,32,48,128}.png.

Run from the project root: python3 icons/source/make-icons.py
Needs rsvg-convert (brew install librsvg). The SVGs are kept next to this
script. 128 and 48 use the 96-unit drawing (128 with Chrome's 16 px padding);
The background is transparent. 16 and 32 use a separate drawing on the 16-pixel grid so lines stay sharp.
"""
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
# Sage, the lingonberry leaf: muted, and at least 3:1 against white, light
# toolbars, dark toolbars and the dark extensions page. No tile behind it.
W = "#6f8f72"

def big():
    # 96x96, traced from the sketch: 文 resting on a long line, a short line
    # to its left at the height of its legs. 文 is drawn 15% larger than the
    # sketch so the store icon has presence next to other extensions.
    return f'''<g fill="none" stroke="{W}" stroke-width="5.6" stroke-linecap="round" stroke-linejoin="round">
<path d="M47.4 17.5 L50.9 24.4"/>
<path d="M34.8 38.2 H69.2"/>
<path d="M62.4 44 C59 55.4 49.7 63.5 37 68.1"/>
<path d="M41.6 46.2 C46.2 56.6 54.3 63.5 65.8 68.1"/>
<path d="M16.5 58 H27"/>
<path d="M16 78 H81"/></g>'''

def small():
    # The 16-pixel grid: every line on a whole pixel row.
    return f'''<g fill="none" stroke="{W}" stroke-width="1.1" stroke-linecap="round">
<path d="M8.5 2.5 V3.5"/>
<path d="M5.6 5.5 H11.9"/>
<path d="M10.6 6.2 C10.1 8.3 8.7 9.8 6.2 10.8"/>
<path d="M7.1 6.6 C7.7 8.5 8.9 9.9 11.4 10.8"/></g>
<path d="M2.5 9.5 H4.5" stroke="{W}" stroke-width="1" stroke-linecap="round"/>
<path d="M2.5 13.5 H13.5" stroke="{W}" stroke-width="1" stroke-linecap="round"/>'''

def write(size, body, grid, pad):
    s = (size - 2 * pad) / grid
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">
<g transform="translate({pad} {pad}) scale({s})">{body}</g></svg>'''
    (HERE / f"icon{size}.svg").write_text(svg)
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), str(HERE / f"icon{size}.svg"), "-o", str(HERE.parent / f"icon{size}.png")], check=True)

write(128, big(), 96, 16); write(48, big(), 96, 1); write(32, small(), 16, 0); write(16, small(), 16, 0)
