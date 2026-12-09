# Fine Touch Services: redesign concept

A static concept for finetouchservices.com: a cleaner layout with a landscaping theme.

- `index.html`: home (hero, services, why Fine Touch, process, gallery, Fine Touch 365, reviews, service area, call to action)
- `about.html`: story, team photos and titles, values, FAQ
- `services.html` + `service-<slug>.html`: overview and 9 service pages, generated from `data/services.json` and `tools/services_meta.py`
- `quote.html`: 3-step quote form. It's a demo: it validates and shows a thank-you, but sends and stores nothing. Going live means wiring it to their form backend (e.g. Gravity Forms on their WordPress site).
- Edit page bodies in `src/`, the shared header and footer in `tools/partials.py`, then run `python3 tools/build.py`.
- Photos and copy come from the live site. Gallery, financing, membership, blog and policy links still point to the live site.
- The live holiday-lighting page has no photos, so that page uses their landscape-lighting photos for now.
- Pages are `noindex` while this is a concept.

Palette: forest `#1d3527`, moss `#5f7f45`, sage `#d7dfcb`, limestone `#f7f4ec`, stone `#ebe5d8`, sun `#d4a24a`. Fonts: Fraunces + Inter.
