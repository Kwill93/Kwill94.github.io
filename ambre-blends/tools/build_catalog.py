#!/usr/bin/env python3
"""Build data/catalog.js from the live Shopify feed (ambreblends.com/products.json).

Groups Shopify's one-size-per-listing products (e.g. "Ambre Mist - Small" and
"Ambre Mist - Large") into one product with size variants, keeping every real
SKU and price. Usage: python3 tools/build_catalog.py [products.json]
"""
import json, re, sys, urllib.request
from pathlib import Path

SCENTS = ["Omega", "Alpha", "Ahnu", "Invoke", "Solace", "Unmasque", "Ambre"]
# (type key, display name, title pattern, size labels in display order)
TYPES = [
    ("oil", "Pure Oil Essence", r"Pure Oil Essence", {"Sample": "Sample vial", "Pump": "Pump bottle", "Refill": "Refill · 30 ml"}),
    ("solid", "Natural Solid Essence", r"Solid Essence", {"": "Jar"}),
    ("mist", "Essence Mist", r"\bMist\b", {"Small": "Small · 2 oz", "Large": "Large · 6 oz"}),
    ("cream", "Body Cream", r"Body Cream", {"Small": "Travel · 2 oz", "Large": "Large jar"}),
    ("deodorant", "Natural Deodorant", r"Natural Deodorant", {"Set": "Refillable case · 1.75 oz", "REFILL": "Refill · 1.75 oz"}),
    ("tonic", "Skin Tonic", r"Skin Tonic", {"Sample": "Sample", "1oz": "1 oz", "4oz": "4 oz"}),
    ("renewal", "Skin Renewal Set", r"Skin Renewal Set", {"Sample": "Sample set", "Small": "Small set", "Large": "Large set"}),
    ("beard", "Beard & Face Oil", r"Beard & Face Oil", {"Sample": "Sample", "1oz": "1 oz"}),
    ("mens", "Men's Set", r"Men's (Sample )?Set", {"Sample": "Sample set", "Set": "Full set"}),
    ("soap", "Pure Olive Oil Soap", r"Olive Oil Soap", {"": "Bar"}),
    ("travel", "Travel Set", r"Travel Set", {"": "Set"}),
]
SINGLE_CATEGORY = {  # products that keep their own name
    "Five Oil Essence Pump Set": "gifts", "Signature Collection Sample Pack": "gifts",
    "Noir Collection Sample Pack": "gifts", "Ambre Blends Gift Certificate": "gifts",
    "Ambre Glow": "body", "Illuminate Body Oil": "body", "Organic Lip Remedy": "body",
    "Ambre Fresh": "home", "Ambre Fresh W/ Dryer Ball": "home",
    "Ambre Blends Mustache & Beard Comb": "mens", "Ambre Blends Beard Pick": "mens",
}
CATEGORY = {"oil": "fragrance", "solid": "fragrance", "mist": "fragrance", "cream": "body",
            "deodorant": "body", "tonic": "body", "renewal": "body", "soap": "body",
            "beard": "mens", "mens": "mens", "travel": "gifts"}


def scent_of(title):
    for s in SCENTS[:-1]:
        if re.search(rf"\b{s}\b", title, re.I):
            return s
    if re.search(r"\bAmbre\b(?! Blends| Glow| Fresh)", title):
        return "Ambre"
    return None


def size_of(title, sizes):
    t = title.replace("(", " ").replace(")", " ")
    for key in sizes:
        if key and re.search(rf"\b{re.escape(key)}\b", t, re.I):
            return key
    if "Men's Set" in title:
        return "Set"
    if "Natural Deodorant Set" in title:
        return "Set"
    return ""


def clean_desc(html):
    text = re.sub(r"<[^>]+>", "\n", html or "")
    text = re.sub(r"&amp;", "&", text)
    text = re.sub(r"&nbsp;", " ", text)
    paras = [re.sub(r"\s+", " ", p).strip() for p in text.split("\n")]
    paras = [p for p in paras if len(p) > 40]
    return paras[0] if paras else ""


def main():
    if len(sys.argv) > 1:
        raw = json.loads(Path(sys.argv[1]).read_text())
    else:
        req = urllib.request.Request("https://ambreblends.com/products.json?limit=250",
                                     headers={"User-Agent": "catalog-builder"})
        raw = json.load(urllib.request.urlopen(req))
    products, groups = [], {}
    for p in raw["products"]:
        if p["vendor"] == "ShipTection":
            continue  # checkout add-on, not a product
        title = p["title"].strip(" ~")
        img = p["images"][0]["src"] if p["images"] else ""
        scent = scent_of(title)
        typ = next((t for t in TYPES if re.search(t[2], title)), None)
        if typ and title not in SINGLE_CATEGORY:
            key, name, _, sizes = typ
            size = size_of(title, sizes)
            gid = f"{(scent or 'free').lower()}-{key}"
            g = groups.get(gid)
            if not g:
                g = groups[gid] = {
                    "id": gid, "title": f"{scent} {name}" if scent else f"Essence-Free {name}",
                    "scent": scent, "type": key, "typeName": name, "category": CATEGORY[key],
                    "image": img, "description": "", "status": "active", "variants": [],
                    "_order": list(sizes)}
                products.append(g)
            desc = clean_desc(p["body_html"])
            if desc and (not g["description"] or size in ("Pump", "Large", "")):
                g["description"] = desc
            if size in ("Pump", "Large", "Set", "1oz") and img:
                g["image"] = img
            for v in p["variants"]:
                g["variants"].append({"label": sizes.get(size, size or "Standard"),
                                      "sku": (v["sku"] or "").strip(), "price": float(v["price"]),
                                      "shopifyHandle": p["handle"], "_rank": g["_order"].index(size) if size in g["_order"] else 9})
        else:
            products.append({
                "id": p["handle"], "title": title, "scent": None, "type": "single",
                "typeName": SINGLE_CATEGORY.get(title, "other").title(),
                "category": SINGLE_CATEGORY.get(title, "gifts"), "image": img,
                "description": clean_desc(p["body_html"]), "status": "active",
                "variants": [{"label": v["title"] if v["title"] not in ("Default Title", "Default") else "Standard",
                              "sku": (v["sku"] or "").strip(), "price": float(v["price"]),
                              "shopifyHandle": p["handle"], "_rank": 0} for v in p["variants"]]})
    for g in products:
        g["variants"].sort(key=lambda v: (v.pop("_rank"), v["price"]))
        g.pop("_order", None)
    order = {s: i for i, s in enumerate(["Ambre", "Omega", "Alpha", "Invoke", "Solace", "Unmasque", "Ahnu", None])}
    tord = {t[0]: i for i, t in enumerate(TYPES)}
    products.sort(key=lambda g: (order[g["scent"]], tord.get(g["type"], 99), g["title"]))
    out = Path(__file__).resolve().parent.parent / "data" / "catalog.js"
    out.write_text("// Generated by tools/build_catalog.py from the live Shopify feed. Do not hand-edit.\n"
                   "window.AMBRE_CATALOG = " + json.dumps(products, indent=1, ensure_ascii=False) + ";\n")
    nv = sum(len(g["variants"]) for g in products)
    print(f"{len(products)} products, {nv} variants -> {out}")


if __name__ == "__main__":
    main()
