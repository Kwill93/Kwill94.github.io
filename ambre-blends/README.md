# Ambre Blends — website redesign concept

A clickable concept for a refreshed ambreblends.com, plus a demo of how the team could manage
products and SKUs themselves. It is a **pitch prototype**: no checkout, `noindex` on every page.

| Page | What it shows |
|---|---|
| `index.html` | New home page: essence cards, a 3-question scent finder, shop-by-ritual tiles, Omega feature, how-to-wear, brand story |
| `shop.html` | Filterable shop (scent, category, search incl. SKU), product drawer with a size picker and visible SKU |
| `stores.html` | Store locator: map of every retailer from the client's Stockist account (clustered pins, search by city/ZIP/name, state filter, near me, directions) |
| `reviews.html` | All testimonials from the client's page, filter by scent, search |
| `faq.html`, `policies.html`, `contact.html`, `rewards.html`, `press.html` | Help and brand pages built from the client's current copy (FAQ videos load on click) |
| `admin.html` | Catalog & SKU manager: inline edit of SKU / price / size, add product with SKU suggestion, SKU health check, CSV export/import, Shopify how-to |

## Data
`data/catalog.js` is built from the live store's public Shopify feed:

    python3 tools/build_catalog.py            # fetches ambreblends.com/products.json
    python3 tools/build_catalog.py feed.json  # or from a saved copy

The builder merges per-size listings (e.g. "Ambre Mist - Small" and "- Large") into one product
with size options: 134 listings become 76 products and 141 SKUs. Every existing SKU and price is
kept as-is. Product photos load from the store's Shopify CDN.

Edits made in `admin.html` save to the browser's localStorage, and `shop.html` reads them, so
the demo round-trips without a server. Use "Reset to live data" to start over.

Every page has the header **search** (products, scents, SKUs and help pages; press `/` to open it).
Wholesale links to the client's existing wholesale site; Account links to the live Shopify account.

### Keeping store and review data current

    python3 tools/build_stores.py    # re-pull retailers from Stockist (widget u14490) -> data/stores.js
    python3 tools/build_reviews.py   # re-pull testimonials -> data/reviews.js

The client keeps managing retailers in Stockist as they do today; re-running the script (or, in the
Shopify build, reading the same feed) keeps the map in sync. No new subscription needed.

## Going live (recommended path)
The real store is already on Shopify, so the redesign should be a **Shopify theme** (Online Store 2.0,
built from the free Dawn theme), and products, SKUs, inventory and checkout should stay in Shopify Admin.
No new subscription is needed. Optional costs only: a premium base theme (~$300–400 one-time) instead of Dawn.

## Data findings to confirm with the client
- Duplicate SKUs: `SOLSKINTONICSAMPLE` (Solace *and* Unmasque Skin Tonic Sample), `AMFRESH` (Ambre Fresh *and* Ambre Fresh w/ Dryer Ball).
- Three scent codes per essence (AM/AMB/AMBRE, IN/INV/INVOKE…); gift-card SKUs mix case (`Gcard10` vs `GCard25`).
- Deodorant listings' URL handles don't match their scents (e.g. Solace deodorant lives at `invoke-essence-natural-deodorant-1-75oz`).
- Founding date: About says since 2001 / "25+ years", home page says "over 28 years". The concept uses 2001.
- Pump size: URL handles say 10 ml, packaging says 12 ml. The concept just says "Pump bottle".
- Omega & Alpha are priced above the other essences ($77 vs $63 pump). Is that intentional?

## Placeholder / draft copy
Hero headline, scent-finder questions, ritual-tile captions, newsletter blurb and the "mood" lines on
each essence are new copy for the client to approve.

## Testimonials
`assets/site.js` → `TESTIMONIALS` / `FEATURED_QUOTE` hold verbatim excerpts (trimmed with …) from the
client's own Testimonials page, shown as first name + last initial. They appear on the home page
("In their words") and in the shop drawer when a quote matches the product's scent.
