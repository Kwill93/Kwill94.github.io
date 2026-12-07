#!/usr/bin/env python3
"""Copy the site into OUT_DIR with every Shopify CDN image downloaded into images/.

For hosts that block remote images (e.g. a private claude.ai preview).
Usage: python3 tools/bundle_offline.py OUT_DIR
"""
import hashlib, re, shutil, sys, urllib.request
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent
FILES = ["index.html", "shop.html", "admin.html", "assets/site.css", "assets/site.js", "data/catalog.js"]
URL = re.compile(r"https://cdn\.shopify\.com/s/files/1/1159/2972/[^\"'`\s?)]+(?:\?[^\"'`\s)]*)?")


def main(out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    (out / "images").mkdir(parents=True)
    texts = {f: (SRC / f).read_text() for f in FILES}
    names, seen = {}, set()
    for t in texts.values():
        for m in URL.finditer(t):
            base = m.group(0).split("?")[0]
            if base in names:
                continue
            fname = base.rsplit("/", 1)[-1]
            if fname in seen:
                fname = hashlib.md5(base.encode()).hexdigest()[:6] + "-" + fname
            seen.add(fname)
            width = "" if "logo" in fname else "?width=1400" if any(k in fname for k in ("wall2", "LLL_8704", "OmegaSolid")) else "?width=700"
            req = urllib.request.Request(base + width, headers={"User-Agent": "bundle-offline"})
            (out / "images" / fname).write_bytes(urllib.request.urlopen(req).read())
            names[base] = "images/" + fname
    for f, t in texts.items():
        t = URL.sub(lambda m: names[m.group(0).split("?")[0]], t)
        dest = out / f
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(t)
    size = sum(p.stat().st_size for p in (out / "images").iterdir())
    print(f"{len(names)} images ({size/1e6:.1f} MB) -> {out}")


if __name__ == "__main__":
    main(sys.argv[1])
