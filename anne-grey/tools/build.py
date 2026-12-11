#!/usr/bin/env python3
"""Build the Anne-Grey concept pages: wraps each src/<page>.html body in the shared
head, header, footer and script. Run from anywhere: python3 anne-grey/tools/build.py"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# file, nav label, page title
PAGES = [
    ("index.html", None, "Anne-Grey Flowers | Garden-Inspired Luxury Wedding Florals · Indiana"),
    ("weddings.html", "Weddings", "Weddings | Anne-Grey Flowers"),
    ("collections.html", "Collections", "Collections | Anne-Grey Flowers"),
    ("editorials.html", "Editorials", "Editorials | Anne-Grey Flowers"),
    ("experience.html", "Experience", "The Experience | Anne-Grey Flowers"),
    ("designer.html", "The Designer", "The Designer | Anne-Grey Flowers"),
    ("inquire.html", "Inquire", "Inquire | Anne-Grey Flowers"),
]
LEFT = PAGES[1:4]
RIGHT = PAGES[4:]

HEAD = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{title}</title>
<meta name="description" content="Anne-Grey Flowers is a luxury floral design house creating garden-inspired wedding florals across Indiana and nationwide.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;1,300;1,400&family=Jost:wght@300;400;500&display=swap" rel="stylesheet">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%236a0e15'/%3E%3Ctext x='16' y='22' text-anchor='middle' font-family='Garamond,Georgia' font-size='15' fill='%23f3e9e0'%3EAG%3C/text%3E%3C/svg%3E">
<link rel="stylesheet" href="assets/site.css">
</head>
<body>
"""


def link(page, current):
    f, label, _ = page
    cur = ' aria-current="page"' if f == current else ""
    return f'<a href="{f}"{cur}>{label}</a>'


def header(current):
    left = "".join(link(p, current) for p in LEFT)
    right = "".join(link(p, current) for p in RIGHT)
    return f"""<header class="hdr" id="hdr"><div class="wrap">
  <nav class="nav" id="nav" aria-label="Main">
    <div class="nav-l">{left}</div>
    <a class="logo" href="index.html" aria-label="Anne-Grey Flowers home">ANNE-GREY<small>FLOWERS</small></a>
    <div class="nav-r">{right}</div>
  </nav>
  <a class="logo logo-m" href="index.html" aria-label="Anne-Grey Flowers home">ANNE-GREY<small>FLOWERS</small></a>
  <button class="menu" id="menuBtn" aria-label="Open menu" aria-controls="nav" aria-expanded="false"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M3 9h18M3 15h18"/></svg></button>
</div></header>
"""


def footer():
    links = "".join(f'<a href="{f}">{label or "Home"}</a>' for f, label, _ in PAGES)
    return f"""<footer>
  <div class="wrap">
    <p class="foot-mast">Anne&#8209;Grey</p>
    <nav class="foot-links" aria-label="Pages">{links}</nav>
    <div class="foot-row">
      <span>The art of the garden</span>
      <nav><a href="https://instagram.com/annegreyflowers" target="_blank" rel="noopener">Instagram</a><a href="https://pinterest.com/annegreyflowers" target="_blank" rel="noopener">Pinterest</a><a href="mailto:patti@annegreyflowers.com">Email</a></nav>
      <span>Northeast Indiana · Nationwide</span>
    </div>
    <small>© Anne-Grey Flowers · Photography by Tessa Robbins, Stacey Harting, Anna Clark &amp; Katlyn Marie</small>
  </div>
</footer>
<script src="assets/site.js"></script>
</body>
</html>
"""


def main():
    for f, _, title in PAGES:
        body = (ROOT / "src" / f).read_text()
        (ROOT / f).write_text(HEAD.format(title=title) + header(f) + "\n" + body.strip() + "\n\n" + footer())
        print("built", f)


if __name__ == "__main__":
    main()
