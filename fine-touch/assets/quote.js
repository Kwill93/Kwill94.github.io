// Three-step quote form (concept demo: validates and shows a thank-you, sends nothing).
(() => {
  const form = document.getElementById('quote-form');
  if (!form) return;
  const panels = [...form.querySelectorAll('.step-panel')];
  const dots = [...document.querySelectorAll('.progress li')];
  let step = 1;

  // Pre-select a service from ?service=...
  const want = new URLSearchParams(location.search).get('service');
  if (want) form.querySelectorAll('input[name="services"]').forEach(i => { if (i.value === want) i.checked = true; });

  const show = n => {
    step = n;
    panels.forEach(p => p.classList.toggle('active', +p.dataset.step === n));
    dots.forEach((d, i) => { d.classList.toggle('active', i + 1 === n); d.classList.toggle('done', i + 1 < n); });
    const p = panels.find(p => +p.dataset.step === n);
    const first = p && p.querySelector('input:not([type=hidden]), textarea, select, [tabindex]');
    if (first) first.focus({ preventScroll: true });
    document.querySelector('.form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const flag = (key, bad) => form.querySelector(`.err[data-for="${key}"]`).classList.toggle('on', bad);
  const mark = el => { const bad = !el.checkValidity() || (el.required && !el.value.trim()); el.classList.toggle('invalid', bad); return !bad; };

  const valid = n => {
    if (n === 1) {
      const ok = !!form.querySelector('input[name="services"]:checked');
      flag('services', !ok); return ok;
    }
    if (n === 2) {
      const ok = [...panels[1].querySelectorAll('input')].map(mark).every(Boolean);
      flag('contact', !ok); return ok;
    }
    if (n === 3) {
      const ok = [form.details, form.source, form.privacy].map(el => el.type === 'checkbox' ? el.checked : mark(el)).every(Boolean);
      flag('details', !ok); return ok;
    }
    return true;
  };

  form.addEventListener('click', e => {
    if (e.target.closest('.next') && valid(step)) show(step + 1);
    if (e.target.closest('.prev')) show(step - 1);
  });
  form.addEventListener('input', e => { if (e.target.classList.contains('invalid')) mark(e.target); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!valid(3)) return;
    form.querySelector('[data-name]').textContent = form.first.value.trim() || 'there';
    form.querySelector('[data-method]').textContent = form.elements.contact_method.value.toLowerCase();
    document.querySelector('.progress').hidden = true;
    show(4);
  });
})();
