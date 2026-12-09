"""Assemble pages: src/<page>.html bodies + shared header/footer -> <page>.html"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
import partials as P
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {
  "index": ("Fine Touch Services | Lawn, Landscape & Hardscape · Indianapolis", "Expert lawn care, landscaping and hardscaping across Fishers, Carmel, Noblesville and greater Indianapolis.", "home"),
  "about": ("About Fine Touch Services | Our Team", "Meet the Fine Touch team: locally owned landscapers serving Indianapolis and the northern suburbs since 2018.", "about"),
}
for name, (title, desc, active) in PAGES.items():
    body = open(os.path.join(ROOT, "src", name + ".html"), encoding="utf-8").read()
    for k in ("QUOTE", "PHONE", "TEL", "LIVE"):
        body = body.replace("{{" + k + "}}", getattr(P, k))
    body = body.replace("{{EDGE}}", P.EDGE.format(cls="")).replace("{{EDGE_STONE}}", P.EDGE.format(cls="to-stone")).replace("{{EDGE_FOREST}}", P.EDGE.format(cls="to-forest"))
    open(os.path.join(ROOT, name + ".html"), "w", encoding="utf-8").write(P.head(title, desc) + P.header(active) + body + P.footer())
    print("built", name + ".html")
