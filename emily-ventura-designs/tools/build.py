#!/usr/bin/env python3
"""Builds the three static pages from shared pieces.

Edit the copy and photo choices below, then run:
    python3 tools/build.py
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

EMAIL = "emily@emilyventuradesigns.com"
PHONE = "317.403.5037"
PHONE_HREF = "+13174035037"
INSTAGRAM = "https://www.instagram.com/emilyventuradesigns/"
HANDLE = "@emilyventuradesigns"
NOINDEX = False  # set True for preview copies

IG_SVG = ('<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">'
          '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/>'
          '<circle cx="17.4" cy="6.6" r=".9" fill="currentColor" stroke="none"/></svg>')


def head(title, desc, image="w30.webp"):
    robots = '<meta name="robots" content="noindex">\n' if NOINDEX else ""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
{robots}<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="assets/img/{image}">
<meta property="og:type" content="website">
<link rel="icon" href="assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@1,400&family=Raleway:wght@300;400;500&display=swap" rel="stylesheet">
<link rel="preload" href="assets/fonts/sauvage-regular.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="assets/css/site.css">
</head>
"""


def masthead(current):
    def cur(name):
        return ' aria-current="page"' if current == name else ""
    return f"""<header class="masthead">
  <nav class="left" aria-label="Primary">
    <a href="portfolio.html"{cur('portfolio')}>Portfolio</a>
  </nav>
  <a class="wordmark" href="index.html" aria-label="Emily Ventura Designs, home">
    <b>Emily Ventura</b>
    <span>Wedding Planner + Designer</span>
  </a>
  <nav class="right" aria-label="Secondary">
    <a href="index.html#about"{cur('about')}>About</a>
    <a href="contact.html"{cur('contact')}>Contact</a>
    <a class="ig" href="{INSTAGRAM}" target="_blank" rel="noopener" aria-label="Emily Ventura Designs on Instagram">{IG_SVG}</a>
  </nav>
</header>
"""


def contact_block():
    return f"""<section class="contact" id="contact">
  <span class="label reveal">Let's begin</span>
  <h2 class="display reveal">Let's plan a very good party.</h2>
  <div class="contact__lines reveal">
    <a href="mailto:{EMAIL}">{EMAIL}</a>
    <a href="tel:{PHONE_HREF}">{PHONE}</a>
    <a href="{INSTAGRAM}" target="_blank" rel="noopener">{HANDLE}</a>
  </div>
  <p class="label contact__note reveal">At home in Bloomington, Indiana &nbsp;·&nbsp; Planning parties everywhere</p>
</section>
"""


def footer():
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


def img(name, alt, sizes="(max-width: 900px) 100vw, 50vw", eager=False, full=False):
    load = 'fetchpriority="high"' if eager else 'loading="lazy"'
    data = f' data-full="assets/img/{name}.webp"' if full else ""
    return (f'<img src="assets/img/{name}.webp" srcset="assets/img/{name}-sm.webp 900w, assets/img/{name}.webp 1600w" '
            f'sizes="{sizes}" alt="{alt}" {load} decoding="async"{data}>')


# --------------------------------------------------------------------------- home
home = head("Emily Ventura Designs — Wedding Planner + Designer",
            "Creator of iconic celebrations, unforgettable moments & very good parties. Wedding planning and design based in Bloomington, Indiana.")
home += "<body>\n" + masthead("home")
home += f"""<main>
<section class="hero" aria-label="Introduction">
  <div class="hero__frame">
    {img('w30', 'A glass-domed ballroom set for a wedding reception beneath a cascading floral and crystal chandelier', sizes='100vw', eager=True)}
    <div class="hero__text">
      <h1 class="display">Iconic celebrations, unforgettable moments &amp; very good parties.</h1>
      <p>At home in Bloomington, Indiana. Planning parties everywhere.</p>
      <a class="link-line" href="contact.html">Contact</a>
    </div>
  </div>
</section>

<section class="collage" aria-label="A glimpse of our work">
  <div class="c-row r1">
    <figure class="a bw reveal">{img('w25', 'Guests dance around the newlyweds on a crowded dance floor', sizes='(max-width: 900px) 100vw, 50vw')}</figure>
    <figure class="b lifted reveal">{img('w12', 'Candles glowing along a dark green serpentine table', sizes='(max-width: 900px) 60vw, 25vw')}</figure>
    <div class="c-cap reveal"><span class="label">Weddings that feel like you &mdash; only better.</span><span class="rule"></span></div>
    <figure class="c reveal">{img('w02', 'Two alpacas dressed in colorful tassels at a garden wedding', sizes='(max-width: 900px) 40vw, 25vw')}</figure>
  </div>

  <div class="c-row r2">
    <figure class="a reveal">{img('w15', 'Guests gathered for a ceremony in a wooded clearing', sizes='(max-width: 900px) 50vw, 25vw')}</figure>
    <figure class="b reveal">{img('w34', 'A groom in a pink suit cheers by the lake', sizes='(max-width: 900px) 50vw, 25vw')}</figure>
    <div class="c-cap reveal"><span class="label">Thoughtful details, unexpected moments.</span><span class="rule"></span></div>
    <figure class="c reveal">{img('w06', 'A couple walks hand in hand across a sunlit lawn', sizes='(max-width: 900px) 100vw, 50vw')}</figure>
  </div>

  <div class="c-row r3">
    <figure class="a bw reveal">{img('w23', 'Guests toast over a candlelit tablescape', sizes='(max-width: 900px) 100vw, 60vw')}</figure>
    <div class="statement reveal">
      <p class="italic">A planner for people who love a really good party.</p>
      <a class="label link-line" href="portfolio.html">View portfolio</a>
    </div>
  </div>
</section>

<section class="about" id="about">
  <div class="about__img reveal">{img('w33', 'Wedding invitation suite styled with ribbon and spring flowers', sizes='(max-width: 900px) 100vw, 45vw')}</div>
  <div>
    <span class="label label--cherry reveal">Meet Emily</span>
    <h2 class="display reveal">Bold vision.<br>Calm hands.</h2>
    <p class="reveal">Since 2016 I've been planning and designing weddings that feel unmistakably like the people at the center of them &mdash; bold where it counts, effortless everywhere else.</p>
    <p class="reveal">I believe the best celebrations are equal parts beauty and fun. So while I'm obsessing over the florals, the lighting and the flow of the night, I'm also making sure there's a dance floor worth remembering and a couple who actually gets to enjoy it.</p>
    <p class="reveal">From the first idea to the last song, I take care of the details, the vendors and the hundred tiny decisions, so all you have to do is show up and celebrate.</p>
    <p class="signature reveal">&mdash; Emily</p>
  </div>
</section>

<section class="services" aria-labelledby="services-title">
  <div class="services__inner">
    <div class="services__head">
      <span class="label label--cherry reveal">What I do</span>
      <h2 class="display reveal" id="services-title">Planning + Design</h2>
    </div>
    <div class="services__grid">
      <article class="service reveal">
        <span class="italic">One</span>
        <h3>Full-Service Planning</h3>
        <p>From your very first venue tour to the final send-off: budgets, timelines, vendor curation, guest experience and every detail in between, handled from start to finish.</p>
      </article>
      <article class="service reveal">
        <span class="italic">Two</span>
        <h3>Design + Creative Direction</h3>
        <p>A complete visual story for your day, with florals, color, tablescapes, paper and lighting, all designed to feel personal, cohesive and a little unexpected.</p>
      </article>
      <article class="service reveal">
        <span class="italic">Three</span>
        <h3>Celebrations Everywhere</h3>
        <p>Based in Indiana and planning wherever the party takes us, from city ballrooms to garden estates to destination weekends, plus the welcome dinners and rehearsals around them.</p>
      </article>
    </div>
  </div>
</section>

<section class="values">
  <span class="label label--cherry reveal">Our promise</span>
  <p class="italic reveal">We believe love deserves to be celebrated in every form. Inclusivity is at the heart of what we do, and we're proud to create welcoming spaces where every couple feels seen, valued, and celebrated.</p>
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
# Orderly rows: every row shares one height and one set of edges.
ROWS = [
    ("g-full", ["w22"]),
    ("g-trio", ["w19", "w06", "w28"]),
    ("g-duo land", ["w25", "w04"]),
    ("g-duo port", ["w34", "w32"]),
    ("g-full", ["w30"]),
    ("g-trio", ["w02", "w05", "w18"]),
    ("g-duo land", ["w09", "w27"]),
    ("g-trio", ["w33", "w26", "w13"]),
    ("g-full", ["w24"]),
    ("g-trio", ["w10", "w11", "w23"]),
    ("g-duo land", ["w29", "w31"]),
    ("g-duo port", ["w14", "w17"]),
    ("g-full", ["w08"]),
    ("g-trio", ["w12", "w21", "w20"]),
    ("g-duo land", ["w15", "w01"]),
    ("g-trio", ["w03", "w07", "w16"]),
]
assert sorted(n for _, ns in ROWS for n in ns) == sorted(P), "every photo used exactly once"
SIZES = {"g-full": "100vw", "g-duo": "(max-width: 900px) 100vw, 50vw", "g-trio": "(max-width: 900px) 50vw, 33vw"}

rows = []
for cls, names in ROWS:
    sizes = SIZES[cls.split()[0]]
    figs = "".join(f'<figure>{img(n, P[n], sizes=sizes, full=True)}</figure>' for n in names)
    rows.append(f'  <div class="g-row {cls} reveal">{figs}</div>')

port = head("Portfolio — Emily Ventura Designs",
            "A collection of weddings and celebrations planned and designed by Emily Ventura Designs.", "w22.webp")
port += "<body>\n" + masthead("portfolio")
port += f"""<main>
<section class="page-head">
  <span class="label label--cherry">Selected work</span>
  <h1 class="display">Portfolio</h1>
  <p class="italic">Ballrooms and backyards, city weekends and island ceremonies &mdash; and a couple of alpacas along the way.</p>
</section>
<section class="gallery" aria-label="Wedding photographs">
{chr(10).join(rows)}
  <div class="gallery-end"><a class="label link-line" href="contact.html">Plan yours with Emily</a></div>
</section>
</main>
"""
port += contact_block() + footer()

# --------------------------------------------------------------------------- contact
contact = head("Contact — Emily Ventura Designs",
               "Get in touch with Emily Ventura Designs: email, phone and Instagram.", "w06.webp")
contact += "<body>\n" + masthead("contact")
contact += f"""<main class="contact-page">
  <div class="contact-page__body">
    <span class="label label--cherry">Say hello</span>
    <h1 class="display">Let's talk about your party.</h1>
    <p>Tell me your date, your venue (or your dream of one) and the kind of celebration you're imagining. I can't wait to hear about it.</p>
    <div class="details">
      <div><span class="label">Email</span><a href="mailto:{EMAIL}">{EMAIL}</a></div>
      <div><span class="label">Phone</span><a href="tel:{PHONE_HREF}">{PHONE}</a></div>
      <div><span class="label">Instagram</span><a href="{INSTAGRAM}" target="_blank" rel="noopener">{HANDLE}</a></div>
      <div><span class="label">Based in</span><span class="v">Bloomington, Indiana</span></div>
    </div>
  </div>
  <div class="contact-page__img">{img('w32', 'A bride and her bridesmaids laughing with colorful bouquets', eager=True)}</div>
</main>
"""
contact += footer()

if __name__ == "__main__":
    import sys
    if "--noindex" in sys.argv:
        NOINDEX = True
        home, port, contact = (s.replace('<meta charset="utf-8">\n', '<meta charset="utf-8">\n<meta name="robots" content="noindex">\n', 1)
                               for s in (home, port, contact))
    out = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else ROOT
    for name, html in [("index.html", home), ("portfolio.html", port), ("contact.html", contact)]:
        (out / name).write_text(html)
        print("wrote", out / name)
