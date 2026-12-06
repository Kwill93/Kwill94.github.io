#!/usr/bin/env python3
"""Builds the three static pages from shared pieces.

Edit the copy below (or the generated .html files directly), then run:
    python3 tools/build.py
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

EMAIL = "emily@emilyventuradesigns.com"
PHONE = "317.403.5037"
PHONE_HREF = "+13174035037"
INSTAGRAM = "https://www.instagram.com/emilyventuradesigns/"
HANDLE = "@emilyventuradesigns"

IG_SVG = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">'
          '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/>'
          '<circle cx="17.5" cy="6.5" r=".9" fill="currentColor" stroke="none"/></svg>')


def head(title, desc, image="w04.webp"):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="assets/img/{image}">
<meta property="og:type" content="website">
<link rel="icon" href="assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Raleway:wght@300;400;500;600&display=swap" rel="stylesheet">
<link rel="preload" href="assets/fonts/sauvage-regular.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="assets/css/site.css">
</head>
"""


def nav(current, hero=False):
    def cur(name):
        return ' aria-current="page"' if current == name else ""
    corners = ""
    if hero:
        corners = """<div class="corner corner--bl">Est. 2016</div>
<div class="corner corner--br">Bloomington, Indiana</div>
"""
    return f"""<div class="topbar" aria-hidden="true"></div>
<header>
<div class="corner corner--tl"><a href="index.html" aria-label="Emily Ventura Designs home">Emily Ventura</a></div>
<nav class="corner corner--tr" aria-label="Main">
  <a href="portfolio.html"{cur('portfolio')}>Portfolio</a>
  <a href="contact.html"{cur('contact')}>Contact</a>
  <a href="{INSTAGRAM}" class="hide-sm" aria-label="Instagram" target="_blank" rel="noopener">{IG_SVG}</a>
</nav>
{corners}</header>
"""


def contact_block():
    return f"""<section class="contact" id="contact">
  <div class="wrap">
    <span class="label reveal">Let's begin</span>
    <h2 class="display reveal">Let's plan a very good party.</h2>
    <div class="contact__lines reveal">
      <a class="email" href="mailto:{EMAIL}">{EMAIL}</a>
      <a href="tel:{PHONE_HREF}">{PHONE}</a>
      <a class="handle" href="{INSTAGRAM}" target="_blank" rel="noopener">{HANDLE}</a>
    </div>
    <p class="contact__note reveal">At home in Bloomington, Indiana &nbsp;·&nbsp; Planning parties everywhere</p>
  </div>
</section>
"""


def footer(dark=True):
    return f"""<footer>
  <img class="logo" src="assets/img/logo-wine.webp" alt="Emily Ventura — Est. 2016 — Iconic Weddings" width="800" height="340" loading="lazy">
  <nav aria-label="Footer">
    <a href="index.html">Home</a><a href="portfolio.html">Portfolio</a><a href="contact.html">Contact</a><a href="{INSTAGRAM}" target="_blank" rel="noopener">Instagram</a>
  </nav>
  <span>&copy; <span id="yr">2026</span> Emily Ventura Designs</span>
</footer>
<script>document.getElementById('yr').textContent=new Date().getFullYear()</script>
<script src="assets/js/site.js" defer></script>
</body>
</html>
"""


def img(name, alt, cls="", sizes="(max-width: 900px) 100vw, 50vw", eager=False):
    load = 'fetchpriority="high"' if eager else 'loading="lazy"'
    return (f'<img src="assets/img/{name}.webp" srcset="assets/img/{name}-sm.webp 900w, assets/img/{name}.webp 1600w" '
            f'sizes="{sizes}" alt="{alt}" {load} decoding="async"{(" class=" + chr(34) + cls + chr(34)) if cls else ""}>')


# --------------------------------------------------------------------------- home
home = head("Emily Ventura Designs — Wedding Planner + Designer",
            "Creator of iconic celebrations, unforgettable moments & very good parties. Wedding planning and design based in Bloomington, Indiana.")
home += '<body class="on-photo">\n' + nav("home", hero=True)
home += f"""<main>
<section class="hero" aria-label="Introduction">
  {img('w04', 'A couple kisses beneath a lush arch of pink and coral flowers', sizes='100vw', eager=True)}
  <div class="hero__text">
    <h1 class="display">Wedding Planner<sup class="plus">+</sup><br>Designer</h1>
    <span class="label">Iconic weddings &nbsp;·&nbsp; Est. 2016</span>
  </div>
</section>

<section class="statement">
  <div class="wrap">
    <span class="label reveal">Emily Ventura Designs</span>
    <h2 class="display reveal">Creator of <em>iconic</em> celebrations, unforgettable moments &amp; very good parties.</h2>
    <p class="reveal">At home in Bloomington, Indiana. Planning parties everywhere.</p>
  </div>
</section>

<div class="wrap stagger">
  <figure class="a reveal">{img('w19', 'A bridesmaid in a pink ruffled gown holding white calla lilies', sizes='(max-width: 900px) 50vw, 30vw')}</figure>
  <figure class="b reveal">{img('w09', 'Newlyweds walk back up a garden aisle as guests cheer', sizes='(max-width: 900px) 50vw, 30vw')}</figure>
  <figure class="c reveal">{img('w11', 'A sweetheart table framed by towering white and green florals', sizes='(max-width: 900px) 70vw, 30vw')}</figure>
</div>

<section class="wrap about" id="about">
  <div class="about__img reveal">
    {img('w33', 'Wedding invitation suite styled with ribbon and spring flowers')}
    <img class="submark" src="assets/favicon.png" alt="" width="200" height="152" loading="lazy">
  </div>
  <div class="about__text">
    <span class="label reveal">Meet Emily</span>
    <h2 class="display reveal">Bold vision.<br>Calm hands.</h2>
    <p class="reveal">Since 2016 I've been planning and designing weddings that feel unmistakably like the people at the center of them &mdash; bold where it counts, effortless everywhere else.</p>
    <p class="reveal">I believe the best celebrations are equal parts beauty and fun. So while I'm obsessing over the florals, the lighting and the flow of the night, I'm also making sure there's a dance floor worth remembering and a host couple who actually gets to enjoy it.</p>
    <p class="reveal">From the first idea to the last song, I take care of the details, the vendors and the hundred tiny decisions, so all you have to do is show up and celebrate.</p>
    <p class="signature reveal">&mdash; Emily</p>
  </div>
</section>

<section class="services" aria-labelledby="services-title">
  <div class="wrap">
    <div class="services__head">
      <span class="label reveal">What I do</span>
      <h2 class="display reveal" id="services-title">Planning + Design</h2>
    </div>
    <div class="services__grid">
      <article class="service reveal">
        <div class="num">01</div>
        <h3>Full-Service Planning</h3>
        <p>From your very first venue tour to the final send-off: budgets, timelines, vendor curation, guest experience and every detail in between, handled from start to finish.</p>
      </article>
      <article class="service reveal">
        <div class="num">02</div>
        <h3>Design + Creative Direction</h3>
        <p>A complete visual story for your day, with florals, color, tablescapes, paper and lighting, all designed to feel personal, cohesive and a little unexpected.</p>
      </article>
      <article class="service reveal">
        <div class="num">03</div>
        <h3>Celebrations Everywhere</h3>
        <p>Based in Indiana and planning wherever the party takes us, from city ballrooms to garden estates to destination weekends, plus the welcome dinners and rehearsals around them.</p>
      </article>
    </div>
  </div>
</section>

<section class="bleed" aria-label="Featured celebration">
  {img('w30', 'A glass-domed ballroom under a dramatic crystal and floral chandelier', sizes='100vw')}
  <div class="bleed__text">
    <span class="label reveal">The experience</span>
    <p class="display reveal">Every detail considered. Every guest celebrated.</p>
  </div>
</section>

<section class="values">
  <div class="wrap">
    <span class="label reveal">Our promise</span>
    <p class="reveal">We believe love deserves to be celebrated in every form. Inclusivity is at the heart of what we do, and we're proud to create welcoming spaces where every couple feels seen, valued, and celebrated.</p>
  </div>
</section>

<section class="wrap featured" aria-labelledby="featured-title">
  <div class="featured__head">
    <h2 class="display reveal" id="featured-title">Recent<br>Celebrations</h2>
    <a class="label link-line reveal" href="portfolio.html">View the portfolio</a>
  </div>
  <div class="featured__grid">
    <a class="reveal" href="portfolio.html">{img('w18', 'A bride dances under a raised canopy surrounded by family in bright saris', sizes='(max-width: 900px) 50vw, 25vw')}</a>
    <a class="reveal" href="portfolio.html">{img('w08', 'Crystal chandeliers and disco balls glowing in pink light', sizes='(max-width: 900px) 50vw, 25vw')}</a>
    <a class="reveal" href="portfolio.html">{img('w10', 'A couple cuts a tiered white wedding cake', sizes='(max-width: 900px) 50vw, 25vw')}</a>
    <a class="reveal" href="portfolio.html">{img('w14', 'Newlyweds stroll past white hydrangeas', sizes='(max-width: 900px) 50vw, 25vw')}</a>
  </div>
</section>
</main>
"""
home += contact_block() + footer()

# --------------------------------------------------------------------------- portfolio
P = {  # alt text for each portfolio image
    "w22": "A bride and groom laugh at their reception among pink and coral florals",
    "w19": "A bridesmaid in a pink ruffled gown holding calla lilies",
    "w06": "A couple walks across a manicured lawn on their wedding day",
    "w28": "Close-up of a lace off-the-shoulder wedding gown",
    "w25": "Guests dance around the couple on a lively dance floor",
    "w29": "A couple lounges playfully on a white sofa at night",
    "w02": "Two alpacas dressed in colorful tassels at a garden wedding",
    "w31": "A bride's veil billows in the wind, in black and white",
    "w05": "A tiered cake beside a grand staircase draped in flowers",
    "w34": "A groom in a pink suit cheers by the lake",
    "w33": "An invitation suite styled with ribbon and spring flowers",
    "w32": "A bride and bridesmaids laughing with colorful bouquets",
    "w30": "A glass-domed ballroom under a crystal and floral chandelier",
    "w26": "A long table set for a welcome dinner in a brick-walled restaurant",
    "w27": "A couple in traditional Korean attire at a paebaek ceremony",
    "w24": "A white aisle lined with tall arrangements of white blooms",
    "w23": "Guests toast over a candlelit tablescape with pastel flowers",
    "w18": "A bride dances under a raised canopy surrounded by family in bright saris",
    "w14": "Newlyweds stroll past white hydrangeas",
    "w17": "An ocean-view ceremony site framed by tropical florals",
    "w04": "A couple kisses beneath an arch of pink and coral flowers",
    "w09": "Newlyweds walk back up a garden aisle as guests cheer",
    "w11": "A sweetheart table framed by towering white and green florals",
    "w12": "Candles glowing along a dark green serpentine table",
    "w08": "Crystal chandeliers and disco balls in pink light",
    "w10": "A couple cuts a tiered white wedding cake",
    "w21": "A grand reception hall with a stained glass window",
    "w20": "A swan ice sculpture at a cocktail hour",
    "w03": "A long family-style table in a bright white hall",
    "w07": "A lounge with peach linens and hanging greenery",
    "w16": "A black and white table design with white florals and candles",
    "w13": "A welcome sign at the entrance of a reception",
    "w15": "Guests gathered for a ceremony in a wooded clearing",
    "w01": "A city cathedral beside a floral ceremony setup",
}
ROWS = [
    ("r-wide", ["w22"]),
    ("r-pair", ["w19", "w06"]),
    ("r-center", ["w28"]),
    ("r-pair-b", ["w25", "w34"]),
    ("r-trio", ["w02", "w31", "w05"]),
    ("r-right", ["w33"]),
    ("r-left", ["w32"]),
    ("r-wide", ["w30"]),
    ("r-pair", ["w26", "w27"]),
    ("r-center", ["w23"]),
    ("r-wide", ["w24"]),
    ("r-trio", ["w18", "w14", "w17"]),
    ("r-wide", ["w04"]),
    ("r-pair-b", ["w12", "w11"]),
    ("r-wide", ["w09"]),
    ("r-trio", ["w10", "w21", "w20"]),
    ("r-wide", ["w08"]),
    ("r-pair", ["w07", "w03"]),
    ("r-center", ["w16"]),
    ("r-wide", ["w29"]),
    ("r-pair-b", ["w15", "w13"]),
    ("r-wide", ["w01"]),
]
assert sorted(n for _, ns in ROWS for n in ns) == sorted(P), "every photo used exactly once"

stream = []
for cls, names in ROWS:
    figs = "".join(
        f'<figure class="reveal">{img(n, P[n], sizes="(max-width: 900px) 100vw, 60vw").replace("<img ", f"<img data-full=\"assets/img/{n}.webp\" ", 1)}</figure>'
        for n in names)
    stream.append(f'  <div class="row {cls}">{figs}</div>')

port = head("Portfolio — Emily Ventura Designs",
            "A collection of weddings and celebrations planned and designed by Emily Ventura Designs.", "w22.webp")
port += '<body>\n' + nav("portfolio")
port += f"""<main>
<section class="page-head">
  <span class="label reveal">Selected work</span>
  <h1 class="display reveal">Portfolio</h1>
  <p class="reveal">A few of our favorite celebrations: ballrooms and backyards, city weekends and island ceremonies, and a couple of alpacas along the way.</p>
</section>
<section class="stream" aria-label="Wedding photographs">
{chr(10).join(stream)}
</section>
</main>
"""
port += contact_block() + footer()

# --------------------------------------------------------------------------- contact
contact = head("Contact — Emily Ventura Designs",
               "Get in touch with Emily Ventura Designs: email, phone and Instagram.", "w06.webp")
contact += '<body>\n' + nav("contact")
contact += f"""<main class="contact-page">
  <div class="contact-page__img">{img('w06', 'A couple walks hand in hand across a sunlit lawn', eager=True)}</div>
  <div class="contact-page__body">
    <span class="label">Say hello</span>
    <h1 class="display">Let's talk about your party.</h1>
    <p>Tell me your date, your venue (or your dream of one) and the kind of celebration you're imagining. I can't wait to hear about it.</p>
    <div class="details">
      <div><span class="label">Email</span><a class="email" href="mailto:{EMAIL}">{EMAIL}</a></div>
      <div><span class="label">Phone</span><a href="tel:{PHONE_HREF}">{PHONE}</a></div>
      <div><span class="label">Instagram</span><a class="handle" href="{INSTAGRAM}" target="_blank" rel="noopener">{HANDLE}</a></div>
      <div><span class="label">Based in</span><span class="v">Bloomington, Indiana</span></div>
    </div>
  </div>
</main>
"""
contact += footer()

for name, html in [("index.html", home), ("portfolio.html", port), ("contact.html", contact)]:
    (ROOT / name).write_text(html)
    print("wrote", name)
