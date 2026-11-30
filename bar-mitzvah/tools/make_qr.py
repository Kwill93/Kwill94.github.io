#!/usr/bin/env python3
"""Generate print-ready QR codes for the invitation.

The QR opens the site, signs the guest in with the passcode, and jumps
straight to the RSVP form.

    pip install "qrcode[pil]"
    python3 tools/make_qr.py https://kwill93.github.io/Kwill94.github.io/bar-mitzvah/ YOURCODE

Writes to print/ (git-ignored: the files contain the passcode, and this
repo is public):

    qr-cyan-on-black.svg / .pdf / .png   matches the invitation (#7CF3EE on black)
    qr-black-on-white.svg / .pdf / .png  universal fallback
    qr-link.txt                          the exact URL encoded

SVG/PDF are vector, so they print sharp at any size. Print at least
0.9 in (23 mm) wide, keep the dark margin around the code, and scan a
printed proof with an iPhone and an Android phone before the full run.
"""
import sys
from pathlib import Path
from urllib.parse import quote

import qrcode
from PIL import Image, ImageColor

if len(sys.argv) != 3:
    sys.exit(__doc__)

base, code = sys.argv[1].rstrip("/") + "/", sys.argv[2]
url = f"{base}?code={quote(code.upper())}#rsvp"
out = Path(__file__).resolve().parent.parent / "print"
out.mkdir(exist_ok=True)

# Level Q tolerates ~25% damage: good margin for ink spread on dark stock.
qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_Q, border=4)
qr.add_data(url)
qr.make(fit=True)
matrix = qr.get_matrix()  # includes the 4-module quiet zone
n = len(matrix)


def svg(fg, bg):
    # One <path> of unit squares; crispEdges avoids hairline gaps.
    d = "".join(f"M{x},{y}h1v1h-1z" for y, row in enumerate(matrix) for x, on in enumerate(row) if on)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" width="2in" height="2in" '
            f'shape-rendering="crispEdges"><rect width="{n}" height="{n}" fill="{bg}"/>'
            f'<path d="{d}" fill="{fg}"/></svg>\n')


def raster(fg, bg, px=2400):
    scale = px // n
    fg, bg = ImageColor.getrgb(fg), ImageColor.getrgb(bg)
    im = Image.new("RGB", (n, n), bg)
    im.putdata([fg if on else bg for row in matrix for on in row])
    return im.resize((n * scale, n * scale), Image.NEAREST)


for name, fg, bg in [("qr-cyan-on-black", "#7CF3EE", "#000000"),
                     ("qr-black-on-white", "#000000", "#FFFFFF")]:
    (out / f"{name}.svg").write_text(svg(fg, bg))
    im = raster(fg, bg)
    im.save(out / f"{name}.png", dpi=(1200, 1200))
    im.save(out / f"{name}.pdf", resolution=1200)  # 2 in square at 1200 dpi

(out / "qr-link.txt").write_text(url + "\n")
print(f"QR encodes: {url}  ({n - 8}x{n - 8} modules, level Q)")
print(f"Files in {out}")
