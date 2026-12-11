# Anne-Grey Flowers: redesign concept (oxblood edition)

A static multi-page concept for annegreyflowers.com (Squarespace today), styled after the client's moody, fashion-editorial reference: deep oxblood red, red-tinted florals, Garamond headlines, condensed fashion lettering and black-and-white portraiture.

## Pages
- `index.html`: cover collage that fits exactly one screen (red "The Art of the Garden" panel, candlelit Editorials panel, black-and-white Meet Patti panel), N° 01 The House, The Index (one tile per page), Instagram row.
- `weddings.html` (N° 02 The Atelier), `collections.html` (N° 03), `editorials.html` (N° 04, with lightbox galleries), `experience.html` (N° 05, process + love notes), `designer.html` (N° 06), `inquire.html` (N° 07, demo form).
- Each page ends with a "Next chapter" link; the home page does not scroll into the other pages' content.

## Editing
Edit page bodies in `src/`, the shared head, header and footer in `tools/build.py`, then run `python3 anne-grey/tools/build.py`. Styles are in `assets/site.css`, behaviour in `assets/site.js`.

Palette: black `#0b0808`, crimson `#6a0e15`, oxblood `#3b070b`, scarlet `#a11c26`, ivory `#f3e9e0`, gold `#d8b07a`. Fonts: Cormorant Garamond, Jost, Bebas Neue.

## Photo sharpness
Several originals on the live site are only ~450–550 px wide (Samantha + Neil and Emily + Brandon galleries, a few details). They are used only at thumbnail size or in the lightbox at their natural size; every large panel uses a 1,200–1,500 px original.

## Notes
- Photos, venues, photographer credits, bio and testimonials come from the live site (testimonials verbatim, some trimmed; "[an]" fixes a typo in the source).
- The inquiry form is a demo: it validates and shows a thank-you, but sends and stores nothing.
- Pages are `noindex` while this is a concept.
- The Instagram feed could not be read automatically (login wall / rate limit); the look follows the client's reference screenshot and their own photography.

Assumptions to confirm with the client: collection names and bloom lists, process steps, budget ranges in the form.
