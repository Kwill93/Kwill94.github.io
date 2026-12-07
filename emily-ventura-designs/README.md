# Emily Ventura Designs — website

A static four-page site for Emily Ventura Designs (wedding planner + designer). It has no build dependencies or contact form and can be hosted anywhere that serves static files.

| Page | File | What's on it |
|---|---|---|
| Home | `index.html` | One screen, no scrolling: centered masthead and one big photo with her tagline |
| Portfolio | `portfolio.html` | All 34 photos in an even grid (click to enlarge); compact contact strip at the bottom |
| About | `about.html` | Meet Emily: one photo and a two-sentence intro |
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

Emily asked for a streamlined site with no fluff (2026-12-07), so the services section, the long About text and the home-page collage were removed. The only drafted wording left is:

- **About → Meet Emily:** "Hi, I'm Emily. Since 2016 I've been planning and designing weddings that feel unmistakably like the couple at the center of them — bold where it counts, effortless everywhere else."
- **Bottom strip:** "Let's plan a very good party."
- **Contact page:** "Let's talk about your party." plus its paragraph.

Everything else is her own wording from her current site and logo.

## Still to collect from Emily

- A portrait of Emily for Meet Emily. The invitation flat-lay is a stand-in.
- Real client testimonials, if she wants a "kind words" section. None were invented.
- Photographer credits, if she wants them shown. Several images come from named studios.
- Her domain (add a `CNAME` file when it's ready to go live).
