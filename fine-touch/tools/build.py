"""Build the Fine Touch concept site.

  src/<page>.html          page bodies (home, about, quote)
  data/services.json       service copy pulled from the live site
  tools/services_meta.py   names, images and taglines per service
  tools/partials.py        shared head, header, footer

Run: python3 tools/build.py
"""
import html, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import partials as P
from services_meta import SERVICES, TAGLINES, HOLIDAY, WHY

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = json.load(open(os.path.join(ROOT, "data", "services.json"), encoding="utf-8"))
esc = html.escape


def fill(body):
    for k in ("QUOTE", "PHONE", "TEL", "LIVE"):
        body = body.replace("{{" + k + "}}", getattr(P, k))
    return (body.replace("{{EDGE}}", P.EDGE.format(cls=""))
                .replace("{{EDGE_STONE}}", P.EDGE.format(cls="to-stone"))
                .replace("{{EDGE_FOREST}}", P.EDGE.format(cls="to-forest")))


def write(name, title, desc, active, body):
    page = P.head(title, desc) + P.header(active) + fill(body) + P.footer()
    open(os.path.join(ROOT, name), "w", encoding="utf-8").write(page)
    print("built", name)


def check_img(path):
    if not os.path.exists(os.path.join(ROOT, path)):
        raise SystemExit(f"missing image: {path}")
    return path


def cta(img):
    return f'''
<section class="cta">
  <img src="{img}" alt="" loading="lazy">
  <div class="wrap reveal">
    <span class="eyebrow" style="color:var(--fern)">Free, no-pressure quotes</span>
    <h2>Contact us for the best landscaping quote you'll get.</h2>
    <a class="phone" href="{{{{TEL}}}}">{{{{PHONE}}}}</a>
    <div class="actions">
      <a class="btn btn-sun" href="{{{{QUOTE}}}}">Request a Free Quote <span class="arrow">→</span></a>
      <a class="btn btn-ghost" href="{{{{LIVE}}}}/financing/">Financing options</a>
    </div>
  </div>
</section>'''


def service_page(slug, name, blurb, hero, card, option):
    hero = check_img("assets/img/" + hero)
    if slug == "holiday-lighting":
        d = {"intro": HOLIDAY["intro"], "sections": HOLIDAY["sections"]}
    else:
        d = DATA[slug]
    quote = f"quote.html?service={esc(option)}"
    paras, offer = [], ""
    for p in d["intro"]:
        if p.startswith("We offer:"):
            items = [i.strip().rstrip(".") for i in p[len("We offer:"):].split(",") if i.strip()]
            items = [i[0].upper() + i[1:] for i in items]
            offer = '<div class="offer reveal"><h3>Everything we offer</h3><div class="areas">' + "".join(f"<span>{esc(i)}</span>" for i in items) + "</div></div>"
        else:
            paras.append(p)
    lede = f'<p class="lede">{esc(paras[0])}</p>' + "".join(f"<p>{esc(p)}</p>" for p in paras[1:])

    cards = []
    for s in d["sections"]:
        img = check_img(s["img"]) if s.get("img") else hero
        cards.append(f'''
      <article class="offering reveal">
        <figure><img src="{img}" alt="{esc(s['title'])}" loading="lazy"></figure>
        <div class="body">
          <h3>{esc(s['title'])}</h3>
          <p>{esc(s['text'])}</p>
          <a class="more" href="{quote}">Get a free quote <span class="arrow">→</span></a>
        </div>
      </article>''')

    steps = ""
    if slug == "holiday-lighting":
        steps = '''
{{EDGE_FOREST}}
<section class="band">
  <div class="wrap">
    <div class="section-head reveal"><div><span class="eyebrow">How it works</span><h2>Lit up in four easy steps.</h2></div></div>
    <div class="steps">''' + "".join(f'<div class="step reveal"><h3>{esc(t)}</h3><p>{esc(x)}</p></div>' for t, x in HOLIDAY["steps"]) + '''</div>
  </div>
</section>'''
    else:
        steps = '''
{{EDGE_FOREST}}
<section class="band">
  <div class="wrap">
    <div class="section-head reveal"><div><span class="eyebrow">Why Fine Touch</span><h2>Why homeowners choose us.</h2></div>
    <p style="max-width:380px">Locally owned since 2018, with more than 200 five-star reviews.</p></div>
    <div class="steps why">''' + "".join(f'<div class="step reveal"><h3>{esc(t)}</h3><p>{esc(x)}</p></div>' for t, x in WHY) + '''</div>
  </div>
</section>'''

    others = "".join(
        f'<a href="service-{s}.html">{esc(n)}</a>' for s, n, *_ in SERVICES if s != slug)

    body = f'''
<main>
<section class="hero page-hero" style="padding:0">
  <img src="{hero}" alt="" fetchpriority="high">
  <div class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Home</a> / <a href="services.html">Services</a> / <span>{esc(name)}</span></nav>
    <h1>{esc(name)}</h1>
    <p>{esc(TAGLINES[slug])}</p>
    <div class="actions">
      <a class="btn btn-sun" href="{quote}">Get a Free Quote <span class="arrow">→</span></a>
      <a class="btn btn-ghost" href="{{{{TEL}}}}">Call {{{{PHONE}}}}</a>
    </div>
  </div>
</section>
{{{{EDGE}}}}

<section>
  <div class="wrap intro-grid">
    <div class="reveal">
      <span class="eyebrow">{esc(name)}</span>
      <h2>{esc(blurb)}</h2>
      {lede}
    </div>
    <aside class="quote-card reveal">
      <h3>Get your free quote</h3>
      <p>Tell us about your project and we'll get back to you quickly, often the same day.</p>
      <a class="btn btn-sun" href="{quote}">Start my quote <span class="arrow">→</span></a>
      <a class="call" href="{{{{TEL}}}}">or call <b>{{{{PHONE}}}}</b></a>
      <ul><li>Locally owned since 2018</li><li>200+ five-star reviews</li><li>Financing available</li></ul>
    </aside>
  </div>
  {('<div class="wrap">' + offer + '</div>') if offer else ''}
</section>

<section class="bg-stone">
  <div class="wrap">
    <div class="section-head reveal"><div><span class="eyebrow">Our {esc(name.lower())} services</span><h2>What's included.</h2></div></div>
    <div class="offerings">{"".join(cards)}
    </div>
  </div>
</section>
{steps}

<section>
  <div class="wrap center">
    <span class="eyebrow">More services</span>
    <h2>One team for the whole yard.</h2>
    <div class="chips">{others}</div>
  </div>
</section>
{cta(hero)}
</main>'''
    write(f"service-{slug}.html", f"{name} | Fine Touch Services · Indianapolis",
          f"{name} in Indianapolis, Fishers, Carmel and Noblesville: {blurb}", "services", body)


def services_index():
    cards = "".join(f'''
      <a class="svc reveal" href="service-{slug}.html">
        <figure><img src="{check_img('assets/img/' + card)}" alt="{esc(name)}" loading="lazy"></figure>
        <div class="body"><h3>{esc(name)}</h3><p>{esc(blurb)}</p><span class="more">Explore {esc(name.lower())} <span class="arrow">→</span></span></div>
      </a>''' for slug, name, blurb, hero, card, _ in SERVICES)
    body = f'''
<main>
<section class="hero page-hero" style="padding:0">
  <img src="assets/img/patio-drone.webp" alt="" fetchpriority="high">
  <div class="wrap">
    <span class="eyebrow">Our services</span>
    <h1>Lawn, landscape &amp; hardscape, all in one place.</h1>
    <p>From weekly mowing to full backyard builds, one local team handles every part of your outdoor space.</p>
  </div>
</section>
{{{{EDGE}}}}
<section>
  <div class="wrap">
    <div class="services">{cards}
    </div>
  </div>
</section>
{cta("assets/img/covered-patio.webp")}
</main>'''
    write("services.html", "Services | Fine Touch Services · Indianapolis",
          "Lawn care, landscaping, hardscaping, decks, lighting and maintenance across greater Indianapolis.", "services", body)


PAGES = {
    "index": ("Fine Touch Services | Lawn, Landscape & Hardscape · Indianapolis", "Expert lawn care, landscaping and hardscaping across Fishers, Carmel, Noblesville and greater Indianapolis.", "home"),
    "about": ("About Fine Touch Services | Our Team", "Meet the Fine Touch team: locally owned landscapers serving Indianapolis and the northern suburbs since 2018.", "about"),
    "quote": ("Get a Free Quote | Fine Touch Services", "Request a free lawn, landscape or hardscape quote from Fine Touch Services.", "quote"),
}

if __name__ == "__main__":
    for name, (title, desc, active) in PAGES.items():
        write(name + ".html", title, desc, active, open(os.path.join(ROOT, "src", name + ".html"), encoding="utf-8").read())
    services_index()
    for s in SERVICES:
        service_page(*s)
