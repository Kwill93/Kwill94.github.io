// Emily Ventura Designs — small progressive enhancements (site works without JS)
(function () {
  var body = document.body;
  var hero = document.querySelector('.hero, .contact-page__img');

  // Corner nav turns cream while it sits over the hero photo
  function onScroll() {
    var y = window.scrollY;
    body.classList.toggle('scrolled', y > 40);
    if (hero && hero.classList.contains('hero')) {
      body.classList.toggle('on-photo', y < hero.offsetHeight - 80);
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Reveal-on-scroll
  var els = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    els.forEach(function (el) { io.observe(el); });
  } else {
    els.forEach(function (el) { el.classList.add('in'); });
  }

  // Gentle parallax on full-bleed images
  var bleeds = document.querySelectorAll('.bleed img');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (bleeds.length && !reduce) {
    var tick = false;
    window.addEventListener('scroll', function () {
      if (tick) return; tick = true;
      requestAnimationFrame(function () {
        bleeds.forEach(function (img) {
          var r = img.parentElement.getBoundingClientRect();
          var p = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
          p = Math.max(-1, Math.min(1, p));
          img.style.transform = 'translateY(' + (p * -6) + '%)';
        });
        tick = false;
      });
    }, { passive: true });
  }

  // Portfolio lightbox
  var figs = Array.prototype.slice.call(document.querySelectorAll('.stream figure'));
  if (!figs.length) return;
  var lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  lb.setAttribute('aria-label', 'Photo viewer');
  lb.innerHTML = '<img alt=""><button class="lb-close" aria-label="Close">Close</button>' +
    '<button class="lb-prev" aria-label="Previous photo">&larr;</button>' +
    '<button class="lb-next" aria-label="Next photo">&rarr;</button><span class="lb-count label"></span>';
  body.appendChild(lb);
  var big = lb.querySelector('img'), count = lb.querySelector('.lb-count'), i = 0;

  function show(n) {
    i = (n + figs.length) % figs.length;
    var src = figs[i].querySelector('img');
    big.src = src.getAttribute('data-full') || src.src;
    big.alt = src.alt;
    count.textContent = (i + 1) + ' / ' + figs.length;
  }
  function open(n) { show(n); lb.classList.add('open'); body.style.overflow = 'hidden'; lb.querySelector('.lb-close').focus(); }
  function close() { lb.classList.remove('open'); body.style.overflow = ''; figs[i].focus(); }

  figs.forEach(function (f, n) {
    f.tabIndex = 0;
    f.addEventListener('click', function () { open(n); });
    f.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n); } });
  });
  lb.querySelector('.lb-close').addEventListener('click', close);
  lb.querySelector('.lb-prev').addEventListener('click', function (e) { e.stopPropagation(); show(i - 1); });
  lb.querySelector('.lb-next').addEventListener('click', function (e) { e.stopPropagation(); show(i + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb) close(); });
  document.addEventListener('keydown', function (e) {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(i - 1);
    if (e.key === 'ArrowRight') show(i + 1);
  });
})();
