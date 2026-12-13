/* Shared code for the Ambre Blends concept: scents, catalog, header/footer, bag. */
(function () {
  const IMG = 'https://cdn.shopify.com/s/files/1/1159/2972/';
  const STORE_KEY = 'ambre-catalog-v1';

  // Scent colours (from the brand): Omega white, Alpha black, Ambre brown, Ahnu purple,
  // Invoke green, Solace blue, Unmasque orange. `ink` is a readable text shade of each.
  // Scent profiles: copy condensed from the current product descriptions.
  const SCENTS = {
    Ambre:    { color: '#7B4A2B', ink: '#7B4A2B', mood: 'Subtle · smoky · flirtatious', blurb: 'The original. A proprietary blend, deep like precious woods yet fresh and clean, with a slightly smoky undertone.' },
    Omega:    { color: '#F7F4EE', ink: '#8C857A', glow: '#E6DCC8', mood: 'Velvety · tea-like · opulent', blurb: 'A velvety heart with exotic fruity-floral undertones and a warm, earthy dry-down. Quietly complex.', isNew: true,
                notes: { Heart: 'Champaca', Base: 'Osmanthus · Copal santo', Foundation: 'Ambre Essence' } },
    Alpha:    { color: '#1C1A19', ink: '#1C1A19', mood: 'Precious woods · sensual', blurb: 'The most precious woods infused with our sensual Ambre Essence. Sensuously uncensored.' },
    Invoke:   { color: '#5B8A4A', ink: '#4C7A3C', mood: 'Sun-kissed · floral · warm', blurb: 'Sweet and uplifting over musky, woodsy warmth, like walking sun-kissed through a garden of exotic blooms.' },
    Solace:   { color: '#3F6E9E', ink: '#3F6E9E', mood: 'Woodsy musk · calming', blurb: 'A calming, peaceful blend. Warm and deep, a woodsy musk with a slightly sweet undertone.' },
    Unmasque: { color: '#E07A2E', ink: '#B95E17', mood: 'Earthy · warm · smooth', blurb: 'Our original Ambre Essence unified with 13 essential oils: earthy and warm with a sweet, smooth undertone.' },
    Ahnu:     { color: '#6E4A92', ink: '#6E4A92', mood: 'Fresh · grounding · rain', blurb: 'Fresh and spiritual, like sweet earth after a summer rain shower. Grounds and enlightens at once.' },
  };
  // Verbatim excerpts from ambreblends.com/pages/testimonials (shortened with …), first name + initial.
  const TESTIMONIALS = [
    { q: 'I am not one who enjoys a powerful scent. Ambre blends is so subtle! One of my favorites!', who: 'Natalie S.', scent: 'Ambre', about: 'Ambre Essence' },
    { q: 'When I get to work, I can hear all the other nurses saying “who smells good”? And it is not an overbearing scent, just a subtle aroma when you walk by them.', who: 'Lisa C.', scent: 'Ambre', about: 'Ambre Oil Essence' },
    { q: 'If peace smelled like anything it would be Solace. I’m so in love.', who: 'Kristin S.', scent: 'Solace', about: 'Solace Essence' },
    { q: 'As a guy, I am surprised how many compliments I get while wearing Ambre Blends fragrances! … The fragrance is never overpowering, always just right.', who: 'Tim P.', scent: null, about: 'Oils & Skin Tonic' },
    { q: 'I bought the sample pack to see which scent I loved the most. They are honestly all so good but my favorite is the Ahnu!', who: 'Heidi R.', scent: 'Ahnu', about: 'Signature Sample Pack' },
    { q: 'It’s the ONLY natural deodorant that leaves me smelling great the entire day, even after a workout!', who: 'Allison S.', scent: 'Ahnu', about: 'Ahnu Natural Deodorant' },
    { q: 'Unmasque is like nothing I’ve ever smelled before! … I’ve got all three of my sisters hooked!', who: 'April W.', scent: 'Unmasque', about: 'Unmasque Essence' },
    { q: 'When I’m feeling “feisty” I go for the Unmasque … I don’t think I’ll ever stop wearing Ambre Blends!', who: 'Courtney M.', scent: 'Unmasque', about: 'Ambre & Unmasque' },
    { q: 'I had both male and female customers ask me what I was wearing. I told them it’s an all natural scent called Invoke …', who: 'Chelsea W.', scent: 'Invoke', about: 'Invoke Essence' },
  ];
  const FEATURED_QUOTE = { q: 'Not a day goes by that I don’t wear my Ambre Oil! AND everyday I bet my husband $1 that I’ll get stopped in the street to be told, “you smell SO GOOD!”', who: 'Rebekah T.' };
  const CATEGORIES = {
    fragrance: 'Fragrance', body: 'Body & Skin', mens: 'For Him', gifts: 'Gifts & Sets', home: 'Home',
  };

  // Catalog: the published file, unless the SKU manager saved edits in this browser.
  function loadCatalog() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return JSON.parse(JSON.stringify(window.AMBRE_CATALOG || []));
  }
  function saveCatalog(cat) { localStorage.setItem(STORE_KEY, JSON.stringify(cat)); }
  function resetCatalog() { localStorage.removeItem(STORE_KEY); }
  function hasLocalEdits() { return !!localStorage.getItem(STORE_KEY); }

  function img(src, w) {
    if (!src) return '';
    if (!/cdn\.shopify\.com/.test(src)) return src;
    return src + (src.includes('?') ? '&' : '?') + 'width=' + (w || 600);
  }
  const money = n => '$' + Number(n).toFixed(n % 1 ? 2 : 0);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Bag (demo only)
  const bagCount = () => Number(localStorage.getItem('ambre-bag') || 0);
  function addToBag(label) {
    localStorage.setItem('ambre-bag', bagCount() + 1);
    document.querySelectorAll('.bag span').forEach(s => (s.textContent = bagCount()));
    toast(label + ' added. In the live store, checkout runs through Shopify.');
  }
  let tt;
  function toast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200);
  }

  // In-page confirm (the built-in confirm() is blocked inside some hosts, e.g. claude.ai previews).
  function ask(msg, yes) {
    return new Promise(res => {
      const d = document.createElement('div');
      d.className = 'ask';
      d.innerHTML = '<div role="dialog" aria-modal="true"><p></p><div><button class="sbtn" data-a="0">Cancel</button><button class="sbtn dark" data-a="1"></button></div></div>';
      d.querySelector('p').textContent = msg;
      d.querySelector('[data-a="1"]').textContent = yes || 'OK';
      d.onclick = e => { const a = e.target.dataset.a; if (a !== undefined || e.target === d) { d.remove(); res(a === '1'); } };
      document.body.appendChild(d); d.querySelector('[data-a="1"]').focus();
    });
  }

  function header(active) {
    const a = k => (k === active ? ' class="on"' : '');
    return `
<div class="announce">Handcrafted in Indianapolis · <b>New: Omega Natural Solid Essence</b></div>
<header class="site"><div class="wrap">
  <button class="menu-btn" aria-label="Menu" onclick="document.querySelector('.nav').classList.toggle('open')">☰</button>
  <nav class="nav">
    <a href="shop.html"${a('shop')}>Shop</a>
    <a href="index.html#essences">Essences</a>
    <a href="index.html#finder">Scent Finder</a>
    <a href="index.html#story"${a('story')}>Our Story</a>
    <a class="show-sm" href="stores.html">Store Locator</a>
    <a class="show-sm" href="contact.html">Contact</a>
  </nav>
  <a class="logo" href="index.html"><img src="https://cdn.shopify.com/s/files/1/1159/2972/files/logo-ambre-blends_175x.png" alt="Ambre Blends"></a>
  <div class="tools">
    <button class="search-btn" type="button" aria-label="Search" onclick="AB.openSearch()">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="hide-sm">Search</span></button>
    <a class="hide-sm" href="stores.html"${a('stores')}>Store Locator</a>
    <a class="hide-sm" href="https://ambreblends.com/account">Account</a>
    <a class="bag" href="#" onclick="event.preventDefault();AB.toast('Demo bag: ' + AB.bagCount() + ' item(s). In the live store this opens the Shopify cart.')">Bag <span>${bagCount()}</span></a>
  </div>
</div></header>`;
  }
  function footer() {
    return `
<footer class="site"><div class="wrap">
  <div class="grid">
    <div class="news">
      <h3>Join the Ambre circle</h3>
      <p>New essences, restocks and Ambre Rewards news. A few emails a month, never more.</p>
      <form onsubmit="event.preventDefault(); AB.toast('Thanks! (Demo: in the live store this connects to Shopify Email or Klaviyo.)')">
        <input type="email" placeholder="Your email" required><button>Join</button>
      </form>
    </div>
    <div><h4>Shop</h4><ul>
      <li><a href="shop.html#cat-fragrance">Fragrance</a></li><li><a href="shop.html#cat-body">Body &amp; Skin</a></li>
      <li><a href="shop.html#cat-mens">For Him</a></li><li><a href="shop.html#cat-gifts">Gifts &amp; Sets</a></li>
      <li><a href="shop.html#cat-gifts">Gift Certificates</a></li></ul></div>
    <div><h4>Ambre Blends</h4><ul>
      <li><a href="index.html#story">About</a></li><li><a href="reviews.html">Testimonials</a></li><li><a href="press.html">Press</a></li>
      <li><a href="rewards.html">Ambre Rewards</a></li><li><a href="stores.html">Store Locator</a></li><li><a href="https://ambreblendswholesale.com/inquiry">Wholesale</a></li></ul></div>
    <div><h4>Help</h4><ul>
      <li><a href="faq.html">FAQ</a></li><li><a href="policies.html">Shipping &amp; Policies</a></li><li><a href="contact.html">Contact</a></li>
      <li><a href="https://instagram.com/ambreblends">Instagram</a></li><li><a href="https://facebook.com/ambreblends">Facebook</a></li></ul></div>
  </div>
  <div class="base"><span>© Ambre Blends · Handcrafted in Indianapolis, Indiana</span><span>Women-owned · Vegan · Plant-based botanicals</span></div>
</div></footer>
<div class="concept">Design concept, not the live store <a href="admin.html">SKU manager →</a></div>`;
  }
  // ---------- Site search (products, scents, SKUs and help pages) ----------
  const PAGES = [
    ['Store Locator', 'stores.html', 'store locator find near me shop retail where buy map salon boutique stockist'],
    ['FAQ', 'faq.html', 'faq questions how to apply wear refill pump soap shave deodorant spritzer clogged skin tonic scent immunity natural'],
    ['Shipping & Policies', 'policies.html', 'shipping policy policies returns refund exchange damaged lost package international order processing tracking'],
    ['Contact us', 'contact.html', 'contact email help question message customer service'],
    ['Ambre Rewards', 'rewards.html', 'rewards points loyalty discount program earn redeem'],
    ['Testimonials', 'reviews.html', 'testimonials reviews customers stories'],
    ['Press', 'press.html', 'press magazine media news featured'],
    ['Wholesale inquiries', 'https://ambreblendswholesale.com/inquiry', 'wholesale retailer stock carry sell boutique salon spa'],
    ['Our story', 'index.html#story', 'about story company women owned indianapolis team'],
    ['Scent finder quiz', 'index.html#finder', 'quiz finder which scent help choose recommend'],
  ];
  let searchCat = null;
  function searchIndex() {
    if (!searchCat) searchCat = loadCatalog().filter(p => p.status !== 'draft').map(p => ({
      p, hay: [p.title, p.scent, p.typeName, CATEGORIES[p.category], p.description, ...p.variants.map(v => v.sku + ' ' + v.label)].join(' ').toLowerCase() }));
    return searchCat;
  }
  function runSearch(q) {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length) return { products: [], scents: [], pages: [] };
    const all = h => words.every(w => h.includes(w));
    const products = searchIndex().filter(x => all(x.hay)).map(x => {
      const t = x.p.title.toLowerCase();
      const score = (t.startsWith(words[0]) ? 0 : t.includes(words[0]) ? 1 : 2) + (x.p.variants.some(v => v.sku.toLowerCase() === q.toLowerCase().trim()) ? -3 : 0);
      return { p: x.p, score };
    }).sort((a, b) => a.score - b.score).map(x => x.p);
    const scents = Object.keys(SCENTS).filter(s => all((s + ' ' + SCENTS[s].mood + ' essence scent').toLowerCase()));
    const pages = PAGES.filter(([t, , k]) => all((t + ' ' + k).toLowerCase()));
    return { products, scents, pages };
  }
  function openSearch() {
    let el = document.getElementById('site-search');
    if (!el) {
      el = document.createElement('div');
      el.id = 'site-search'; el.className = 'site-search';
      el.innerHTML = `<div class="ss-panel" role="dialog" aria-label="Search">
        <form class="ss-bar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input type="text" enterkeyhint="search" placeholder="Search products, scents, SKUs or help…" aria-label="Search the site" autocomplete="off">
          <button type="button" class="ss-x" aria-label="Close search">×</button></form>
        <div class="ss-results"></div></div>`;
      document.body.appendChild(el);
      const input = el.querySelector('input'), res = el.querySelector('.ss-results');
      const close = () => el.classList.remove('on');
      el.addEventListener('click', e => { if (e.target === el) close(); });
      el.querySelector('.ss-x').onclick = close;
      const render = () => {
        const q = input.value;
        if (!q.trim()) {
          res.innerHTML = `<div class="ss-sec"><h5>Popular</h5><div class="ss-chips">${['Omega', 'Sample pack', 'Deodorant', 'Gift sets', 'Store locator', 'Refill']
            .map(t => `<button type="button" data-q="${t}">${t}</button>`).join('')}</div></div>`;
        } else {
          const r = runSearch(q);
          const row = (href, img, title, sub) => `<a class="ss-row" href="${href}">${img}<span><b>${esc(title)}</b><small>${esc(sub)}</small></span></a>`;
          res.innerHTML = (r.scents.length ? `<div class="ss-sec"><h5>Scents</h5>${r.scents.map(s => row('shop.html#scent-' + s,
              `<i class="ss-dot" style="background:${SCENTS[s].color}"></i>`, s + ' Essence', SCENTS[s].mood)).join('')}</div>` : '') +
            (r.products.length ? `<div class="ss-sec"><h5>Products <span>${r.products.length}</span></h5>${r.products.slice(0, 7).map(p => row('shop.html#open-' + p.id,
              `<img src="${img(p.image, 120)}" alt="">`, p.title, (p.variants.length > 1 ? 'from ' : '') + money(Math.min(...p.variants.map(v => v.price))) + ' · ' + p.variants.map(v => v.sku).join(', '))).join('')}
              ${r.products.length > 7 ? `<a class="ss-all" href="shop.html#q-${encodeURIComponent(q.trim())}">See all ${r.products.length} products →</a>` : ''}</div>` : '') +
            (r.pages.length ? `<div class="ss-sec"><h5>Help &amp; info</h5>${r.pages.map(([t, h]) => row(h, '<i class="ss-dot pg">→</i>', t, '')).join('')}</div>` : '') ||
            `<p class="ss-empty">No results for “${esc(q)}”. Try a scent name, a product type like “mist”, or a SKU.</p>`;
        }
        res.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { input.value = b.dataset.q; render(); input.focus(); });
        res.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
      };
      input.oninput = render;
      el.querySelector('form').onsubmit = e => {
        e.preventDefault();
        const first = res.querySelector('a.ss-row, a.ss-all');
        if (first) { close(); location.href = first.getAttribute('href'); }
      };
      el._render = render;
    }
    el.classList.add('on');
    el._render();
    el.querySelector('input').focus();
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const el = document.getElementById('site-search'); if (el) el.classList.remove('on'); }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); }
  });

  function mount(active) {
    document.getElementById('header').outerHTML = header(active);
    document.getElementById('footer').outerHTML = footer();
  }

  window.AB = { openSearch, bagCount, ask, IMG, SCENTS, TESTIMONIALS, FEATURED_QUOTE, CATEGORIES, loadCatalog, saveCatalog, resetCatalog, hasLocalEdits, img, money, esc, addToBag, toast, mount };
})();
