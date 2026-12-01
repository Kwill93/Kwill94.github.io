/* EdgeBoard app: data loading, rendering, tickers, tracker, tools. */
(function () {
  'use strict';
  const M = window.EdgeModel;
  const LEAGUES = M.LEAGUES;
  const API = 'https://site.api.espn.com/apis/site/v2/sports/';
  const REFRESH_MS = 60_000;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = { open: new Set(), games: [], news: [], demo: false, league: 'all', onlyEdges: false, sort: 'time', ratings: null, odds: null, prLeague: 'nfl' };

  // ---------- storage ----------
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // ---------- fetching ----------
  async function getJSON(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  const { num, normEvent, scoreboardUrl, matchBooks, analyzeGame } = window.EdgeShared;

  async function loadScoreboard(league, date) {
    const j = await getJSON(scoreboardUrl(league, date));
    return (j.events || []).map((e) => normEvent(e, league)).filter(Boolean);
  }

  async function loadNews(league) {
    const j = await getJSON(API + LEAGUES[league].path + '/news?limit=8');
    return (j.articles || []).map((a) => ({
      league, headline: a.headline, description: a.description, published: a.published,
      image: a.images && a.images[0] && a.images[0].url, url: a.links && a.links.web && a.links.web.href,
    }));
  }

  // ---------- site data files (written by the GitHub Action) ----------
  async function loadSiteData() {
    const get = (f) => fetch(`data/${f}?t=${Math.floor(Date.now() / 60000)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [ratings, odds, injuries, gameday, h2h, picklog] = await Promise.all([get('ratings.json'), get('odds.json'), get('injuries.json'), get('gameday.json'), get('h2h.json'), get('picklog.json')]);
    state.ratings = ratings; state.odds = odds; state.injuries = injuries; state.gameday = gameday; state.h2h = h2h; state.picklog = picklog;
  }

  async function loadAll() {
    const keys = Object.keys(LEAGUES);
    const [boards, news] = await Promise.all([
      loadSiteData().then(() => null),
      Promise.allSettled(keys.map((k) => loadScoreboard(k))),
      Promise.allSettled(keys.map((k) => loadNews(k))),
    ]).then(([, b, n]) => [b, n]);
    const ok = boards.filter((b) => b.status === 'fulfilled');
    if (!ok.length) {
      state.demo = true;
      state.games = EdgeDemo.makeGames();
      state.news = EdgeDemo.NEWS;
    } else {
      state.demo = false;
      state.games = ok.flatMap((b) => b.value);
      state.news = news.filter((n) => n.status === 'fulfilled').flatMap((n) => n.value)
        .sort((a, b) => new Date(b.published) - new Date(a.published));
    }
    const data = { ratings: state.ratings, odds: state.odds, injuries: state.injuries, gameday: state.gameday, h2h: state.h2h };
    state.games.forEach((g) => { analyzeGame(g, data, state.demo); trackOpeningLine(g); });
    await gradeTracker();
    renderAll();
  }

  // ---------- line movement ----------
  function trackOpeningLine(g) {
    if (state.demo || !g.odds) return;
    const opens = store.get('eb_open', {});
    const o = opens[g.id];
    if (!o) {
      opens[g.id] = { spread: g.odds.spread, homeML: g.odds.homeML, total: g.odds.total, t: Date.now() };
      // prune entries older than 10 days
      const cutoff = Date.now() - 10 * 864e5;
      Object.keys(opens).forEach((k) => { if (opens[k].t < cutoff) delete opens[k]; });
      store.set('eb_open', opens);
      return;
    }
    const mv = {};
    if (o.spread != null && g.odds.spread != null && o.spread !== g.odds.spread) mv.spread = g.odds.spread - o.spread;
    if (o.total != null && g.odds.total != null && o.total !== g.odds.total) mv.total = g.odds.total - o.total;
    if (o.homeML != null && g.odds.homeML != null && o.homeML !== g.odds.homeML) {
      mv.homeProb = M.amToProb(g.odds.homeML) - M.amToProb(o.homeML);
    }
    g.move = mv;
    if (mv.spread && Math.abs(mv.spread) >= 1 || mv.homeProb && Math.abs(mv.homeProb) >= 0.04) {
      const toward = (mv.spread ?? -mv.homeProb) < 0 ? g.home : g.away;
      g.a.tags.unshift({ cls: 'hot', t: `Steam → ${toward.abbr}` });
    }
  }

  // ---------- rendering helpers ----------
  const lgName = (k) => LEAGUES[k].name;
  const timeStr = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const stars = (n) => '★'.repeat(n) + '<span class="muted">' + '★'.repeat(5 - n) + '</span>';
  const logo = (t) => t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy" />` : `<span class="logo-ph">${esc(t.abbr.slice(0, 3))}</span>`;

  function statusText(g) {
    if (g.state === 'pre') return timeStr(g.date);
    return g.detail || '';
  }

  // ---------- tickers ----------
  function setTicker(el, html, pxPerSec) {
    if (el.dataset.src === html) return; // avoid restarting animation if unchanged
    el.dataset.src = html;
    el.innerHTML = html + html; // duplicated for seamless loop
    requestAnimationFrame(() => {
      const w = el.scrollWidth / 2;
      el.style.setProperty('--dur', Math.max(25, w / pxPerSec) + 's');
    });
  }

  function renderTickers() {
    const order = { in: 0, post: 1, pre: 2 };
    const games = state.games.slice().sort((a, b) => order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date));
    const scores = games.map((g) => {
      const live = g.state === 'in';
      const showScore = g.state !== 'pre';
      const aw = g.state === 'post' && g.away.score > g.home.score, hw = g.state === 'post' && g.home.score > g.away.score;
      return `<span class="tick"><span class="lg">${lgName(g.league)}</span>${live ? '<span class="live-dot"></span>' : ''}
        <span class="${aw ? 'win' : ''}">${esc(g.away.abbr)}${showScore ? ' ' + g.away.score : ''}</span>
        <span class="muted">@</span>
        <span class="${hw ? 'win' : ''}">${esc(g.home.abbr)}${showScore ? ' ' + g.home.score : ''}</span>
        <span class="st">${esc(statusText(g))}</span></span>`;
    }).join('');
    setTicker($('tickerScores'), scores || '<span class="tick">No games on the board right now</span>', 60);

    const lines = [];
    state.games.filter((g) => g.state === 'pre' && (g.odds || g.a.books.length)).forEach((g) => {
      const half = (x) => (x == null ? null : Math.round(x * 2) / 2);
      const spr = half(g.a.mktSpread), tot = half(g.a.mktTotal);
      const fav = spr != null ? (spr <= 0 ? g.home : g.away) : null;
      const sp = spr != null ? `${fav.abbr} ${M.fmtLine(-Math.abs(spr))}` : '';
      const mv = g.move && g.move.spread ? ` <span class="${g.move.spread < 0 ? 'up' : 'down'}">(${g.move.spread > 0 ? '+' : ''}${g.move.spread})</span>` : '';
      const pick = g.a.best ? ` <span class="up">◆ ${esc(g.a.best.label)}</span>` : '';
      lines.push(`<span class="tick"><span class="lg">${lgName(g.league)}</span>${esc(g.away.abbr)} @ ${esc(g.home.abbr)} <span class="muted">${esc(sp)}${mv}${tot ? ' · O/U ' + tot : ''}</span>${pick}</span>`);
    });
    state.news.slice(0, 12).forEach((n) => {
      lines.push(`<span class="tick"><span class="lg" style="color:var(--gold)">${lgName(n.league)} NEWS</span>${esc(n.headline)}</span>`);
    });
    // interleave lines and news so headlines are spread out
    setTicker($('tickerLines'), lines.join('') || '<span class="tick">Lines post closer to game time</span>', 45);
  }

  // ---------- game cards ----------
  // Past meetings between these two teams (most recent first).
  function h2hTable(g) {
    const h = g.a.h2h;
    if (!h || !h.m || !h.m.length || g.state === 'post') return '';
    const rows = h.m.map((m) => {
      const ats = m.sp != null ? (() => { const c = m.hs - m.as + m.sp; return c === 0 ? 'push' : `${c > 0 ? m.h : m.a} covered`; })() : '';
      const ou = m.tot != null ? (m.hs + m.as > m.tot ? `O ${m.tot}` : m.hs + m.as < m.tot ? `U ${m.tot}` : `P ${m.tot}`) : '';
      const win = m.hs > m.as ? m.h : m.a;
      return `<tr><td>${esc(new Date(m.d).toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' }))}${m.po ? ' <span class="tag">PO</span>' : ''}</td>
        <td>${esc(m.a)} ${m.as} @ ${esc(m.h)} ${m.hs}</td><td><b>${esc(win)}</b></td><td class="muted">${esc([ats, ou].filter(Boolean).join(' · '))}</td></tr>`;
    }).join('');
    return `<details class="compare"><summary>Past meetings (${h.m.length})</summary><div class="cmp-wrap"><table class="cmp"><thead><tr><th>Date</th><th>Score</th><th>Winner</th><th>Spread / total</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }

  function bestOf(books, f) {
    const v = books.map(f).filter((x) => x != null);
    return v.length ? v.reduce((p, c) => (M.amToDec(c) > M.amToDec(p) ? c : p)) : null;
  }

  // Odds by sportsbook, best price per column highlighted.
  function compareTable(g) {
    const books = g.a.books;
    const cols = [
      [`${g.away.abbr} spread`, (b) => b.sp && [b.sp[0], b.sp[1]], 'sp'], [`${g.home.abbr} spread`, (b) => b.sp && [b.sp[2], b.sp[3]], 'sp'],
      [`${g.away.abbr} ML`, (b) => b.ml && [null, b.ml[0]], 'ml'], [`${g.home.abbr} ML`, (b) => b.ml && [null, b.ml[1]], 'ml'],
      ['Over', (b) => b.tot && [b.tot[0], b.tot[1]], 'over'], ['Under', (b) => b.tot && [b.tot[2], b.tot[3]], 'under'],
    ];
    // value of an offer to the bettor: more points (or fewer for overs), then better price
    const val = (kind, x) => (kind === 'sp' || kind === 'under' ? x[0] * 100 : kind === 'over' ? -x[0] * 100 : 0) + M.amToDec(x[1]);
    const bestIdx = cols.map(([, f, kind]) => {
      let bi = -1, bv = -Infinity;
      books.forEach((b, i) => { const x = f(b); if (x && val(kind, x) > bv) { bv = val(kind, x); bi = i; } });
      return bi;
    });
    const cell = (x, kind, isBest) => !x ? '<td class="muted">—</td>'
      : `<td class="${isBest ? 'best' : ''}">${kind === 'sp' ? M.fmtLine(x[0]) + ' ' : kind === 'over' ? 'o' + x[0] + ' ' : kind === 'under' ? 'u' + x[0] + ' ' : ''}<span class="pr">${M.fmtAm(x[1])}</span></td>`;
    return `<details class="compare"><summary>Compare ${books.length} sportsbook${books.length === 1 ? '' : 's'}</summary><div class="cmp-wrap"><table class="cmp">
      <thead><tr><th>Book</th>${cols.map(([h]) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
      ${books.map((b, i) => `<tr><td>${esc(b.title)}</td>${cols.map(([, f, kind], c) => cell(f(b), kind, bestIdx[c] === i)).join('')}</tr>`).join('')}
      </tbody></table></div></details>`;
  }

  // ---------- model record (walk-forward backtest) ----------
  // Live record: every pick/lean the daily brief logged before kickoff, graded after.
  function renderLiveRecord() {
    const el = $('liveRecord'), log = state.picklog;
    if (!log || !log.entries || !log.entries.length) {
      el.innerHTML = '<h3>Live record</h3><p class="muted">Starts with the first Daily Brief. Every pick and lean is logged before the game starts and graded automatically.</p>';
      return;
    }
    const rec = (kind) => {
      const xs = log.entries.filter((e) => e.kind === kind && e.result && e.result !== 'NA');
      const w = xs.filter((e) => e.result === 'W').length, l = xs.filter((e) => e.result === 'L').length;
      let u = 0, risk = 0; xs.forEach((e) => { const k = e.units || 1; risk += k; u += e.result === 'W' ? k * (M.amToDec(e.bet.am) - 1) : e.result === 'L' ? -k : 0; });
      return { w, l, p: xs.length - w - l, u, roi: risk ? u / risk : 0, pending: log.entries.filter((e) => e.kind === kind && !e.result).length };
    };
    const P = rec('pick'), Ln = rec('lean');
    const recent = log.entries.slice().sort((a, b) => (b.start || '').localeCompare(a.start || '')).slice(0, 15);
    el.innerHTML = `<h3>Live record <span class="muted small">since ${esc(log.started.slice(4, 6))}/${esc(log.started.slice(6))}/${esc(log.started.slice(0, 4))}, logged before kickoff</span></h3>
      <div class="mstats">
        <div class="stat"><div class="k">Model picks</div><div class="v">${P.w}-${P.l}${P.p ? '-' + P.p : ''}</div><div class="muted small">${P.pending} pending</div></div>
        <div class="stat"><div class="k">Units</div><div class="v ${P.u >= 0 ? 'up' : 'down'}">${P.u >= 0 ? '+' : ''}${P.u.toFixed(2)}u</div><div class="muted small">ROI ${M.pct(P.roi, 1)}</div></div>
        <div class="stat"><div class="k">Leans vs spread</div><div class="v">${Ln.w}-${Ln.l}${Ln.p ? '-' + Ln.p : ''}</div><div class="muted small">${Ln.w + Ln.l ? M.pct(Ln.w / (Ln.w + Ln.l), 1) : '—'} · ${Ln.pending} pending</div></div>
      </div>
      <div class="cmp-wrap"><table class="cmp"><thead><tr><th>Date</th><th>Game</th><th>Type</th><th>Bet</th><th>Result</th></tr></thead><tbody>
      ${recent.map((e) => `<tr><td>${esc(e.date.slice(4, 6))}/${esc(e.date.slice(6))}</td><td>${lgName(e.league)} · ${esc(e.matchup)}${e.final ? `<div class="muted small">${esc(e.final)}</div>` : ''}</td><td>${e.kind === 'pick' ? '<span class="gold">Pick</span>' : 'Lean'}</td><td>${esc(e.bet.label)}</td><td class="res ${e.result || ''}">${e.result || '<span class="muted">Pending</span>'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function renderModel() {
    renderLiveRecord();
    const R = state.ratings && state.ratings.leagues;
    const keys = R ? Object.keys(LEAGUES).filter((k) => R[k] && R[k].model && R[k].model.n) : [];
    if (!keys.length) { $('modelCards').innerHTML = '<div class="empty">The backtest appears after the data workflow runs.</div>'; return; }
    const pctOf = (w, n) => (n ? M.pct(w / n, 1) : '—');
    const recTxt = (r) => (r ? `${r.w}-${r.l}${r.p ? '-' + r.p : ''} <span class="muted">(${pctOf(r.w, r.w + r.l)})</span>` : '<span class="muted">no lines</span>');
    $('modelCards').innerHTML = keys.map((k) => {
      const m = R[k].model;
      const cal = (m.calibration || []).map((c) => `<div class="cal-row"><span>${c.range}</span>
        <div class="cal-bar"><div class="cal-p" style="width:${c.predicted * 100}%"></div><div class="cal-a" style="left:${c.actual * 100}%"></div></div>
        <span>${M.pct(c.actual)} <span class="muted">n=${c.n}</span></span></div>`).join('');
      const mae = m.marketMae ? `${m.mae.toFixed(1)} <span class="muted">vs market ${m.marketMae.toFixed(1)}</span>` : m.mae.toFixed(1);
      return `<div class="card model-card"><h3>${lgName(k)} <span class="muted small">${m.n} games predicted blind</span></h3>
        <div class="mstats">
          <div class="stat"><div class="k">Winners picked</div><div class="v">${pctOf(m.su.w, m.su.n)}</div><div class="muted small">${m.su.w}/${m.su.n}</div></div>
          <div class="stat"><div class="k">Avg miss (margin)</div><div class="v small-v">${mae}</div></div>
          <div class="stat"><div class="k">Vs spread</div><div class="v small-v">${recTxt(m.ats)}</div></div>
          <div class="stat"><div class="k">Strong edges ATS</div><div class="v small-v">${recTxt(m.atsStrong)}</div></div>
          <div class="stat"><div class="k">Over/Under</div><div class="v small-v">${recTxt(m.ou)}</div></div>
          <div class="stat"><div class="k">Model weight</div><div class="v">${Math.round((m.weight ?? 0.4) * 100)}%</div><div class="muted small">${m.weight != null ? 'learned from data' : 'default'}</div></div>
        </div>
        ${cal ? `<div class="cal"><div class="muted small">Calibration: when the model gave the favorite this chance (bar), how often it won (marker)</div>${cal}</div>` : ''}
        <div class="inputs small">${modelInputs(k, m)}</div>
        <div class="muted small">Settings ${m.tuned ? 'tuned by backtest' : 'default'}: recency half-life ${Math.round(m.halfLife)} days, shrinkage ${m.lambda} games, typical miss ±${m.sigma.toFixed(1)}.</div></div>`;
    }).join('');
  }

  function modelInputs(k, m) {
    const V = { scores: 'final scores only', eff50: 'half final scores, half box-score efficiency', eff100: 'box-score efficiency',
      adv50: 'half final scores, half EPA', adv100: 'EPA per play + success rate' };
    const eff = k === 'nfl' || k === 'ncaaf' ? 'yards per play + turnovers' : k === 'nba' || k === 'ncaab' ? 'points per possession, pace, 3-point luck' : '';
    const rm = m.variantRmse || {};
    const SHORT = { scores: 'scores', eff50: 'scores + box score', eff100: 'box score', adv50: 'scores + EPA', adv100: 'EPA' };
    const cmp = Object.keys(rm).length > 1 ? ` Blind test error (lower is better): ${Object.entries(rm).sort((a, b) => a[1] - b[1]).map(([v, e]) => `${SHORT[v]} ±${e.toFixed(2)}`).join(' · ')}.` : '';
    const src = m.variant && m.variant.startsWith('adv') ? (k === 'nfl' ? ' (nflverse play-by-play)' : ' (CollegeFootballData)') : m.variant !== 'scores' && eff ? ` (${eff})` : '';
    let s = `<b>Ratings built from:</b> ${V[m.variant] || 'final scores'}${src}.${cmp}`;
    if (m.context && m.context.pointsPerEpaPerPlay != null) s += ` Learned: +0.1 EPA/play ≈ ${(m.context.pointsPerEpaPerPlay / 10).toFixed(1)} pts.`;
    if (m.wind && !m.wind.prior) s += ` <b>Weather:</b> each mph of wind over 10 changes the total by ${m.wind.beta} pts (from ${m.wind.games} outdoor games).`;
    if (m.context && m.context.pointsPerYardPerPlay != null) s += ` Learned: +1 yard/play ≈ ${m.context.pointsPerYardPerPlay} pts, a turnover ≈ ${m.context.pointsPerTurnover} pts.`;
    if (m.totalsPace) s += ' Totals use pace × points per possession.';
    if (m.absence) s += m.absence.events ? ` <b>Absences:</b> ${k === 'nfl' || k === 'ncaaf' ? (m.context && m.context.pointsPerEpaPerPlay != null ? `starting QB value = ${m.absence.beta.toFixed(2)} × his EPA above a replacement QB` : `missing starting QB ≈ ${m.absence.beta.toFixed(1)} pts`) : `${m.absence.beta.toFixed(2)} pts per point of player value`}, learned from ${m.absence.events} games with regulars out.` : '';
    return s;
  }

  // ---------- power ratings ----------
  function renderRatings() {
    const R = state.ratings && state.ratings.leagues;
    const keys = R ? Object.keys(R).filter((k) => R[k].games) : [];
    if (!keys.length) {
      $('ratingsChips').innerHTML = '';
      $('ratingsTable').innerHTML = '<div class="empty">Power ratings are built by the data workflow. They appear here after it first runs (see How It Works).</div>';
      return;
    }
    if (!keys.includes(state.prLeague)) state.prLeague = keys[0];
    $('ratingsChips').innerHTML = keys.map((k) => `<button class="chip pr ${k === state.prLeague ? 'active' : ''}" data-pr="${k}">${lgName(k)}</button>`).join('');
    const L = R[state.prLeague];
    const minGp = Math.max(1, Math.floor(Math.max(...Object.values(L.teams).map((t) => t.gp)) / 2));
    const rows = Object.entries(L.teams).filter(([, t]) => t.gp >= minGp).sort((a, b) => b[1].rating - a[1].rating);
    const sgn = (v) => (v > 0 ? '+' : '') + v.toFixed(1);
    $('ratingsTable').innerHTML = `<p class="muted small">Points better than an average team on a neutral field, weighted toward recent games. ${L.games} games · updated ${esc(new Date(state.ratings.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</p>
      <div class="cmp-wrap"><table><thead><tr><th>#</th><th>Team</th><th>Record</th><th>Rating</th><th>Offense</th><th>Defense</th><th>PPG</th><th>Opp PPG</th></tr></thead><tbody>
      ${rows.map(([, t], i) => `<tr><td>${i + 1}</td><td class="tm">${t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy" />` : ''}${esc(t.name)}</td><td>${esc(t.rec)}</td>
        <td class="${t.rating >= 0 ? 'up' : 'down'}"><b>${sgn(t.rating)}</b></td><td>${sgn(t.off)}</td><td>${sgn(t.def)}</td><td>${t.ppg}</td><td>${t.papg}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function renderChips() {
    const counts = {};
    state.games.forEach((g) => { counts[g.league] = (counts[g.league] || 0) + 1; });
    const keys = Object.keys(LEAGUES).filter((k) => counts[k]);
    if (state.league !== 'all' && !counts[state.league]) state.league = 'all';
    $('leagueChips').innerHTML = [`<button class="chip ${state.league === 'all' ? 'active' : ''}" data-l="all">All<span class="n">${state.games.length}</span></button>`]
      .concat(keys.map((k) => `<button class="chip ${state.league === k ? 'active' : ''}" data-l="${k}">${lgName(k)}<span class="n">${counts[k]}</span></button>`)).join('');
  }

  // ---------- slate rows + drop-down detail ----------
  const half = (x) => (x == null ? null : Math.round(x * 2) / 2);
  const sg = (x, d = 1) => (x > 0 ? '+' : '') + Number(x).toFixed(d);
  const ordn = (n) => { const x = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (x[(v - 20) % 10] || x[v] || x[0]); };
  const spreadTxt = (g) => { const sp = half(g.a.mktSpread); if (sp == null) return '—'; const fav = sp <= 0 ? g.home : g.away; return sp === 0 ? 'PK' : `${esc(fav.abbr)} ${M.fmtLine(-Math.abs(sp))}`; };
  const projTxt = (g) => `${esc((g.a.projMargin >= 0 ? g.home : g.away).abbr)} by ${Math.abs(g.a.projMargin).toFixed(1)}`;

  function callCell(g) {
    const a = g.a;
    if (g.state === 'in') return `<span class="live">● ${esc(g.away.abbr)} ${g.away.score} - ${esc(g.home.abbr)} ${g.home.score}</span>`;
    if (g.state === 'post') return `<span class="muted">Final ${esc(g.away.abbr)} ${g.away.score} - ${esc(g.home.abbr)} ${g.home.score}</span>`;
    if (a.best) return `<span class="pick-badge">PICK</span> <b class="gold">${esc(a.best.label)}</b>`;
    if (a.suspect) return '<span class="muted">Data check</span>';
    const sp = a.mktSpread != null ? a.projMargin + a.mktSpread : null;
    if (sp == null || Math.abs(sp) < 0.5) return '<span class="muted">No edge</span>';
    const side = sp > 0 ? g.home : g.away, line = side === g.home ? half(a.mktSpread) : -half(a.mktSpread);
    return `<span class="lean-badge">LEAN</span> ${esc(side.abbr)} ${M.fmtLine(line)} <span class="muted small">(${sg(Math.abs(sp))})</span>`;
  }

  function gameRow(g) {
    const a = g.a, open = state.open.has(g.id);
    const team = (t) => `<div class="gr-team">${logo(t)}<span class="nm">${esc(t.abbr)}</span><span class="rec">${esc(t.recordText)}</span>${g.state !== 'pre' ? `<b class="sc">${t.score}</b>` : ''}</div>`;
    return `<div class="g-wrap ${a.best && g.state === 'pre' ? 'is-pick' : ''} ${open ? 'open' : ''}" id="game-${esc(g.id)}">
      <div class="g-row" data-gid="${esc(g.id)}" role="button" tabindex="0" aria-expanded="${open}">
        <div class="gr-time ${g.state === 'in' ? 'live' : ''}">${g.state === 'in' ? '● ' : ''}${esc(statusText(g))}<span class="gr-lg">${lgName(g.league)}</span></div>
        <div class="gr-teams">${team(g.away)}${team(g.home)}</div>
        <div class="gr-cell"><span class="k">Spread</span>${spreadTxt(g)}</div>
        <div class="gr-cell"><span class="k">Total</span>${half(a.mktTotal) ?? '—'}</div>
        <div class="gr-cell"><span class="k">Model</span>${projTxt(g)}<span class="muted small"> · ${M.pct(Math.max(a.pHome, 1 - a.pHome))}</span></div>
        <div class="gr-call">${callCell(g)}</div>
        <div class="gr-chev">${open ? '▴' : '▾'}</div>
      </div>
      <div class="g-detail">${open ? gameDetail(g) : ''}</div></div>`;
  }

  function pickCard(g, i) {
    const b = g.a.best;
    return `<div class="top-pick" data-open="${esc(g.id)}" role="button" tabindex="0">
      <div class="rank">#${i + 1} · ${lgName(g.league)} · ${esc(timeStr(g.date))}</div>
      <div class="txt">${esc(b.label)}</div>
      <div class="mu">${esc(g.away.name)} @ ${esc(g.home.name)}</div>
      <div class="stars" style="color:var(--gold)">${stars(b.stars)}</div>
      <div class="stats"><span>EV <b>+${M.pct(b.ev, 1)}</b></span><span>Hits ${M.pct(b.prob)}</span><span>${b.units}u</span></div>
      <div class="why-line">${esc(pickReason(g))}</div>
      <div class="open-hint">See the full breakdown ▾</div></div>`;
  }

  // one-line reason for the pick card
  function pickReason(g) {
    const a = g.a, b = a.best;
    if (b.type === 'TOTAL') return `Projected total ${a.projTotal.toFixed(1)} vs ${b.line}${a.weather && a.weather.adj ? `, wind ${sg(a.weather.adj)}` : ''}`;
    const fav = a.projMargin >= 0 ? g.home : g.away;
    const bits = [`Model: ${fav.abbr} by ${Math.abs(a.projMargin).toFixed(1)}`];
    if (a.mktSpread != null) bits.push(`market ${spreadTxt(g).replace(/&amp;/g, '&')}`);
    if (b.book && a.books.length > 1) bits.push(`best price at ${b.book}`);
    return bits.join(' · ');
  }

  // ----- detail panel -----
  function gameDetail(g) {
    const a = g.a, sec = (title, body, cls = '') => body ? `<section class="gd-sec ${cls}"><h4>${title}</h4>${body}</section>` : '';
    return `<div class="gd">
      ${g.state === 'pre' ? sec('The call', callBlock(g), 'gd-call') : ''}
      ${g.state === 'pre' && a.parts ? sec('Why: what moves the number', whyBlock(g), 'gd-why') : g.state === 'pre' ? sec('Why', whySimple(g), 'gd-why') : ''}
      ${g.state !== 'pre' ? sec(g.state === 'in' ? 'Live' : 'Result', liveBlock(g)) : ''}
      ${sec('Projection', projBlock(g))}
      ${sec('Market', marketBlock(g))}
      ${sec('Team comparison', compareTeams(g), 'gd-wide')}
      ${sec('Injuries', injuryBlock(g))}
      ${sec('Conditions & history', contextBlock(g))}
      ${sec('All insights', allInsights(g), 'gd-wide')}
    </div>`;
  }

  function callBlock(g) {
    const a = g.a, tracked = isTracked(g, a.best);
    if (a.best) {
      const b = a.best, others = a.picks.slice(1);
      return `<div class="pick"><div>
          <div class="lbl">MODEL PICK · ${b.units}u · ${stars(b.stars)}</div>
          <div class="txt">${esc(b.label)}${b.book && a.books.length ? ` <span class="muted small">at ${esc(b.book)}</span>` : ''}</div>
          <div class="why">Hits <b>${M.pct(b.prob, 1)}</b> vs <b>${M.pct(b.breakeven, 1)}</b> needed to break even at ${M.fmtAm(b.am)} · fair price ${M.fmtAm(M.probToAm(b.prob))} · EV <b class="up">+${M.pct(b.ev, 1)}</b> per bet · stake ${b.units}u (quarter-Kelly, 1u = 1% of bankroll)</div></div>
        <button class="btn small track ${tracked ? 'tracked' : ''}" data-id="${esc(g.id)}">${tracked ? '✓ Tracked' : '+ Track'}</button></div>
        ${others.length ? `<div class="muted small">Also clears the +2% bar: ${others.map((p) => `${esc(p.label)} (EV +${M.pct(p.ev, 1)})`).join(' · ')}</div>` : ''}`;
    }
    if (a.suspect) return '<div class="lean">No call: the model and the market are too far apart, which usually means bad data. Check the lines yourself.</div>';
    return `<div class="lean"><span class="lbl">LEAN</span> ${esc(EdgeInsights.lean(g, a))}<div class="muted small">The model leans this way, but not by enough to beat the sportsbook's cut. Information only, not a bet.</div></div>`;
  }

  // diverging bars for each driver of the model's margin, plus model vs market and risks
  function whyBlock(g) {
    const a = g.a, P = a.parts, H = g.home, A = g.away;
    const rows = [['Team strength (ratings)', P.ratings], ['Home field', P.home], ['Rest', P.rest], ['Injuries / QB', P.injuries], ['Home-field trend this season', P.bias]]
      .filter(([, v]) => Math.abs(v) >= 0.05);
    const max = Math.max(1, ...rows.map(([, v]) => Math.abs(v)));
    const bars = rows.map(([k, v]) => `<div class="drv"><span class="drv-k">${k}</span>
      <div class="drv-bar"><div class="drv-mid"></div><div class="drv-fill ${v >= 0 ? 'h' : 'a'}" style="${v >= 0 ? 'left:50%' : `right:50%`};width:${(Math.abs(v) / max) * 50}%"></div></div>
      <span class="drv-v">${esc((v >= 0 ? H : A).abbr)} ${sg(Math.abs(v))}</span></div>`).join('');
    const mm = a.mktSpread != null ? -a.mktSpread : null;
    const model = `${esc((a.modelMargin >= 0 ? H : A).abbr)} by ${Math.abs(a.modelMargin).toFixed(1)}`;
    const mkt = mm == null ? 'no line' : mm === 0 ? "pick'em" : `${esc((mm > 0 ? H : A).abbr)} by ${Math.abs(mm).toFixed(1)}`;
    const blend = `<div class="blend">
      <div><span class="k">Model alone</span><b>${model}</b></div><div class="arrow">+</div>
      <div><span class="k">Market</span><b>${mkt}</b></div><div class="arrow">=</div>
      <div><span class="k">Blend (${Math.round((a.modelWeight || 0) * 100)}% model)</span><b>${projTxt(g)}</b></div></div>
      <p class="muted small">The model's share is learned from its blind backtest in this league. Betting markets are sharp, so the model only nudges them, and an edge has to beat the sportsbook's cut to become a pick.</p>`;
    const F = factorsFor(g);
    const col = (t, side) => { const xs = F.filter((x) => x.side === side); return `<div><h5>Favoring ${esc(t.abbr)}</h5>${xs.length ? `<ul>${xs.map((x) => `<li>${esc(x.t)}</li>`).join('')}</ul>` : '<p class="muted small">Nothing notable.</p>'}</div>`; };
    const risks = riskList(g);
    return `<div class="case">${caseText(g)}</div>
      <div class="drivers">${bars}<div class="drv-legend muted small">What builds the model's own number: bars point toward the team each factor favors (${esc(A.abbr)} ← → ${esc(H.abbr)}), summing to ${esc((a.modelMargin >= 0 ? H : A).abbr)} by ${Math.abs(a.modelMargin).toFixed(1)}.</div></div>
      ${blend}
      <div class="proscons">${col(A, 'away')}${col(H, 'home')}</div>
      <div class="risks"><h5>Risks</h5>${risks.length ? `<ul>${risks.map((r) => `<li>⚠️ ${esc(r)}</li>`).join('')}</ul>` : '<p class="muted small">No specific red flags.</p>'}</div>`;
  }

  // Plain-English explanation of how the pick (or lean) wins and where its edge comes from.
  function caseText(g) {
    const a = g.a, H = g.home, A = g.away, b = a.best, fav = a.projMargin >= 0 ? H : A, m = Math.abs(a.projMargin).toFixed(1);
    if (!b) {
      if (a.mktSpread == null) return `<p>Projection: <b>${esc(fav.abbr)} by ${m}</b>. No line is posted yet to compare against.</p>`;
      const x = a.projMargin + a.mktSpread, side = x > 0 ? H : A, line = side === H ? half(a.mktSpread) : -half(a.mktSpread);
      const p = M.normCdf(Math.abs(x) / (a.sigma || a.league.sigma));
      return `<p>Projection: <b>${esc(fav.abbr)} by ${m}</b> vs the market's ${spreadTxt(g)}. That leans <b>${esc(side.abbr)} ${M.fmtLine(line)}</b>, which covers about <b>${M.pct(p)}</b> of the time in our model. A standard -110 bet needs 52.4% to break even, so this ${p < 0.524 ? "doesn't clear the sportsbook's cut" : 'is close but below the +2% EV bar'}.</p>`;
    }
    const pct = M.pct(b.prob, 1), be = M.pct(b.breakeven, 1);
    let how, src = '';
    if (b.type === 'SPREAD') {
      const t = b.team, other = t === H ? A : H, ln = b.line;
      how = ln > 0 ? `<b>${esc(t.abbr)} ${M.fmtLine(ln)}</b> wins if ${esc(t.abbr)} wins outright or loses by ${Math.ceil(ln) - 1 > 0 ? `${Math.ceil(ln) - 1} or fewer` : 'less than the line'}`
        : `<b>${esc(t.abbr)} ${M.fmtLine(ln)}</b> wins if ${esc(t.abbr)} beats ${esc(other.abbr)} by ${Math.floor(-ln) + 1} or more`;
      const fair = t === H ? -a.projMargin : a.projMargin;
      how += `. Our projection is <b>${esc(fav.abbr)} by ${m}</b>, so it hits about <b>${pct}</b> vs <b>${be}</b> needed at ${M.fmtAm(b.am)}. Fair line for ${esc(t.abbr)}: ${M.fmtLine(half(fair))}.`;
      const cons = a.mktSpread != null ? half(t === H ? a.mktSpread : -a.mktSpread) : null;
      if (cons != null && Math.abs(ln - cons) >= 0.5) src = `<b>Edge source: price.</b> ${b.book ? esc(b.book) : 'This book'} offers ${esc(t.abbr)} ${M.fmtLine(ln)} while the consensus is ${M.fmtLine(cons)}: ${Math.abs(ln - cons).toFixed(1)} extra point${Math.abs(ln - cons) === 1 ? '' : 's'} for the same bet.`;
      else src = `<b>Edge source: model disagreement.</b> The model alone makes it ${esc((a.modelMargin >= 0 ? H : A).abbr)} by ${Math.abs(a.modelMargin).toFixed(1)}, ${Math.abs(a.modelMargin + (a.mktSpread || 0)).toFixed(1)} pts away from the market, and the blend keeps enough of that to beat the cut.`;
    } else if (b.type === 'ML') {
      how = `<b>${esc(b.team.abbr)} moneyline</b> just needs ${esc(b.team.abbr)} to win. The model gives them <b>${pct}</b>; at ${M.fmtAm(b.am)} you only need <b>${be}</b> to break even. Fair odds: ${M.fmtAm(M.probToAm(b.prob))}.`;
      src = a.books.length > 1 ? `<b>Edge source:</b> ${esc(b.book)} has the best price on ${esc(b.team.abbr)}.` : `<b>Edge source:</b> the market prices ${esc(b.team.abbr)} at ${M.pct(b.team === H ? a.pHomeMarket : 1 - a.pHomeMarket)} after removing the cut; the model is higher.`;
    } else {
      how = `<b>${b.side === 'over' ? 'Over' : 'Under'} ${b.line}</b> wins if the teams combine for ${b.side === 'over' ? `more than ${b.line}` : `fewer than ${b.line}`} points. Projected total <b>${a.projTotal.toFixed(1)}</b> (model alone ${a.modelTotal != null ? a.modelTotal.toFixed(1) : '—'}${a.weather && a.weather.adj ? `, including ${sg(a.weather.adj)} for wind` : ''}), so it hits about <b>${pct}</b> vs <b>${be}</b> needed.`;
      src = a.mktTotal != null && Math.abs(b.line - a.mktTotal) >= 0.5 ? `<b>Edge source: price.</b> ${esc(b.book || 'This book')} has ${b.line} vs a consensus of ${half(a.mktTotal)}.` : '<b>Edge source: model total</b> differs from the market.';
    }
    return `<p>${how}</p><p>${src}</p>`;
  }

  // Data-driven factors, each assigned to the team it helps.
  function factorsFor(g) {
    const a = g.a, out = [], H = g.home, A = g.away, rh = a.ratings && a.ratings.home, ra = a.ratings && a.ratings.away;
    const other = (s) => (s === 'home' ? 'away' : 'home'), T = (s) => (s === 'home' ? H : A), Rt = (s) => (s === 'home' ? rh : ra);
    if (rh && ra) {
      const better = rh.rating >= ra.rating ? 'home' : 'away', d = Math.abs(rh.rating - ra.rating);
      if (d >= 1) out.push({ side: better, t: `Stronger team overall: power rating ${sg(Rt(better).rating)} (${ordn(Rt(better).rank)}) vs ${sg(Rt(other(better)).rating)} (${ordn(Rt(other(better)).rank)}), a ${d.toFixed(1)}-pt gap on a neutral field.` });
      const n = rh.of || 30;
      for (const s of ['home', 'away']) {
        const me = Rt(s), op = Rt(other(s)), e = me.eff || {}, oe = op.eff || {}, k = me.effRank || {}, ok = op.effRank || {};
        if (e.epa != null && oe.epaAllowed != null && k.epa && ok.epaAllowed && ok.epaAllowed - k.epa >= n / 3)
          out.push({ side: s, t: `Offense ${sg(e.epa, 3)} EPA/play (${ordn(k.epa)}) faces a defense ranked ${ordn(ok.epaAllowed)} in EPA allowed.` });
        else if (me.offRank && op.defRank && op.defRank - me.offRank >= n / 3)
          out.push({ side: s, t: `Offense (${ordn(me.offRank)}) vs a defense ranked ${ordn(op.defRank)}.` });
        if (e.ortg != null && oe.ortg != null && (e.ortg - e.drtg) - (oe.ortg - oe.drtg) >= 4)
          out.push({ side: s, t: `Better per-possession team: net rating ${sg(e.ortg - e.drtg)} vs ${sg(oe.ortg - oe.drtg)}.` });
        const thr = (a.sigma || 10) * 0.35;
        if (me.form3 != null && me.form3 >= thr) out.push({ side: s, t: `Hot: ${sg(me.form3)} pts/game better than its rating over the last 3.` });
        if (me.form3 != null && me.form3 <= -thr) out.push({ side: other(s), t: `${T(s).abbr} is cold: ${sg(me.form3)} pts/game vs its rating over the last 3.` });
        const st = parseInt(String(me.streak).slice(1), 10);
        if (st >= 3 && me.streak[0] === 'W') out.push({ side: s, t: `Won ${st} straight.` });
        const atsN = me.ats.w + me.ats.l;
        if (atsN >= 6 && me.ats.w / atsN >= 0.62) out.push({ side: s, t: `${me.ats.w}-${me.ats.l} against the spread: the market has been underrating them.` });
        if (atsN >= 6 && me.ats.w / atsN <= 0.38) out.push({ side: other(s), t: `${T(s).abbr} is ${me.ats.w}-${me.ats.l} against the spread: the market has been overrating them.` });
        if (e.opp3 != null && a.league3 && e.opp3 - a.league3 >= 0.025) out.push({ side: s, t: `Unlucky on defense: opponents hit ${M.pct(e.opp3, 1)} from three (league ${M.pct(a.league3, 1)}). That tends to even out.` });
        if (e.toMargin != null && e.toMargin <= -0.7) out.push({ side: s, t: `Turnover margin ${sg(e.toMargin, 2)}/game, which tends to even out.` });
      }
      if (!g.neutral && rh.home.m != null && rh.home.m >= 5) out.push({ side: 'home', t: `Strong at home: ${rh.home.rec}, ${sg(rh.home.m)}/game.` });
      if (ra.away.m != null && ra.away.m <= -5) out.push({ side: 'home', t: `${A.abbr} struggles on the road: ${ra.away.rec}, ${sg(ra.away.m)}/game.` });
    }
    if (!g.neutral && a.parts && a.parts.home > 0) out.push({ side: 'home', t: `Home field: ${sg(a.parts.home)} pts.` });
    for (const s of ['home', 'away']) {
      const inj = a.injuries && a.injuries[s];
      if (inj && inj.lost >= 0.5) out.push({ side: other(s), t: `${T(s).abbr} injuries cost ${inj.lost.toFixed(1)} pts${inj.qbChange ? ` (QB change: ${inj.qbChange.listed} starting)` : ''}${inj.list.filter((x) => x.pts > 0).length ? `: ${inj.list.filter((x) => x.pts > 0).slice(0, 2).map((x) => `${x.n} ${x.st.toLowerCase()}`).join(', ')}` : ''}.` });
    }
    (a.rest?.notes || []).forEach((r) => { const s = r.team === H.abbr ? 'home' : 'away'; out.push({ side: r.pts > 0 ? s : other(s), t: `${r.team} ${r.note} (${sg(r.pts)} pts).` }); });
    return out;
  }

  function whySimple(g) {
    const a = g.a;
    return `<p>No power ratings for this matchup yet, so the model uses win-loss records plus home field: ${projTxt(g)}, blended ${Math.round((a.modelWeight || 0.35) * 100)}% with the market.</p>${riskList(g).length ? `<ul>${riskList(g).map((r) => `<li>⚠️ ${esc(r)}</li>`).join('')}</ul>` : ''}`;
  }

  function riskList(g) {
    const a = g.a, out = [], b = a.best;
    if ((a.modelWeight || 0) < 0.3) out.push(`The model gets only ${Math.round((a.modelWeight || 0) * 100)}% weight in this league, so most of the projection is the market itself. Edges come mainly from price differences.`);
    const side = b && b.type !== 'TOTAL' ? b.side : a.projMargin >= 0 ? 'home' : 'away';
    const mine = a.injuries && a.injuries[side];
    if (mine) mine.list.filter((x) => /questionable|doubtful|day-to-day/i.test(x.st) && x.pts > 0).forEach((x) => out.push(`${x.n} (${g[side].abbr}) is ${x.st.toLowerCase()}. If he sits, the model loses about ${x.pts ? (x.pts / x.p).toFixed(1) : '?'} pts on ${g[side].abbr}.`));
    if (g.move && g.move.spread) {
      const towardHome = g.move.spread < 0;
      if (b && b.type === 'SPREAD' && (b.side === 'home') !== towardHome) out.push(`The line has moved ${Math.abs(g.move.spread)} pts against this side since we first saw it, which may mean sharp money is on the other side.`);
    }
    const r = a.ratings;
    if (r && (r.home.gp < 6 || r.away.gp < 6)) out.push('Small sample: at least one team has played fewer than 6 games, so its ratings are less certain.');
    if (b && b.prob < 0.45) out.push(`This is an underdog price. It loses more often than it wins (${M.pct(1 - b.prob)} of the time); the value is in the payout.`);
    if (a.weightT != null && a.weightT < 0.05 && b && b.type === 'TOTAL') out.push("Model totals haven't beaten the market in this league's backtest.");
    if (!a.books.length) out.push('Only one sportsbook line is available, so you may find a better price by shopping around.');
    return out;
  }

  function projBlock(g) {
    const a = g.a, L = a.league, H = g.home, A = g.away, tile = (k, v, sub = '') => `<div class="tile"><span class="k">${k}</span><b>${v}</b>${sub ? `<span class="muted small">${sub}</span>` : ''}</div>`;
    const t = [];
    if (a.projTotal != null) {
      const hs = (a.projTotal + a.projMargin) / 2, as = (a.projTotal - a.projMargin) / 2;
      t.push(tile('Projected score', `${esc(A.abbr)} ${Math.round(as)} - ${esc(H.abbr)} ${Math.round(hs)}`));
    }
    t.push(tile('Win probability', `${esc(A.abbr)} ${M.pct(1 - a.pHome)} · ${esc(H.abbr)} ${M.pct(a.pHome)}`));
    t.push(tile('Fair spread', a.projMargin === 0 ? 'PK' : `${esc((a.projMargin >= 0 ? H : A).abbr)} ${M.fmtLine(-half(Math.abs(a.projMargin)))}`, `exact ${Math.abs(a.projMargin).toFixed(1)}`));
    t.push(tile('Fair moneyline', `${esc(A.abbr)} ${M.fmtAm(M.probToAm(Math.min(.99, Math.max(.01, 1 - a.pHome))))} · ${esc(H.abbr)} ${M.fmtAm(M.probToAm(Math.min(.99, Math.max(.01, a.pHome))))}`));
    if (a.projTotal != null) t.push(tile('Fair total', a.projTotal.toFixed(1), a.modelTotal != null ? `model alone ${a.modelTotal.toFixed(1)}` : ''));
    if (a.mktSpread != null) {
      const ph = M.normCdf((a.projMargin + a.mktSpread) / (a.sigma || L.sigma));
      t.push(tile(`Cover ${spreadTxt(g)}`, `${esc(H.abbr)} ${M.pct(ph)} · ${esc(A.abbr)} ${M.pct(1 - ph)}`, 'breakeven at -110 is 52.4%'));
    }
    if (a.mktTotal != null && a.projTotal != null && L.sigmaT) {
      const po = 1 - M.normCdf((a.mktTotal - a.projTotal) / L.sigmaT);
      t.push(tile(`Over/under ${half(a.mktTotal)}`, `Over ${M.pct(po)} · Under ${M.pct(1 - po)}`));
    }
    if (a.pace) t.push(tile('Pace', `${a.pace.poss.toFixed(1)} poss.`, `league avg ${a.pace.avg.toFixed(1)}`));
    return `<div class="tiles">${t.join('')}</div>`;
  }

  function marketBlock(g) {
    const a = g.a, o = g.odds || {}, H = g.home, A = g.away, nb = a.books.length;
    const mlA = nb ? bestOf(a.books, (b) => b.ml && b.ml[0]) : o.awayML, mlH = nb ? bestOf(a.books, (b) => b.ml && b.ml[1]) : o.homeML;
    const rows = [
      ['Spread', `${spreadTxt(g)}${nb ? ' <span class="muted small">(consensus)</span>' : ''}`, g.move && g.move.spread ? `${sg(g.move.spread)} since open` : ''],
      ['Total', half(a.mktTotal) ?? '—', g.move && g.move.total ? `${sg(g.move.total)} since open` : ''],
      [nb ? 'Best moneyline' : 'Moneyline', mlA != null ? `${esc(A.abbr)} ${M.fmtAm(mlA)} · ${esc(H.abbr)} ${M.fmtAm(mlH)}` : '—', ''],
      ['Market win chance (no vig)', a.pHomeMarket != null ? `${esc(A.abbr)} ${M.pct(1 - a.pHomeMarket, 1)} · ${esc(H.abbr)} ${M.pct(a.pHomeMarket, 1)}` : '—', ''],
      ["Sportsbook's cut", a.hold != null ? M.pct(a.hold / (1 + a.hold), 1) : '—', a.hold != null && a.hold > 0.05 ? 'high' : ''],
    ];
    const tbl = `<table class="kv">${rows.map(([k, v, n]) => `<tr><th>${k}</th><td>${v}</td><td class="muted small">${n}</td></tr>`).join('')}</table>`;
    return tbl + (nb ? compareTable(g).replace('<details class="compare">', '<details class="compare" open>') : '<p class="muted small">Prices from one sportsbook only. Multi-book line shopping appears once the odds feed is connected.</p>');
  }

  // side-by-side team table; the better side of each stat is highlighted
  function compareTeams(g) {
    const a = g.a, rh = a.ratings && a.ratings.home, ra = a.ratings && a.ratings.away, H = g.home, A = g.away;
    if (!rh || !ra) return `<p class="muted">No team stats for this league yet. Records: ${esc(A.abbr)} ${esc(A.recordText)}${A.awayRec ? ` (${esc(A.awayRec)} away)` : ''} · ${esc(H.abbr)} ${esc(H.recordText)}${H.homeRec ? ` (${esc(H.homeRec)} home)` : ''}</p>`;
    const n = rh.of || 30, rk = (r) => (r ? ` <span class="muted small">(${ordn(r)})</span>` : '');
    const R = [];   // [label, awayHtml, homeHtml, awayNum, homeNum, higherIsBetter]
    const add = (label, av, hv, an, hn, hi = true) => R.push([label, av, hv, an, hn, hi]);
    const f = (x, d = 1) => (x == null ? '—' : Number(x).toFixed(d));
    add('Record', esc(ra.rec), esc(rh.rec), null, null);
    add('Power rating', sg(ra.rating) + rk(ra.rank), sg(rh.rating) + rk(rh.rank), ra.rating, rh.rating);
    add('Offense rating', sg(ra.off) + rk(ra.offRank), sg(rh.off) + rk(rh.offRank), ra.off, rh.off);
    add('Defense rating', sg(ra.def) + rk(ra.defRank), sg(rh.def) + rk(rh.defRank), ra.def, rh.def);
    add('Points per game', f(ra.ppg), f(rh.ppg), ra.ppg, rh.ppg);
    add('Points allowed', f(ra.papg), f(rh.papg), ra.papg, rh.papg, false);
    const ea = ra.eff || {}, eh = rh.eff || {}, ka = ra.effRank || {}, kh = rh.effRank || {};
    if (ea.epa != null && eh.epa != null) {
      add('EPA/play (offense)', sg(ea.epa, 3) + rk(ka.epa), sg(eh.epa, 3) + rk(kh.epa), ea.epa, eh.epa);
      add('EPA/play allowed', sg(ea.epaAllowed, 3) + rk(ka.epaAllowed), sg(eh.epaAllowed, 3) + rk(kh.epaAllowed), ea.epaAllowed, eh.epaAllowed, false);
      add('Success rate', M.pct(ea.sr), M.pct(eh.sr), ea.sr, eh.sr);
      add('Success rate allowed', M.pct(ea.srAllowed), M.pct(eh.srAllowed), ea.srAllowed, eh.srAllowed, false);
    }
    if (ea.ypp != null && eh.ypp != null) {
      add('Yards/play', f(ea.ypp, 2) + rk(ka.ypp), f(eh.ypp, 2) + rk(kh.ypp), ea.ypp, eh.ypp);
      add('Yards/play allowed', f(ea.yppAllowed, 2) + rk(ka.yppAllowed), f(eh.yppAllowed, 2) + rk(kh.yppAllowed), ea.yppAllowed, eh.yppAllowed, false);
      add('Turnover margin/game', sg(ea.toMargin, 2), sg(eh.toMargin, 2), ea.toMargin, eh.toMargin);
      if (ea.third != null) add('3rd-down conversion', M.pct(ea.third), M.pct(eh.third), ea.third, eh.third);
    }
    if (ea.ortg != null && eh.ortg != null) {
      add('Off. rating (pts/100 poss.)', f(ea.ortg) + rk(ka.ortg), f(eh.ortg) + rk(kh.ortg), ea.ortg, eh.ortg);
      add('Def. rating (allowed/100)', f(ea.drtg) + rk(ka.drtg), f(eh.drtg) + rk(kh.drtg), ea.drtg, eh.drtg, false);
      add('Net rating', sg(ea.ortg - ea.drtg) + rk(ka.net), sg(eh.ortg - eh.drtg) + rk(kh.net), ea.ortg - ea.drtg, eh.ortg - eh.drtg);
      add('Pace (poss./game)', f(ea.pace) + rk(ka.pace), f(eh.pace) + rk(kh.pace), null, null);
      add('Effective FG%', M.pct(ea.efg, 1), M.pct(eh.efg, 1), ea.efg, eh.efg);
      add('Opp. effective FG%', M.pct(ea.oppEfg, 1), M.pct(eh.oppEfg, 1), ea.oppEfg, eh.oppEfg, false);
      add('3-point %', M.pct(ea.threePct, 1), M.pct(eh.threePct, 1), ea.threePct, eh.threePct);
      add('Opp. 3-point %', M.pct(ea.opp3, 1), M.pct(eh.opp3, 1), ea.opp3, eh.opp3, false);
      add('Turnover rate', M.pct(ea.tov, 1), M.pct(eh.tov, 1), ea.tov, eh.tov, false);
    }
    if (ra.qb || rh.qb) add('Starting QB', ra.qb ? esc(ra.qb.n) + (ra.qb.epa != null ? ` <span class="muted small">${sg(ra.qb.epa, 2)} EPA/db</span>` : '') : '—', rh.qb ? esc(rh.qb.n) + (rh.qb.epa != null ? ` <span class="muted small">${sg(rh.qb.epa, 2)} EPA/db</span>` : '') : '—', ra.qb?.epa, rh.qb?.epa);
    add(`${esc(A.abbr)} on road / ${esc(H.abbr)} at home`, `${esc(ra.away.rec)} <span class="muted small">${ra.away.m != null ? sg(ra.away.m) : ''}/g</span>`, `${esc(rh.home.rec)} <span class="muted small">${rh.home.m != null ? sg(rh.home.m) : ''}/g</span>`, ra.away.m, rh.home.m);
    const atsP = (x) => (x.w + x.l ? x.w / (x.w + x.l) : null);
    add('Against the spread', `${ra.ats.w}-${ra.ats.l}${ra.ats.p ? '-' + ra.ats.p : ''}`, `${rh.ats.w}-${rh.ats.l}${rh.ats.p ? '-' + rh.ats.p : ''}`, atsP(ra.ats), atsP(rh.ats));
    add('Over/under', `${ra.ou.o}-${ra.ou.u}`, `${rh.ou.o}-${rh.ou.u}`, null, null);
    const chips = (t) => (t.last5 || []).map((x) => `<span class="res-chip ${x.r}" title="${esc(x.d.slice(4, 6))}/${esc(x.d.slice(6))} ${x.h ? 'vs' : '@'} ${esc(x.o)} ${esc(x.s)}">${x.r}</span>`).join('');
    add('Last 5', chips(ra), chips(rh), null, null);
    add('Streak', esc(ra.streak), esc(rh.streak), null, null);
    add('Form (last 3 vs rating)', ra.form3 != null ? sg(ra.form3) : '—', rh.form3 != null ? sg(rh.form3) : '—', ra.form3, rh.form3);
    add('Schedule strength', sg(ra.sos, 2), sg(rh.sos, 2), ra.sos, rh.sos);
    const rest = (r) => { if (!r.last) return null; const gd = M.etYmd(g.date), dd = (Date.UTC(+gd.slice(0, 4), +gd.slice(4, 6) - 1, +gd.slice(6)) - Date.UTC(+r.last.slice(0, 4), +r.last.slice(4, 6) - 1, +r.last.slice(6))) / 864e5; return dd > 0 ? dd : null; };
    const da = rest(ra), dh = rest(rh);
    if (da || dh) add('Days since last game', da ?? '—', dh ?? '—', da, dh);
    return `<table class="tcmp"><thead><tr><th>${logo(A)} ${esc(A.abbr)}</th><th></th><th>${logo(H)} ${esc(H.abbr)}</th></tr></thead><tbody>
      ${R.map(([k, av, hv, an, hn, hi]) => {
        const cmp = an != null && hn != null && an !== hn ? (hi ? an > hn : an < hn) : null;
        return `<tr><td class="${cmp === true ? 'better' : ''}">${av}</td><th>${k}</th><td class="${cmp === false ? 'better' : ''}">${hv}</td></tr>`;
      }).join('')}</tbody></table><p class="muted small">Ratings are points vs an average team (opponent-adjusted). Ranks out of ${n}. Highlighted = better side.</p>`;
  }

  function injuryBlock(g) {
    const inj = g.a.injuries;
    if (!inj || (!inj.home.feed && !inj.away.feed)) return '<p class="muted">No injury feed for this league. Check team news before betting.</p>';
    const side = (t, s) => `<div><h5>${esc(t.abbr)}${s.lost >= 0.05 ? ` <span class="down small">model −${s.lost.toFixed(1)} pts</span>` : ''}</h5>
      ${s.qbChange ? `<p class="small">🔁 ${esc(s.qbChange.listed)} listed to start instead of ${esc(s.qbChange.usual)}.</p>` : ''}
      ${s.list.length ? `<table class="kv inj">${s.list.map((x) => `<tr><td>${esc(x.n)}${x.pos ? ` <span class="muted small">${esc(x.pos)}</span>` : ''}</td><td class="${/out|doubtful/i.test(x.st) ? 'down' : /questionable|day/i.test(x.st) ? 'gold' : ''}">${esc(x.st)}${x.src === 'nba' ? ' <span class="muted small">official</span>' : ''}</td><td class="muted small">${esc(x.reason || x.note || '')}</td><td>${x.pts > 0 ? `<b class="down">−${x.pts.toFixed(1)}</b>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted small">Nothing reported.</p>'}</div>`;
    return `<div class="two-col">${side(g.away, inj.away)}${side(g.home, inj.home)}</div>
      <p class="muted small">Impact = player value × chance he sits. Players already out for weeks are built into the ratings, so they aren't docked again.${g.a.officialReport ? ` NBA statuses from the official report (${esc(g.a.officialReport)}).` : ''}</p>`;
  }

  function contextBlock(g) {
    const a = g.a, out = [];
    if (a.weather) {
      const w = a.weather;
      out.push(w.indoor ? `<p>🏟️ Indoors${w.venue ? ` (${esc(w.venue)})` : ''}. Weather isn't a factor.</p>`
        : `<p>🌤️ Kickoff forecast${w.city ? ` in ${esc(w.city)}` : ''}: ${w.wind != null ? `${Math.round(w.wind)} mph wind${w.gust ? ` (gusts ${Math.round(w.gust)})` : ''}` : ''}${w.temp != null ? `, ${w.temp}°F` : ''}${w.precip ? `, ${w.precip} in. rain` : ''}.${w.adj ? ` Model total ${sg(w.adj)} pts for wind.` : ''}</p>`);
    }
    if (a.rest && a.rest.notes.length) out.push(`<p>🛌 ${a.rest.notes.map((n) => `${esc(n.team)} ${esc(n.note)} (${sg(n.pts)} pts)`).join(' · ')}</p>`);
    const h = h2hTable(g);
    if (h) out.push(h.replace('<details class="compare">', '<details class="compare" open>'));
    else if (a.h2h) out.push('<p class="muted">No meetings between these teams in recent seasons.</p>');
    return out.join('');
  }

  function allInsights(g) {
    const ins = EdgeInsights.build(g, g.a);
    return `<ul class="insights">${ins.map((x) => `<li class="${x.tone}"><span class="ic">${x.icon}</span><span>${esc(x.t)}</span></li>`).join('')}</ul>`;
  }

  function liveBlock(g) {
    const L = g.a.live || {}, H = g.home, A = g.away;
    if (g.state === 'post') return allInsights(g);
    const tiles = [];
    if (L.winProb != null) tiles.push(`<div class="tile"><span class="k">Live win probability</span><b>${esc(A.abbr)} ${M.pct(1 - L.winProb)} · ${esc(H.abbr)} ${M.pct(L.winProb)}</b><span class="muted small">pregame ${esc(H.abbr)} ${M.pct(g.a.pHome)}</span></div>`);
    if (L.projFinal != null) tiles.push(`<div class="tile"><span class="k">Projected final margin</span><b>${esc((L.projFinal >= 0 ? H : A).abbr)} by ${Math.abs(L.projFinal).toFixed(1)}</b></div>`);
    if (L.pace) tiles.push(`<div class="tile"><span class="k">Scoring pace</span><b>${L.pace.toFixed(1)}</b><span class="muted small">${g.a.mktTotal != null ? `vs total ${half(g.a.mktTotal)}` : ''}${L.lean ? ` · lean ${L.lean}` : ''}</span></div>`);
    return tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : '<p class="muted">Live projections start once enough of the game has been played.</p>';
  }

  function renderBoard() {
    const pre = state.games.filter((g) => g.state === 'pre');
    const picks = pre.filter((g) => g.a.best).sort((a, b) => b.a.best.ev - a.a.best.ev);
    $('topPicks').innerHTML = picks.length ? picks.map(pickCard).join('')
      : '<div class="empty">No bets clear the +2% expected-value bar right now. Leans are in the slate below, and picks appear here as lines move.</div>';
    $('pickCount').textContent = picks.length ? `${picks.length} pick${picks.length > 1 ? 's' : ''} · click any for the full breakdown` : '';

    let list = state.games.slice();
    if (state.league !== 'all') list = list.filter((g) => g.league === state.league);
    if (state.onlyEdges) list = list.filter((g) => g.state === 'pre' && g.a.best);
    const order = { pre: 0, in: 1, post: 2 };
    const byEdge = (a, b) => (b.a.best?.ev ?? -1) - (a.a.best?.ev ?? -1);
    if (state.sort === 'edge') list.sort(byEdge);
    else if (state.sort === 'conf') list.sort((a, b) => (b.a.best?.stars ?? 0) - (a.a.best?.stars ?? 0) || byEdge(a, b));
    else list.sort((a, b) => order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date));
    if (!list.length) { $('gamesGrid').innerHTML = '<div class="empty">No games match this filter.</div>'; return; }
    if (state.sort !== 'time') { $('gamesGrid').innerHTML = `<div class="slate">${list.map(gameRow).join('')}</div>`; return; }
    const groups = Object.keys(LEAGUES).map((k) => [k, list.filter((g) => g.league === k)]).filter(([, gs]) => gs.length);
    $('gamesGrid').innerHTML = groups.map(([k, gs]) => `<div class="slate"><div class="slate-h">${lgName(k)} <span class="muted small">${gs.length} game${gs.length > 1 ? 's' : ''}</span></div>${gs.map(gameRow).join('')}</div>`).join('');
  }

  function renderLive() {
    const live = state.games.filter((g) => g.state === 'in');
    $('liveGrid').innerHTML = live.length ? `<div class="slate">${live.map(gameRow).join('').replace(/id="game-/g, 'id="live-')}</div>` : '<div class="empty">No games in progress. Live projections show up here once games start.</div>';
    const tab = document.querySelector('[data-view="live"]');
    tab.textContent = live.length ? `Live Edges (${live.length})` : 'Live Edges';
  }

  function toggleGame(id, forceOpen) {
    const g = state.games.find((x) => x.id === id);
    if (!g) return;
    const open = forceOpen || !state.open.has(id);
    open ? state.open.add(id) : state.open.delete(id);
    document.querySelectorAll(`.g-row[data-gid="${CSS.escape(id)}"]`).forEach((row) => {
      const wrap = row.parentElement;
      wrap.classList.toggle('open', open);
      row.setAttribute('aria-expanded', open);
      row.querySelector('.gr-chev').textContent = open ? '▴' : '▾';
      wrap.querySelector('.g-detail').innerHTML = open ? gameDetail(g) : '';
    });
  }
  function openFromPick(id) {
    if (!document.getElementById('game-' + id)) { state.league = 'all'; state.onlyEdges = false; $('onlyEdges').checked = false; renderChips(); renderBoard(); }
    toggleGame(id, true);
    const el = document.getElementById('game-' + id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderNews() {
    $('newsGrid').innerHTML = state.news.length ? state.news.slice(0, 30).map((n) => {
      const inner = `${n.image ? `<img src="${esc(n.image)}" alt="" loading="lazy" />` : ''}
        <div><div class="lgtag">${lgName(n.league)}${n.published ? ' · ' + esc(new Date(n.published).toLocaleDateString([], { month: 'short', day: 'numeric' })) : ''}</div>
        <h4>${esc(n.headline)}</h4><div class="muted small">${esc((n.description || '').slice(0, 140))}</div></div>`;
      return n.url ? `<a class="card news-item" href="${esc(n.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div class="card news-item">${inner}</div>`;
    }).join('') : '<div class="empty">No headlines available.</div>';
  }

  // ---------- tracker ----------
  const etDate = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)).replace(/-/g, '');
  const pickKey = (g, b) => `${g.id}|${b.type}|${b.side}`;
  function isTracked(g, b) { return !!b && store.get('eb_picks', []).some((p) => p.key === pickKey(g, b)); }

  function toggleTrack(id) {
    const g = state.games.find((x) => x.id === id);
    if (!g || !g.a.best) return;
    const b = g.a.best;
    const picks = store.get('eb_picks', []);
    const key = pickKey(g, b);
    const i = picks.findIndex((p) => p.key === key);
    if (i >= 0) picks.splice(i, 1);
    else picks.push({
      key, eventId: g.id, league: g.league, date: etDate(g.date), when: g.date, demo: state.demo,
      type: b.type, side: b.side, line: b.line, am: b.am, label: b.label, book: b.book, prob: b.prob, ev: b.ev, units: b.units,
      matchup: `${g.away.abbr} @ ${g.home.abbr}`, result: null,
    });
    store.set('eb_picks', picks);
    renderBoard(); renderTracker();
  }

  async function gradeTracker() {
    const picks = store.get('eb_picks', []);
    const pending = picks.filter((p) => !p.result);
    if (!pending.length) return;
    const byId = new Map(state.games.map((g) => [g.id, g]));
    const fetched = new Map();
    for (const p of pending) {
      let g = byId.get(p.eventId);
      if ((!g || g.state !== 'post') && !p.demo && !state.demo && new Date(p.when) < Date.now() - 3 * 3600e3) {
        const k = p.league + p.date;
        if (!fetched.has(k)) fetched.set(k, loadScoreboard(p.league, p.date).catch(() => []));
        const evs = await fetched.get(k);
        g = evs.find((e) => e.id === p.eventId) || g;
      }
      if (g) { const r = M.gradePick(p, g); if (r) { p.result = r; p.final = `${g.away.abbr} ${g.away.score} – ${g.home.abbr} ${g.home.score}`; } }
    }
    store.set('eb_picks', picks);
  }

  function renderTracker() {
    const picks = store.get('eb_picks', []).slice().sort((a, b) => new Date(b.when) - new Date(a.when));
    const graded = picks.filter((p) => p.result);
    const w = graded.filter((p) => p.result === 'W').length, l = graded.filter((p) => p.result === 'L').length, pu = graded.length - w - l;
    let profit = 0, risked = 0;
    graded.forEach((p) => { risked += p.units; profit += p.result === 'W' ? p.units * (M.amToDec(p.am) - 1) : p.result === 'L' ? -p.units : 0; });
    const roi = risked ? profit / risked : 0;
    $('trackerSummary').innerHTML = [
      ['Record', `${w}-${l}${pu ? '-' + pu : ''}`], ['Units', `<span class="${profit >= 0 ? 'up' : 'down'}">${profit >= 0 ? '+' : ''}${profit.toFixed(2)}u</span>`],
      ['ROI', `<span class="${roi >= 0 ? 'up' : 'down'}">${M.pct(roi, 1)}</span>`], ['Pending', picks.length - graded.length],
    ].map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
    $('trackerList').innerHTML = picks.length ? `<table><thead><tr><th>Date</th><th>League</th><th>Game</th><th>Pick</th><th>Units</th><th>Model EV</th><th>Result</th><th></th></tr></thead><tbody>
      ${picks.map((p) => `<tr><td>${esc(new Date(p.when).toLocaleDateString([], { month: 'short', day: 'numeric' }))}</td><td>${lgName(p.league)}</td>
      <td>${esc(p.matchup)}${p.final ? `<div class="muted small">${esc(p.final)}</div>` : ''}</td><td><b>${esc(p.label)}</b>${p.demo ? ' <span class="tag">sample</span>' : ''}</td>
      <td>${p.units}u</td><td class="up">+${M.pct(p.ev, 1)}</td><td class="res ${p.result || ''}">${p.result || '<span class="muted">Pending</span>'}</td>
      <td><button class="btn small" data-del="${esc(p.key)}">✕</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No tracked picks yet. Hit <b>+ Track</b> on any model pick to start a record.</div>';
  }

  // ---------- tools ----------
  function frac(dec) {
    const x = dec - 1; let best = [1, 1], err = 1;
    for (let d = 1; d <= 100; d++) { const n = Math.round(x * d); const e = Math.abs(n / d - x); if (e < err - 1e-9) { err = e; best = [n, d]; } if (e < 1e-6) break; }
    return `${best[0]}/${best[1]}`;
  }
  function initTools() {
    const am = $('convAm'), dec = $('convDec');
    const fromAm = () => { const v = num(am.value); if (!v || Math.abs(v) < 100) return; const d = M.amToDec(v); dec.value = d.toFixed(3); $('convFrac').value = frac(d); $('convProb').value = M.pct(M.amToProb(v), 2); };
    const fromDec = () => { const d = parseFloat(dec.value); if (!(d > 1)) return; const a = M.decToAm(d); am.value = a; $('convFrac').value = frac(d); $('convProb').value = M.pct(1 / d, 2); };
    am.addEventListener('input', fromAm); dec.addEventListener('input', fromDec); fromAm();

    const ev = () => {
      const a = num($('evOdds').value), p = parseFloat($('evProb').value) / 100, bank = parseFloat($('evBank').value) || 0;
      if (!a || Math.abs(a) < 100 || !(p > 0 && p < 1)) { $('evOut').innerHTML = 'Enter odds like -110 or +150 and a probability.'; return; }
      const d = M.amToDec(a), e = p * d - 1, k = Math.max(0, ((d - 1) * p - (1 - p)) / (d - 1));
      $('evOut').innerHTML = `Breakeven: <b>${M.pct(M.amToProb(a), 1)}</b><br>Fair odds: <b>${M.fmtAm(M.probToAm(p))}</b><br>EV per $100: <b class="${e >= 0 ? 'up' : 'down'}">${e >= 0 ? '+' : ''}$${(e * 100).toFixed(2)}</b><br>
        Full Kelly: ${M.pct(k, 1)} · <b>¼ Kelly: $${(k * 0.25 * bank).toFixed(2)}</b>${e < 0 ? '<br><span class="down">Negative EV, so pass.</span>' : ''}`;
    };
    ['evOdds', 'evProb', 'evBank'].forEach((id) => $(id).addEventListener('input', ev)); ev();

    const legs = $('parlayLegs');
    const addLeg = (v) => { const d = document.createElement('div'); d.className = 'leg'; d.innerHTML = `<input type="number" value="${v}" placeholder="-110" /><button class="btn small">✕</button>`; legs.appendChild(d); parlay(); };
    const parlay = () => {
      const odds = [...legs.querySelectorAll('input')].map((i) => num(i.value)).filter((v) => v && Math.abs(v) >= 100);
      if (!odds.length) { $('parlayOut').innerHTML = 'Add legs.'; return; }
      const d = odds.reduce((acc, a) => acc * M.amToDec(a), 1), stake = parseFloat($('parlayStake').value) || 0;
      const fairP = odds.reduce((acc, a) => acc * M.amToProb(a), 1);
      $('parlayOut').innerHTML = `${odds.length}-leg parlay at <b>${M.fmtAm(M.decToAm(d))}</b> (${d.toFixed(2)})<br>Payout: <b>$${(stake * d).toFixed(2)}</b> · Profit $${(stake * (d - 1)).toFixed(2)}<br>
        Implied hit rate: ${M.pct(fairP, 1)}<br><span class="muted small">Parlays multiply the book's edge. Every leg needs its own edge.</span>`;
    };
    legs.addEventListener('input', parlay);
    legs.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') { e.target.parentElement.remove(); parlay(); } });
    $('addLeg').addEventListener('click', () => addLeg(-110));
    $('parlayStake').addEventListener('input', parlay);
    addLeg(-110); addLeg(-110);

    const vig = () => {
      const a = num($('vigA').value), b = num($('vigB').value);
      if (!a || !b || Math.abs(a) < 100 || Math.abs(b) < 100) return;
      const nv = M.noVig(a, b);
      $('vigOut').innerHTML = `Book hold: <b>${M.pct(nv.hold / (1 + nv.hold), 2)}</b><br>No-vig: A ${M.pct(nv.a, 1)} (${M.fmtAm(M.probToAm(nv.a))}) · B ${M.pct(nv.b, 1)} (${M.fmtAm(M.probToAm(nv.b))})`;
    };
    ['vigA', 'vigB'].forEach((id) => $(id).addEventListener('input', vig)); vig();
  }

  // ---------- wiring ----------
  function renderAll() {
    $('demoBanner').classList.toggle('hidden', !state.demo);
    const fs = $('feedStatus');
    fs.textContent = state.demo ? 'Sample data' : '● Live feed';
    fs.className = 'pill ' + (state.demo ? 'warn' : 'ok');
    $('lastUpdated').textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    const od = $('oddsStatus');
    if (state.odds && state.odds.updated && !state.demo) {
      const mins = Math.round((Date.now() - new Date(state.odds.updated)) / 60000);
      const nbooks = new Set(Object.values(state.odds.leagues).flat().flatMap((e) => e.books.map((b) => b.title))).size;
      od.textContent = `${nbooks} books · odds ${mins < 60 ? mins + 'm' : Math.round(mins / 60) + 'h'} old`;
      od.classList.remove('hidden');
    } else od.classList.add('hidden');
    renderTickers(); renderChips(); renderBoard(); renderLive(); renderNews(); renderTracker(); renderRatings(); renderModel();
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('button, a, summary, input, select')) {
      const row = e.target.closest('.g-row'), card = e.target.closest('[data-open]');
      if (row) return toggleGame(row.dataset.gid);
      if (card) return openFromPick(card.dataset.open);
    }
    const t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('tab')) {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + t.dataset.view));
    } else if (t.dataset.pr) {
      state.prLeague = t.dataset.pr; renderRatings();
    } else if (t.classList.contains('chip')) {
      state.league = t.dataset.l; renderChips(); renderBoard();
    } else if (t.classList.contains('track')) {
      toggleTrack(t.dataset.id);
    } else if (t.dataset.del) {
      store.set('eb_picks', store.get('eb_picks', []).filter((p) => p.key !== t.dataset.del)); renderTracker(); renderBoard();
    } else if (t.id === 'refreshBtn') {
      loadAll();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest && e.target.closest('.g-row'), card = e.target.closest && e.target.closest('[data-open]');
    if (row) { e.preventDefault(); toggleGame(row.dataset.gid); } else if (card) { e.preventDefault(); openFromPick(card.dataset.open); }
  });
  $('onlyEdges').addEventListener('change', (e) => { state.onlyEdges = e.target.checked; renderBoard(); });
  $('sortBy').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });

  function showView(v) {
    const t = document.querySelector(`.tab[data-view="${v}"]`);
    if (!t) return;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.view').forEach((x) => x.classList.toggle('active', x.id === 'view-' + v));
  }
  if (location.hash) showView(location.hash.slice(1));
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

  initTools();
  loadAll();
  setInterval(() => { if (!document.hidden) loadAll(); }, REFRESH_MS);
})();
