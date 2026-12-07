/* Shared code for the Ambre Blends concept: scents, catalog, header/footer, bag. */
(function () {
  const IMG = 'https://cdn.shopify.com/s/files/1/1159/2972/';
  const STORE_KEY = 'ambre-catalog-v1';

  // Scent profiles: copy condensed from the current product descriptions.
  const SCENTS = {
    Ambre:    { color: '#B5773B', mood: 'Subtle · smoky · flirtatious', blurb: 'The original. A proprietary blend, deep like precious woods yet fresh and clean, with a slightly smoky undertone.' },
    Omega:    { color: '#6B4466', mood: 'Velvety · tea-like · opulent', blurb: 'A velvety heart with exotic fruity-floral undertones and a warm, earthy dry-down. Quietly complex.', isNew: true,
                notes: { Heart: 'Champaca', Base: 'Osmanthus · Copal santo', Foundation: 'Ambre Essence' } },
    Alpha:    { color: '#4A3326', mood: 'Precious woods · sensual', blurb: 'The most precious woods infused with our sensual Ambre Essence. Sensuously uncensored.' },
    Invoke:   { color: '#C98A5E', mood: 'Sun-kissed · floral · warm', blurb: 'Sweet and uplifting over musky, woodsy warmth, like walking sun-kissed through a garden of exotic blooms.' },
    Solace:   { color: '#8C7560', mood: 'Woodsy musk · calming', blurb: 'A calming, peaceful blend. Warm and deep, a woodsy musk with a slightly sweet undertone.' },
    Unmasque: { color: '#9A5B3A', mood: 'Earthy · warm · smooth', blurb: 'Our original Ambre Essence unified with 13 essential oils: earthy and warm with a sweet, smooth undertone.' },
    Ahnu:     { color: '#6F8A70', mood: 'Fresh · grounding · rain', blurb: 'Fresh and spiritual, like sweet earth after a summer rain shower. Grounds and enlightens at once.' },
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
  </nav>
  <a class="logo" href="index.html"><img src="https://cdn.shopify.com/s/files/1/1159/2972/files/logo-ambre-blends_175x.png" alt="Ambre Blends"></a>
  <div class="tools">
    <a class="hide-sm" href="#">Store Locator</a>
    <a class="hide-sm" href="#">Account</a>
    <a class="bag" href="#">Bag <span>${bagCount()}</span></a>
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
      <li><a href="index.html#story">About</a></li><li><a href="#">Testimonials</a></li><li><a href="#">Press</a></li>
      <li><a href="#">Ambre Rewards</a></li><li><a href="#">Store Locator</a></li><li><a href="#">Wholesale</a></li></ul></div>
    <div><h4>Help</h4><ul>
      <li><a href="#">FAQ</a></li><li><a href="#">Shipping &amp; Policies</a></li><li><a href="#">Contact</a></li>
      <li><a href="https://instagram.com/ambreblends">Instagram</a></li><li><a href="https://facebook.com/ambreblends">Facebook</a></li></ul></div>
  </div>
  <div class="base"><span>© Ambre Blends · Handcrafted in Indianapolis, Indiana</span><span>Women-owned · Vegan · Plant-based botanicals</span></div>
</div></footer>
<div class="concept">Design concept, not the live store <a href="admin.html">SKU manager →</a></div>`;
  }
  function mount(active) {
    document.getElementById('header').outerHTML = header(active);
    document.getElementById('footer').outerHTML = footer();
  }

  window.AB = { ask, IMG, SCENTS, TESTIMONIALS, FEATURED_QUOTE, CATEGORIES, loadCatalog, saveCatalog, resetCatalog, hasLocalEdits, img, money, esc, addToBag, toast, mount };
})();
