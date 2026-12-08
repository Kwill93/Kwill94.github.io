# Front Door Studio

One-page site for a multi-industry web, marketing, SEO and consulting studio (Indianapolis).
Static HTML, no build step. Open `index.html`.

## What's on the page
- Services: consulting, website remodels, new builds, marketing & SEO
- Industry picker (10 industries): goals, target searches, and what we'd build. Edit the `INDUSTRIES` array in the script.
- SEO section: six-pillar playbook plus a **free SEO check** that runs in the browser
  (paste page source → 16 on-page checks; plus an 8-item local SEO checklist → score out of 100 and a copyable report)
- Work, pricing, FAQ, lead form
- Its own SEO: title/description, canonical, Open Graph, JSON-LD (ProfessionalService + OfferCatalog + FAQPage), `sitemap.xml`

## Before launch
1. **Name**: "Front Door Studio" is a working name; check availability (domain, Indiana SOS, Google) before committing.
2. **Prices** are starting placeholders: Strategy $250 · Remodel from $1,500 · New site from $3,500 · Grow plan $450/mo. Change in the Pricing section *and* the JSON-LD.
3. **Form**: set `CONTACT_EMAIL` or `FORM_ENDPOINT` (e.g. a Formspree URL) at the top of the script. Until then it shows a preview message.
4. **Domain**: when a custom domain is set, update the canonical, `og:url`, JSON-LD URLs and `sitemap.xml`.
5. Add a phone number (`tel:` link) and a real address/service area to the JSON-LD once decided; then create the studio's own Google Business Profile.
6. Work section links to live client sites; get each client's OK to be listed.
