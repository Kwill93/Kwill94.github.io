/* TickerBoard — live stock tracker.
 * Live mode: Finnhub WebSocket (real-time US trades) + REST /quote (open, high, low, prev close).
 * Demo mode: clearly-labelled simulated prices so the page works without a key.
 * Everything the user enters (key, watchlist, holdings, alerts) stays in localStorage. */
(() => {
  'use strict';

  const API = 'https://finnhub.io/api/v1';
  const WS = 'wss://ws.finnhub.io';
  const DEFAULTS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'SPY', 'QQQ'];
  const MAX_SYMBOLS = 40; // Finnhub free WebSocket limit is 50 subscriptions
  const BUCKET_MS = 10_000; // chart resolution
  const QUOTE_REFRESH_MS = 60_000;

  // ---------- Storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('tb.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('tb.' + k, JSON.stringify(v)); } catch { /* quota */ } },
    del(k) { localStorage.removeItem('tb.' + k); },
  };

  // ---------- Time helpers (US/Eastern) ----------
  const etFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23',
  });
  function etParts(ms = Date.now()) {
    const p = {};
    for (const { type, value } of etFmt.formatToParts(new Date(ms))) p[type] = value;
    return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second, wd: p.weekday };
  }
  function etToMs(ref, h, min) { // ms for h:min ET on the ET date of `ref`
    const p = etParts(ref);
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ref / 1000) * 1000;
    return Date.UTC(p.y, p.m - 1, p.d, h, min) - offset;
  }
  const etDateKey = (ms = Date.now()) => { const p = etParts(ms); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
  function marketSession(ms = Date.now()) {
    const p = etParts(ms);
    if (p.wd === 'Sat' || p.wd === 'Sun') return 'closed';
    const t = p.h * 60 + p.min;
    if (t >= 570 && t < 960) return 'open';
    if (t >= 240 && t < 570) return 'pre';
    if (t >= 960 && t < 1200) return 'after';
    return 'closed';
  }
  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

  // ---------- State ----------
  const state = {
    key: store.get('key', ''),
    mode: 'demo',
    symbols: store.get('watch', DEFAULTS.slice()),
    holdings: store.get('hold', {}),
    alerts: store.get('alerts', []),
    names: store.get('names', {}),
    notify: store.get('notify', false),
    data: {},
    selected: null,
    sort: { key: null, asc: false },
    lastUpdate: 0,
  };
  state.selected = state.symbols[0] || null;

  const today = etDateKey();
  const savedSeries = store.get('series', null);
  const seriesCache = savedSeries && savedSeries.date === today ? savedSeries.data : {};

  function d(sym) {
    if (!state.data[sym]) state.data[sym] = { price: null, prev: null, open: null, high: null, low: null, series: seriesCache[sym] || [], dir: 0, bad: false };
    return state.data[sym];
  }

  // ---------- Formatting ----------
  const fmtP = (v) => v == null || !isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 });
  const fmtMoney = (v) => v == null || !isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const signed = (v, f) => v == null || !isFinite(v) ? '—' : (v > 0 ? '▲ +' : v < 0 ? '▼ −' : '') + f(Math.abs(v));
  const pctS = (v) => signed(v, (x) => x.toFixed(2) + '%');
  const chgS = (v) => signed(v, fmtP);
  const moneyS = (v) => v == null || !isFinite(v) ? '—' : (v > 0 ? '▲ +' : v < 0 ? '▼ ' : '') + fmtMoney(v);
  const cls = (v) => v > 0 ? 'up' : v < 0 ? 'down' : '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  function change(sym) {
    const x = d(sym);
    if (x.price == null || !x.prev) return { chg: null, pct: null };
    return { chg: x.price - x.prev, pct: (x.price - x.prev) / x.prev * 100 };
  }

  // ---------- Price updates ----------
  const dirty = new Set();
  function pushPoint(x, t, p) {
    const s = x.series;
    const b = Math.floor(t / BUCKET_MS) * BUCKET_MS;
    if (s.length && s[s.length - 1][0] === b) s[s.length - 1][1] = p;
    else if (!s.length || b > s[s.length - 1][0]) { s.push([b, p]); if (s.length > 3000) s.shift(); }
  }
  function onPrice(sym, p, t = Date.now()) {
    const x = d(sym);
    if (!(p > 0)) return;
    if (x.lastTs && t < x.lastTs) return; // never let an older quote overwrite a newer trade
    x.lastTs = t;
    x.dir = x.price == null ? 0 : Math.sign(p - x.price);
    x.price = p;
    if (x.high == null || p > x.high) x.high = p;
    if (x.low == null || p < x.low) x.low = p;
    if (etDateKey(t) === today) pushPoint(x, t, p);
    x.bad = false;
    state.lastUpdate = Date.now();
    dirty.add(sym);
    if (Date.now() - t < 120_000) checkAlerts(sym, p);
  }
  function onQuote(sym, q) {
    const x = d(sym);
    if (!q || (!q.c && !q.pc)) { x.bad = true; dirty.add(sym); return; }
    x.prev = q.pc || x.prev;
    x.open = q.o || x.open;
    if (q.h) x.high = Math.max(q.h, x.high ?? -Infinity);
    if (q.l) x.low = Math.min(q.l, x.low ?? Infinity);
    const t = q.t ? q.t * 1000 : Date.now();
    // Free tier has no intraday candles: anchor the chart with the open if we have no history yet.
    if (!x.series.length && q.o && etDateKey(t) === today) {
      const openMs = etToMs(t, 9, 30);
      if (openMs < t) pushPoint(x, openMs, q.o);
    }
    onPrice(sym, q.c, t);
    dirty.add(sym);
  }

  // ---------- Alerts ----------
  function checkAlerts(sym, p) {
    let changed = false;
    for (const a of state.alerts) {
      if (a.sym !== sym || a.fired) continue;
      if ((a.dir === 'above' && p >= a.price) || (a.dir === 'below' && p <= a.price)) {
        a.fired = Date.now(); changed = true;
        const msg = `${sym} ${a.dir === 'above' ? 'rose above' : 'fell below'} ${fmtP(a.price)} — now ${fmtP(p)}${state.mode === 'demo' ? ' (demo data)' : ''}`;
        toast('🔔 ' + msg);
        if (state.notify && 'Notification' in window && Notification.permission === 'granted') {
          try { new Notification('TickerBoard alert', { body: msg }); } catch { /* ignore */ }
        }
      }
    }
    if (changed) { store.set('alerts', state.alerts); if (sym === state.selected) renderAlerts(); }
  }
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }

  // ---------- Finnhub (live) ----------
  const queue = [];
  let queueBusy = false;
  function api(path) {
    return new Promise((resolve, reject) => { queue.push({ path, resolve, reject }); runQueue(); });
  }
  async function runQueue() {
    if (queueBusy) return;
    queueBusy = true;
    while (queue.length) {
      const job = queue.shift();
      try {
        const sep = job.path.includes('?') ? '&' : '?';
        const r = await fetch(`${API}${job.path}${sep}token=${encodeURIComponent(state.key)}`);
        if (r.status === 429) { queue.unshift(job); await sleep(10_000); continue; }
        if (r.status === 401 || r.status === 403) { setFeed('bad', 'Invalid API key'); job.reject(new Error('auth')); queue.length = 0; break; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        job.resolve(await r.json());
      } catch (e) { job.reject(e); }
      await sleep(1050); // stay under 60 calls/min
    }
    queueBusy = false;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function fetchQuote(sym) {
    try { onQuote(sym, await api(`/quote?symbol=${encodeURIComponent(sym)}`)); } catch { /* shown via feed status */ }
  }
  async function fetchName(sym) {
    if (state.names[sym] || sym.includes(':')) return;
    try {
      const p = await api(`/stock/profile2?symbol=${encodeURIComponent(sym)}`);
      if (p && p.name) { state.names[sym] = p.name; store.set('names', state.names); dirty.add(sym); renderDetailHead(); }
    } catch { /* ETFs often have no profile */ }
  }

  let quoteTimer = null;
  async function quoteLoop() {
    clearTimeout(quoteTimer);
    if (state.mode !== 'live') return;
    const started = Date.now();
    const syms = [state.selected, ...state.symbols.filter((s) => s !== state.selected)].filter(Boolean);
    for (const s of syms) { if (state.mode !== 'live') return; await fetchQuote(s); }
    for (const s of syms) if (!state.names[s]) fetchName(s);
    quoteTimer = setTimeout(quoteLoop, Math.max(5000, QUOTE_REFRESH_MS - (Date.now() - started)));
  }

  let ws = null, wsRetry = 0, wsTimer = null;
  function connectWS() {
    if (state.mode !== 'live') return;
    try { ws && ws.close(); } catch { /* */ }
    setFeed('warn', 'Connecting…');
    ws = new WebSocket(`${WS}?token=${encodeURIComponent(state.key)}`);
    const sock = ws;
    sock.onopen = () => {
      wsRetry = 0;
      state.symbols.forEach((s) => sock.send(JSON.stringify({ type: 'subscribe', symbol: s })));
      setFeed('ok', 'Live');
    };
    sock.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'trade' && Array.isArray(m.data)) {
        const last = {};
        for (const tr of m.data) if (!last[tr.s] || tr.t >= last[tr.s].t) last[tr.s] = tr;
        for (const s in last) if (state.symbols.includes(s)) onPrice(s, last[s].p, last[s].t);
      } else if (m.type === 'error') {
        setFeed('bad', m.msg || 'Feed error');
      }
    };
    sock.onclose = () => {
      if (sock !== ws || state.mode !== 'live') return;
      setFeed('warn', 'Reconnecting…');
      clearTimeout(wsTimer);
      wsTimer = setTimeout(connectWS, Math.min(30_000, 1000 * 2 ** wsRetry++));
    };
  }
  function wsSend(type, sym) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type, symbol: sym })); }

  async function searchSymbols(q) {
    if (state.mode !== 'live') {
      const all = Object.keys(DEMO_BASE);
      return all.filter((s) => s.startsWith(q)).slice(0, 8).map((s) => ({ symbol: s, description: DEMO_NAMES[s] || '' }));
    }
    try {
      const r = await api(`/search?q=${encodeURIComponent(q)}`);
      return (r.result || []).filter((x) => !x.symbol.includes('.') || x.symbol === q).slice(0, 10);
    } catch { return []; }
  }

  // ---------- Demo mode (simulated) ----------
  const DEMO_BASE = { AAPL: 232, MSFT: 428, NVDA: 141, AMZN: 207, GOOGL: 172, META: 585, TSLA: 338, SPY: 598, QQQ: 512, AMD: 137, NFLX: 885, JPM: 240, V: 312, DIS: 115, KO: 62, COST: 935, INTC: 24, PLTR: 66, UBER: 72 };
  const DEMO_NAMES = { AAPL: 'Apple Inc', MSFT: 'Microsoft Corp', NVDA: 'NVIDIA Corp', AMZN: 'Amazon.com Inc', GOOGL: 'Alphabet Inc', META: 'Meta Platforms Inc', TSLA: 'Tesla Inc', SPY: 'SPDR S&P 500 ETF', QQQ: 'Invesco QQQ Trust', AMD: 'Advanced Micro Devices', NFLX: 'Netflix Inc', JPM: 'JPMorgan Chase & Co', V: 'Visa Inc', DIS: 'Walt Disney Co', KO: 'Coca-Cola Co', COST: 'Costco Wholesale', INTC: 'Intel Corp', PLTR: 'Palantir Technologies', UBER: 'Uber Technologies' };
  function seeded(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }
  function gauss(rnd) { return Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()); }
  function demoInit(sym) {
    const x = d(sym);
    const rnd = seeded(sym + today);
    let base = DEMO_BASE[sym];
    if (!base) { base = 20 + rnd() * 300; }
    x.prev = +(base * (1 + gauss(rnd) * 0.01)).toFixed(2);
    x.series = []; x.high = x.low = x.price = null; x.lastTs = 0;
    const now = Date.now();
    const open = etToMs(now, 9, 30), close = etToMs(now, 16, 0);
    const end = Math.min(now, close);
    let p = x.prev * (1 + gauss(rnd) * 0.006);
    x.open = +p.toFixed(2);
    if (end > open) {
      for (let t = open; t <= end; t += 60_000) {
        p *= 1 + gauss(rnd) * 0.0012;
        onPrice(sym, +p.toFixed(2), t);
      }
    } else { x.price = x.open; }
    if (!state.names[sym] && DEMO_NAMES[sym]) state.names[sym] = DEMO_NAMES[sym];
    dirty.add(sym);
  }
  let demoTimer = null;
  function demoTick() {
    if (state.mode !== 'demo') return;
    const n = Math.max(1, Math.round(state.symbols.length / 3));
    for (let i = 0; i < n; i++) {
      const s = state.symbols[Math.floor(Math.random() * state.symbols.length)];
      const x = d(s);
      if (x.price) onPrice(s, +(x.price * (1 + gauss(Math.random) * 0.0008)).toFixed(2));
    }
    demoTimer = setTimeout(demoTick, 700 + Math.random() * 600);
  }

  // ---------- Mode switching ----------
  function setFeed(kind, text) { const el = $('feedStatus'); el.className = 'pill ' + kind; el.textContent = text; }
  function stopAll() {
    clearTimeout(demoTimer); clearTimeout(quoteTimer); clearTimeout(wsTimer);
    if (ws) { const s = ws; ws = null; try { s.close(); } catch { /* */ } }
    queue.length = 0;
  }
  function start() {
    stopAll();
    state.data = {};
    state.mode = state.key ? 'live' : 'demo';
    $('demoBanner').classList.toggle('hidden', state.mode !== 'demo');
    if (state.mode === 'demo') {
      setFeed('warn', 'Demo data');
      state.symbols.forEach(demoInit);
      demoTick();
    } else {
      state.symbols.forEach((s) => d(s));
      connectWS();
      quoteLoop();
    }
    renderAll();
  }

  // ---------- Watchlist ops ----------
  function addSymbol(raw) {
    const sym = String(raw || '').trim().toUpperCase();
    if (!/^[A-Z0-9.:\-^=_]{1,24}$/.test(sym)) { toast('Not a valid symbol.'); return; }
    if (state.symbols.includes(sym)) { select(sym); return; }
    if (state.symbols.length >= MAX_SYMBOLS) { toast(`Watchlist is limited to ${MAX_SYMBOLS} symbols.`); return; }
    state.symbols.push(sym);
    store.set('watch', state.symbols);
    if (state.mode === 'demo') demoInit(sym);
    else { d(sym); wsSend('subscribe', sym); fetchQuote(sym); fetchName(sym); }
    select(sym);
    renderTable();
  }
  function removeSymbol(sym) {
    state.symbols = state.symbols.filter((s) => s !== sym);
    store.set('watch', state.symbols);
    wsSend('unsubscribe', sym);
    delete state.data[sym];
    if (state.selected === sym) state.selected = state.symbols[0] || null;
    renderAll();
  }
  function select(sym) {
    state.selected = sym;
    document.querySelectorAll('#watchBody tr').forEach((tr) => tr.classList.toggle('selected', tr.dataset.sym === sym));
    renderDetail();
  }

  // ---------- Rendering ----------
  function sortedSymbols() {
    const { key, asc } = state.sort;
    if (!key) return state.symbols.slice();
    const val = (s) => {
      const x = d(s), c = change(s), h = state.holdings[s];
      return key === 'sym' ? s : key === 'price' ? x.price : key === 'chg' ? c.chg : key === 'pct' ? c.pct : key === 'value' ? (h && x.price ? h.shares * x.price : null) : null;
    };
    return state.symbols.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const r = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return asc ? r : -r;
    });
  }

  function renderTable() {
    const body = $('watchBody');
    body.innerHTML = sortedSymbols().map((s) => `
      <tr data-sym="${esc(s)}" class="${s === state.selected ? 'selected' : ''}">
        <td class="sym"><b>${esc(s)}</b><span class="nm"></span></td>
        <td class="num price"></td>
        <td class="num chg hide-xs"></td>
        <td class="num pct"></td>
        <td class="hide-sm rng"></td>
        <td class="hide-sm"><canvas class="spark" width="96" height="30"></canvas></td>
        <td class="num hide-sm pos"></td>
        <td><button class="icon-btn" data-remove="${esc(s)}" title="Remove ${esc(s)}" aria-label="Remove ${esc(s)}">×</button></td>
      </tr>`).join('') || '<tr><td colspan="8" class="muted">Your watchlist is empty — add a symbol above.</td></tr>';
    document.querySelectorAll('#watchTable th').forEach((th) => {
      th.classList.toggle('sorted', th.dataset.sort === state.sort.key);
      th.classList.toggle('asc', th.dataset.sort === state.sort.key && state.sort.asc);
    });
    state.symbols.forEach((s) => updateRow(s, false));
  }

  function updateRow(sym, flash = true) {
    const tr = document.querySelector(`#watchBody tr[data-sym="${CSS.escape(sym)}"]`);
    if (!tr) return;
    const x = d(sym), c = change(sym), h = state.holdings[sym];
    tr.querySelector('.nm').textContent = x.bad ? 'No data for this symbol' : (state.names[sym] || '');
    const pc = tr.querySelector('.price');
    pc.textContent = fmtP(x.price);
    if (flash && x.dir) {
      pc.classList.remove('flash-up', 'flash-down'); void pc.offsetWidth;
      pc.classList.add(x.dir > 0 ? 'flash-up' : 'flash-down');
    }
    const cc = tr.querySelector('.chg'); cc.textContent = chgS(c.chg); cc.className = 'num chg hide-xs ' + cls(c.chg);
    const pp = tr.querySelector('.pct'); pp.textContent = pctS(c.pct); pp.className = 'num pct ' + cls(c.pct);
    const rg = tr.querySelector('.rng');
    if (x.high != null && x.low != null && x.price != null) {
      const pos = x.high > x.low ? (x.price - x.low) / (x.high - x.low) * 100 : 50;
      rg.innerHTML = `<div class="range" title="Day range"><i style="left:${pos.toFixed(1)}%"></i></div><div class="range-lbl"><span>${fmtP(x.low)}</span><span>${fmtP(x.high)}</span></div>`;
    } else rg.textContent = '—';
    const pos = tr.querySelector('.pos');
    if (h && h.shares > 0 && x.price) {
      const val = h.shares * x.price;
      const gain = h.cost > 0 ? (x.price - h.cost) * h.shares : null;
      pos.innerHTML = `${fmtMoney(val)}${gain != null ? `<div class="small ${cls(gain)}">${moneyS(gain)}</div>` : ''}`;
    } else pos.innerHTML = '<span class="muted">—</span>';
    drawSpark(tr.querySelector('canvas.spark'), x);
  }

  function drawSpark(cv, x) {
    const dpr = window.devicePixelRatio || 1, W = 96, H = 30;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const s = x.series;
    if (s.length < 2) return;
    let lo = Math.min(...s.map((p) => p[1])), hi = Math.max(...s.map((p) => p[1]));
    if (x.prev) { lo = Math.min(lo, x.prev); hi = Math.max(hi, x.prev); }
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad; hi += pad;
    const t0 = s[0][0], t1 = s[s.length - 1][0] || t0 + 1;
    const X = (t) => (t - t0) / Math.max(1, t1 - t0) * (W - 2) + 1;
    const Y = (v) => H - 2 - (v - lo) / (hi - lo) * (H - 4);
    if (x.prev) { g.strokeStyle = '#3a4a5f'; g.setLineDash([2, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(0, Y(x.prev)); g.lineTo(W, Y(x.prev)); g.stroke(); g.setLineDash([]); }
    const up = x.prev ? x.price >= x.prev : s[s.length - 1][1] >= s[0][1];
    g.strokeStyle = up ? '#22d37f' : '#ff5c6c'; g.lineWidth = 1.5; g.lineJoin = 'round';
    g.beginPath(); s.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); g.stroke();
  }

  function renderSummary() {
    let val = 0, day = 0, total = 0, has = false, hasCost = false;
    for (const s of state.symbols) {
      const h = state.holdings[s], x = d(s);
      if (!h || !(h.shares > 0) || !x.price) continue;
      has = true;
      val += h.shares * x.price;
      if (x.prev) day += h.shares * (x.price - x.prev);
      if (h.cost > 0) { total += h.shares * (x.price - h.cost); hasCost = true; }
    }
    $('pfValue').textContent = has ? fmtMoney(val) : '—';
    const dayPct = has && val - day ? day / (val - day) * 100 : null;
    $('pfDay').innerHTML = has ? `<span class="${cls(day)}">${moneyS(day)}${dayPct != null ? ` <span class="small">(${pctS(dayPct)})</span>` : ''}</span>` : '<span class="muted small">Add holdings in the side panel</span>';
    $('pfTotal').innerHTML = hasCost ? `<span class="${cls(total)}">${moneyS(total)}</span>` : '—';
    const ups = state.symbols.filter((s) => change(s).chg > 0).length;
    const downs = state.symbols.filter((s) => change(s).chg < 0).length;
    $('pfCount').innerHTML = `${state.symbols.length} <span class="small muted">(<span class="up">▲${ups}</span> · <span class="down">▼${downs}</span>)</span>`;
  }

  function renderTape() {
    const items = state.symbols.map((s) => {
      const x = d(s), c = change(s);
      return `<span class="tick"><b>${esc(s)}</b> ${fmtP(x.price)} <span class="${cls(c.pct)}">${pctS(c.pct)}</span></span>`;
    }).join('');
    const el = $('tape');
    el.innerHTML = items + items; // duplicated for a seamless loop
    el.style.setProperty('--dur', Math.max(20, state.symbols.length * 5) + 's');
  }

  function renderDetailHead() {
    const s = state.selected;
    $('dSym').textContent = s || '—';
    $('dName').textContent = s ? (d(s).bad ? 'No data — check the symbol' : (state.names[s] || '')) + (state.mode === 'demo' ? ' · simulated' : '') : '';
  }
  function renderDetail() {
    renderDetailHead();
    const s = state.selected;
    $('detail').classList.toggle('hidden', !s);
    if (!s) return;
    const x = d(s), c = change(s);
    $('dPrice').textContent = fmtP(x.price);
    $('dChg').innerHTML = `<span class="${cls(c.chg)}">${chgS(c.chg)} (${pctS(c.pct)})</span> <span class="muted">today</span>`;
    $('dOpen').textContent = fmtP(x.open);
    $('dHigh').textContent = fmtP(x.high);
    $('dLow').textContent = fmtP(x.low);
    $('dPrev').textContent = fmtP(x.prev);
    const h = state.holdings[s];
    if (document.activeElement !== $('hShares') && document.activeElement !== $('hCost')) {
      $('hShares').value = h ? h.shares : '';
      $('hCost').value = h && h.cost ? h.cost : '';
    }
    if (h && h.shares > 0 && x.price) {
      const v = h.shares * x.price;
      const parts = [`${h.shares} sh = <b>${fmtMoney(v)}</b>`];
      if (x.prev) parts.push(`today <span class="${cls(c.chg)}">${moneyS(h.shares * c.chg)}</span>`);
      if (h.cost > 0) { const g = (x.price - h.cost) * h.shares; parts.push(`total <span class="${cls(g)}">${moneyS(g)} (${pctS((x.price - h.cost) / h.cost * 100)})</span>`); }
      $('hSummary').innerHTML = parts.join(' · ');
    } else $('hSummary').textContent = 'Enter shares (and optionally your average cost) to track this position.';
    drawChart();
  }
  function renderAlerts() {
    const list = state.alerts.map((a, i) => ({ a, i })).filter(({ a }) => a.sym === state.selected);
    $('alertList').innerHTML = list.map(({ a, i }) => `
      <li class="${a.fired ? 'fired' : ''}">
        <span>${a.dir === 'above' ? '▲ Above' : '▼ Below'} <b>${fmtP(a.price)}</b>${a.fired ? ` · triggered ${timeFmt.format(a.fired)} ET` : ''}</span>
        <button class="icon-btn" data-alert="${i}" aria-label="Delete alert">×</button>
      </li>`).join('') || '<li class="muted">No alerts for this symbol.</li>';
  }

  // ---------- Detail chart ----------
  let hoverX = null;
  function chartGeom() {
    const s = state.selected, x = s && d(s);
    if (!x || x.series.length < 2) return null;
    const cv = $('chart');
    const W = cv.clientWidth, H = 260;
    const pts = x.series;
    const ref = pts[pts.length - 1][0];
    const t0 = Math.min(etToMs(ref, 9, 30), pts[0][0]);
    const t1 = Math.max(etToMs(ref, 16, 0), pts[pts.length - 1][0]);
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
    if (x.prev) { lo = Math.min(lo, x.prev); hi = Math.max(hi, x.prev); }
    const pad = (hi - lo) * 0.1 || hi * 0.01 || 1;
    lo -= pad; hi += pad;
    const L = 8, R = 62, T = 12, B = 26;
    return {
      x, pts, W, H, t0, t1, lo, hi, L, R, T, B,
      X: (t) => L + (t - t0) / (t1 - t0) * (W - L - R),
      Y: (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B),
    };
  }
  function niceStep(range, n) {
    const raw = range / n, mag = 10 ** Math.floor(Math.log10(raw));
    const f = raw / mag;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  }
  function drawChart() {
    const cv = $('chart');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = 260;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = H * dpr; cv.style.height = H + 'px'; }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const G = chartGeom();
    $('chartEmpty').classList.toggle('hidden', !!G);
    if (!G) { $('chartTip').classList.add('hidden'); return; }
    const { x, pts, X, Y, lo, hi, t0, t1, L, R, T, B } = G;
    g.font = '11px Inter, system-ui, sans-serif';
    // grid + y labels
    const step = niceStep(hi - lo, 4);
    g.textBaseline = 'middle'; g.textAlign = 'left';
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      const y = Math.round(Y(v)) + 0.5;
      g.strokeStyle = '#1d2734'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
      g.fillStyle = '#8a99ad'; g.fillText(fmtP(v), W - R + 6, y);
    }
    // x labels (hourly)
    g.textAlign = 'center'; g.textBaseline = 'top';
    const firstHour = Math.ceil(t0 / 3_600_000) * 3_600_000;
    for (let t = firstHour; t <= t1; t += 3_600_000) {
      const xx = X(t);
      if (xx < L + 20 || xx > W - R - 20) continue;
      g.fillStyle = '#8a99ad'; g.fillText(timeFmt.format(t), xx, H - B + 8);
    }
    // regular-session shading boundaries
    const open = etToMs(pts[pts.length - 1][0], 9, 30), close = etToMs(pts[pts.length - 1][0], 16, 0);
    g.fillStyle = 'rgba(255,255,255,0.025)';
    if (open > t0) g.fillRect(L, T, X(open) - L, H - T - B);
    if (close < t1) g.fillRect(X(close), T, W - R - X(close), H - T - B);
    // prev close
    if (x.prev) {
      const y = Math.round(Y(x.prev)) + 0.5;
      g.strokeStyle = '#5b6b80'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#8a99ad'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText('Prev close', L + 4, y - 3);
    }
    const up = x.prev ? x.price >= x.prev : pts[pts.length - 1][1] >= pts[0][1];
    const col = up ? '#22d37f' : '#ff5c6c';
    // area
    const grad = g.createLinearGradient(0, T, 0, H - B);
    grad.addColorStop(0, up ? 'rgba(34,211,127,0.18)' : 'rgba(255,92,108,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.beginPath();
    pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])));
    g.lineTo(X(pts[pts.length - 1][0]), H - B); g.lineTo(X(pts[0][0]), H - B); g.closePath();
    g.fillStyle = grad; g.fill();
    // line
    g.beginPath(); g.strokeStyle = col; g.lineWidth = 2; g.lineJoin = 'round';
    pts.forEach((p, i) => i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])));
    g.stroke();
    // last price marker + label
    const lp = pts[pts.length - 1];
    g.beginPath(); g.arc(X(lp[0]), Y(lp[1]), 4, 0, Math.PI * 2); g.fillStyle = col; g.fill();
    g.lineWidth = 2; g.strokeStyle = '#121821'; g.stroke();
    // hover crosshair
    const tip = $('chartTip');
    if (hoverX != null && hoverX >= L && hoverX <= W - R) {
      let best = pts[0], bd = Infinity;
      for (const p of pts) { const dd = Math.abs(X(p[0]) - hoverX); if (dd < bd) { bd = dd; best = p; } }
      const bx = X(best[0]), by = Y(best[1]);
      g.strokeStyle = '#5b6b80'; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(bx) + 0.5, T); g.lineTo(Math.round(bx) + 0.5, H - B); g.stroke();
      g.beginPath(); g.arc(bx, by, 5, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.strokeStyle = '#121821'; g.lineWidth = 2; g.stroke();
      const vs = x.prev ? (best[1] - x.prev) / x.prev * 100 : null;
      tip.innerHTML = `<b>${fmtP(best[1])}</b> <span class="${cls(vs)}">${vs != null ? pctS(vs) : ''}</span><br><span class="muted">${timeFmt.format(best[0])} ET</span>`;
      tip.classList.remove('hidden');
      const tw = tip.offsetWidth;
      tip.style.left = Math.min(W - tw - 4, Math.max(4, bx + 12 + tw > W ? bx - tw - 12 : bx + 12)) + 'px';
      tip.style.top = Math.max(4, by - 46) + 'px';
    } else tip.classList.add('hidden');
  }

  function renderMarket() {
    const s = marketSession();
    const el = $('marketStatus');
    const map = { open: ['ok', 'Market open'], pre: ['warn', 'Pre-market'], after: ['warn', 'After hours'], closed: ['bad', 'Market closed'] };
    el.className = 'pill ' + map[s][0];
    el.textContent = map[s][1];
    el.title = 'US equities, regular session 9:30–4:00 ET (exchange holidays not shown)';
    $('lastUpdated').textContent = state.lastUpdate ? 'Updated ' + new Date(state.lastUpdate).toLocaleTimeString() : '';
  }

  function renderAll() {
    renderTable(); renderSummary(); renderTape(); renderDetail(); renderAlerts(); renderMarket();
  }

  // Batched render loop: rows update as ticks arrive; heavier pieces on a slower cadence.
  let lastSlow = 0;
  function frame(ts) {
    if (dirty.size) {
      dirty.forEach((s) => updateRow(s));
      if (dirty.has(state.selected)) renderDetail();
      dirty.clear();
      renderSummary();
    }
    if (ts - lastSlow > 3000) {
      lastSlow = ts;
      renderTape(); renderMarket();
      if (state.sort.key) renderTable();
    }
    requestAnimationFrame(frame);
  }

  // Persist today's intraday series so a reload keeps the chart (live mode only).
  setInterval(() => {
    if (state.mode !== 'live') return;
    const data = {};
    for (const s of state.symbols) if (state.data[s] && state.data[s].series.length) data[s] = state.data[s].series;
    store.set('series', { date: today, data });
  }, 15_000);

  // ---------- Events ----------
  $('watchBody').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) { e.stopPropagation(); removeSymbol(rm.dataset.remove); return; }
    const tr = e.target.closest('tr[data-sym]');
    if (tr) { select(tr.dataset.sym); renderAlerts(); }
  });
  document.querySelectorAll('#watchTable th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.sort.key === k) { if (state.sort.asc) state.sort = { key: null, asc: false }; else state.sort.asc = true; }
    else state.sort = { key: k, asc: k === 'sym' };
    renderTable();
  }));

  // Add + autocomplete
  const input = $('addInput'), sug = $('suggest');
  let sugTimer = null, sugItems = [], sugIdx = -1;
  function hideSug() { sug.classList.add('hidden'); sugItems = []; sugIdx = -1; }
  function showSug(items) {
    sugItems = items; sugIdx = -1;
    if (!items.length) return hideSug();
    sug.innerHTML = items.map((r, i) => `<li role="option" data-i="${i}"><b>${esc(r.symbol)}</b><span>${esc(r.description)}</span></li>`).join('');
    sug.classList.remove('hidden');
  }
  input.addEventListener('input', () => {
    clearTimeout(sugTimer);
    const q = input.value.trim().toUpperCase();
    if (!q) return hideSug();
    sugTimer = setTimeout(async () => { const r = await searchSymbols(q); if (input.value.trim().toUpperCase() === q) showSug(r); }, state.mode === 'live' ? 350 : 50);
  });
  input.addEventListener('keydown', (e) => {
    if (!sugItems.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sugIdx = (sugIdx + (e.key === 'ArrowDown' ? 1 : -1) + sugItems.length) % sugItems.length;
      sug.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === sugIdx));
    } else if (e.key === 'Escape') hideSug();
  });
  function pick(r) {
    if (r.description && !state.names[r.symbol]) { state.names[r.symbol] = r.description; store.set('names', state.names); }
    addSymbol(r.symbol); input.value = ''; hideSug();
  }
  sug.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(sugItems[+li.dataset.i]); } });
  input.addEventListener('blur', () => setTimeout(hideSug, 150));
  $('addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (sugIdx >= 0 && sugItems[sugIdx]) return pick(sugItems[sugIdx]);
    if (input.value.trim()) { addSymbol(input.value); input.value = ''; hideSug(); }
  });

  $('holdForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = state.selected; if (!s) return;
    const shares = parseFloat($('hShares').value), cost = parseFloat($('hCost').value);
    if (!(shares > 0)) delete state.holdings[s];
    else state.holdings[s] = { shares, cost: cost > 0 ? cost : 0 };
    store.set('hold', state.holdings);
    $('hShares').blur(); $('hCost').blur();
    updateRow(s, false); renderSummary(); renderDetail();
    toast(shares > 0 ? `Saved ${s} holding.` : `Cleared ${s} holding.`);
  });

  $('alertForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = state.selected, price = parseFloat($('aPrice').value);
    if (!s || !(price > 0)) return;
    state.alerts.push({ sym: s, dir: $('aDir').value, price, fired: 0 });
    store.set('alerts', state.alerts);
    $('aPrice').value = '';
    renderAlerts();
    if (d(s).price != null) checkAlerts(s, d(s).price);
  });
  $('alertList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-alert]'); if (!b) return;
    state.alerts.splice(+b.dataset.alert, 1);
    store.set('alerts', state.alerts);
    renderAlerts();
  });

  const cv = $('chart');
  cv.addEventListener('mousemove', (e) => { hoverX = e.offsetX; drawChart(); });
  cv.addEventListener('mouseleave', () => { hoverX = null; drawChart(); });
  cv.addEventListener('touchmove', (e) => { const r = cv.getBoundingClientRect(); hoverX = e.touches[0].clientX - r.left; drawChart(); }, { passive: true });
  cv.addEventListener('touchend', () => { hoverX = null; drawChart(); });
  window.addEventListener('resize', () => drawChart());

  // Settings
  const dlg = $('settings');
  function openSettings() { $('keyInput').value = state.key; $('notifyToggle').checked = state.notify; dlg.showModal(); }
  $('settingsBtn').addEventListener('click', openSettings);
  document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));
  $('notifyToggle').addEventListener('change', async (e) => {
    state.notify = e.target.checked;
    if (state.notify && 'Notification' in window && Notification.permission === 'default') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { state.notify = false; e.target.checked = false; toast('Notifications were not allowed by the browser.'); }
    }
    store.set('notify', state.notify);
  });
  dlg.addEventListener('close', () => {
    const v = dlg.returnValue;
    if (v === 'save') {
      const k = $('keyInput').value.trim();
      if (k !== state.key) { state.key = k; k ? store.set('key', k) : store.del('key'); start(); }
    } else if (v === 'demo') {
      if (state.key) { state.key = ''; store.del('key'); start(); }
    } else if (v === 'reset') {
      if (confirm('Reset the watchlist to the default symbols? Holdings and alerts are kept.')) {
        state.symbols.forEach((s) => wsSend('unsubscribe', s));
        state.symbols = DEFAULTS.slice(); store.set('watch', state.symbols);
        state.selected = state.symbols[0];
        start();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    // Catch up on quotes when the tab comes back after being hidden for a while.
    if (!document.hidden && state.mode === 'live' && Date.now() - state.lastUpdate > 120_000) quoteLoop();
  });

  start();
  requestAnimationFrame(frame);
})();
