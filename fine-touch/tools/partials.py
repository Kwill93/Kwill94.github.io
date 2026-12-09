"""Shared header/footer for the Fine Touch concept. Run: python3 tools/build.py"""
LOGO = '''<svg viewBox="0 0 120 120" aria-hidden="true" fill="currentColor"><path d="m1.5 8.3h16.5v3.9h-16.5z"/><path d="m-4.8 14.6h16.5v3.9h-16.5z" transform="matrix(0 1 -1 0 20.0369 13.0737)"/><path d="m-4.8 101.5h16.5v3.9h-16.5z" transform="matrix(0 -1 1 0 -99.9911 106.9115)"/><path d="m1.5 107.8h16.5v3.9h-16.5z"/><path d="m102 107.8h16.5v3.9h-16.5z" transform="matrix(-1 0 0 -1 220.4376 219.5381)"/><path d="m108.3 101.5h16.5v3.9h-16.5z" transform="matrix(0 -1 1 0 13.0737 219.9631)"/><path d="m108.3 14.6h16.5v3.9h-16.5z" transform="matrix(0 1 -1 0 133.0885 -99.9911)"/><path d="m102 8.3h16.5v3.9h-16.5z" transform="matrix(-1 0 0 -1 220.431 20.4983)"/><path d="m24.7 57.8h26.9v3.5h-19.3v17.1h-4.2v-16.3h-3.4v19.6h10.9v-17.1h19.3v-10.1h-26.8v-13.5h24.9v3.4h-20.7v5.7h3.3v-2.4h20.7v-10h-31.6z"/><path d="m80.4 78.1h-4.2v-30.7h20 .2v-10h-36.1v10h8.4v-3.3h-5.1v-3.4h29.5v3.4h-20.2v37.3h10.9v-29.9h-3.4z"/></svg>'''

LIVE = "https://finetouchservices.com"
QUOTE = "quote.html"
PHONE = "(317) 771-2332"
TEL = "tel:+13177712332"

EDGE = '<svg class="edge {cls}" viewBox="0 0 1200 46" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" d="M0 46V28C120 12 220 6 340 16S560 40 700 30 940 4 1060 12 1160 26 1200 22V46Z"/></svg>'

def head(title, desc):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="icon" href="assets/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/site.css">
</head>
<body>'''

def header(active):
    def a(href, label, key):
        cur = ' aria-current="page"' if key == active else ''
        return f'<a href="{href}"{cur}>{label}</a>'
    return f'''
<div class="topbar"><div class="wrap"><div><span>Locally owned since 2018</span><span>Serving Indianapolis &amp; the northern suburbs</span></div><a href="{TEL}">Call {PHONE}</a></div></div>
<header class="site-header"><div class="wrap">
  <a class="brand" href="index.html" aria-label="Fine Touch Services home">{LOGO}<span><b>Fine Touch</b><small>Lawn · Landscape · Hardscape</small></span></a>
  <nav class="nav" id="nav">
    {a("services.html","Services","services")}
    {a("index.html#work","Our Work","work")}
    {a("about.html","About","about")}
    {a("index.html#reviews","Reviews","reviews")}
    <a class="btn btn-sun" href="{QUOTE}"{" aria-current=\"page\"" if active=="quote" else ""}>Free Quote <span class="arrow">→</span></a>
  </nav>
  <button class="menu-btn" aria-label="Menu" aria-controls="nav" aria-expanded="false"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg></button>
</div></header>
'''

SOCIAL = {
 "Facebook": ("https://www.facebook.com/finetouchservices365/", '<path d="M14 8.5V6.6c0-.9.6-1.1 1-1.1h2.6V1.6L14 1.6c-4 0-4.9 3-4.9 4.9v2H6.8v4h2.3V22H14v-9.5h3.3l.4-4z"/>'),
 "Instagram": ("https://www.instagram.com/finetouchservices", '<path d="M12 2.2c3.2 0 3.6 0 4.8.1 3.3.1 4.8 1.7 4.9 4.9.1 1.3.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.2-1.7 4.8-4.9 4.9-1.3.1-1.6.1-4.8.1s-3.6 0-4.8-.1c-3.3-.1-4.8-1.7-4.9-4.9C2.2 15.6 2.2 15.2 2.2 12s0-3.6.1-4.8C2.4 3.9 3.9 2.4 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zM12 7a5 5 0 100 10 5 5 0 000-10zm0 8.2a3.2 3.2 0 110-6.4 3.2 3.2 0 010 6.4zm5.2-9.6a1.2 1.2 0 100 2.4 1.2 1.2 0 000-2.4z"/>'),
 "LinkedIn": ("https://www.linkedin.com/company/fine-touch-services/", '<path d="M4.98 3.5a2.5 2.5 0 11-.01 5 2.5 2.5 0 01.01-5zM3 9h4v12H3zM9 9h3.8v1.7h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6V21h-4v-5.6c0-1.3 0-3-1.9-3s-2.1 1.5-2.1 2.9V21H9z"/>'),
}

def footer():
    soc = "".join(f'<a href="{u}" aria-label="{n}"><svg viewBox="0 0 24 24">{p}</svg></a>' for n,(u,p) in SOCIAL.items())
    return f'''
<footer class="site-footer"><div class="wrap">
  <div class="grid">
    <div>
      <a class="brand" href="index.html">{LOGO}<span><b>Fine Touch</b><small>Services</small></span></a>
      <p>Lawn care, landscaping, hardscaping and outdoor living for homes and businesses across greater Indianapolis.</p>
      <div class="social">{soc}</div>
    </div>
    <div><h4>Services</h4><ul>
      <li><a href="service-lawn-care.html">Lawn Care</a></li>
      <li><a href="service-landscaping.html">Landscaping</a></li>
      <li><a href="service-hardscaping.html">Hardscaping</a></li>
      <li><a href="service-decks-pergolas-gazebos.html">Decks &amp; Pergolas</a></li>
      <li><a href="service-landscape-lighting.html">Landscape Lighting</a></li>
      <li><a href="service-maintenance.html">Maintenance</a></li>
    </ul></div>
    <div><h4>Company</h4><ul>
      <li><a href="about.html">About</a></li>
      <li><a href="{LIVE}/gallery/">Gallery</a></li>
      <li><a href="{LIVE}/financing/">Financing</a></li>
      <li><a href="{LIVE}/membership/">Fine Touch 365</a></li>
      <li><a href="{LIVE}/blog/">Blog</a></li>
      <li><a href="{LIVE}/warranties/">Warranties</a></li>
    </ul></div>
    <div><h4>Visit &amp; Call</h4><ul>
      <li>12175 Visionary Way, Suite 929<br>Fishers, IN 46038</li>
      <li><a href="{TEL}">{PHONE}</a></li>
      <li><a class="btn btn-sun" style="margin-top:.6rem" href="{QUOTE}">Get a Free Quote</a></li>
    </ul></div>
  </div>
  <div class="legal"><span>© <span id="year">2026</span> Fine Touch Services. Redesign concept.</span><span><a href="{LIVE}/privacy-policy/">Privacy Policy</a> · <a href="{LIVE}/warranties/">Warranties</a></span></div>
</div></footer>
<script src="assets/site.js"></script>
</body>
</html>
'''
