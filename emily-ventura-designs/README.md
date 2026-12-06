# Emily Ventura Designs — website

A static three-page site for Emily Ventura Designs (wedding planner + designer). It has no build dependencies or contact form and can be hosted anywhere that serves static files.

| Page | File | What's on it |
|---|---|---|
| Home | `index.html` | Centered masthead, one big inset hero photo with her tagline, a three-row editorial collage with short captions, Meet Emily, services, inclusivity promise, contact block |
| Portfolio | `portfolio.html` | All 34 photos in an orderly grid (full-width, pairs and trios with aligned edges); click any photo to see it uncropped (arrow keys / Esc) |
| Contact | `contact.html` | Email, phone, Instagram, location. No form. |

## Brand

| Role | Color |
|---|---|
| Background (cream) | `#FFF5ED` |
| Headings / logo (wine) | `#5C151F` |
| Accent labels (cherry) | `#BB2B2F` |
| Body text (charcoal) | `#3B3335` |
| Blush panels | `#F6EAEA`, `#F0D9DA`, `#E5B8BD` |

Fonts: **Sauvage** for display (self-hosted from Emily's current site, `assets/fonts/`), **Cormorant Garamond italic** for accent lines, and **Raleway** for body (both Google Fonts). Confirm that Emily's Sauvage license covers web use on the new host.

## Editing

Copy, photo order and alt text live in `tools/build.py`. Edit that file, then regenerate the pages:

```bash
python3 tools/build.py
```

Styles: `assets/css/site.css`. Behaviour (scroll reveals, parallax, lightbox): `assets/js/site.js`.

To preview locally:

```bash
python3 -m http.server 8000
```

## Draft copy for Emily to review

Her current site only had the tagline and the inclusivity statement. Everything below was drafted in her voice and needs her sign-off:

- **Home → Meet Emily:** the heading "Bold vision. Calm hands." and all three paragraphs.
- **Home → services:** the three service names and descriptions ("Full-Service Planning", "Design + Creative Direction", "Celebrations Everywhere"). Swap these for her actual offerings or packages.
- **Home:** "Let's plan a very good party." (The collage captions come from the layout reference Emily approved.)
- **Portfolio intro:** one sentence, plus "Plan yours with Emily".
- **Contact page:** "Let's talk about your party." plus its paragraph.

These are taken verbatim from her current site and logo: the tagline, the Bloomington line, the inclusivity statement, "Est. 2016", "Iconic Weddings", and her email, phone and Instagram.

## Still to collect from Emily

- A portrait of Emily for Meet Emily. The invitation flat-lay is a stand-in.
- Real client testimonials, if she wants a "kind words" section. None were invented.
- Photographer credits, if she wants them shown. Several images come from named studios.
- Her domain (add a `CNAME` file when it's ready to go live).
