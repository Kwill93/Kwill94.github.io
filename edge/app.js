/* EdgeBoard app: data loading, rendering, tickers, tracker, tools. */
(function () {
  'use strict';
  const M = window.EdgeModel;
  const LEAGUES = M.LEAGUES;
  const API = 'https://site.api.espn.com/apis/site/v2/sports/';
  const REFRESH_MS = 60_000;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = { games: [], news: [], demo: false, league: 'all', onlyEdges: false, sort: 'time', ratings: null, odds: null, prLeague: 'nfl' };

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

  const num = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    const s = String(v).trim().toUpperCase();
    if (s === 'EVEN' || s === 'EV') return 100;
    const n = parseFloat(s.replace(/^[OU]/, ''));
    return isNaN(n) ? null : n;
  };

  function parseOdds(o, home, away, league) {
    if (!o) return null;
    const out = { provider: o.provider && o.provider.name };
    out.homeML = num(o.homeTeamOdds && o.homeTeamOdds.moneyLine) ?? num(o.moneyline?.home?.close?.odds) ?? num(o.moneyline?.home?.open?.odds);
    out.awayML = num(o.awayTeamOdds && o.awayTeamOdds.moneyLine) ?? num(o.moneyline?.away?.close?.odds) ?? num(o.moneyline?.away?.open?.odds);
    out.total = num(o.overUnder) ?? num(o.total?.over?.close?.line);
    // spread from "details" like "KC -3.5" (most reliable for side)
    const d = String(o.details || '').trim();
    const m = d.match(/^(\S+)\s+([+-]?\d+(?:\.\d+)?)$/);
    if (/^(EVEN|PK|PICK)/i.test(d)) out.spread = 0;
    else if (m) {
      const v = parseFloat(m[2]);
      if (m[1] === home.abbr) out.spread = v;
      else if (m[1] === away.abbr) out.spread = -v;
    }
    if (out.spread == null && num(o.spread) != null) out.spread = num(o.spread);
    // hockey/soccer "details" carry a moneyline, not a spread; also reject anything absurd
    if (out.spread != null && (LEAGUES[league].sigma < 5 ? Math.abs(out.spread) > 3 : Math.abs(out.spread) > 70)) out.spread = null;
    const hs = num(o.homeTeamOdds?.spreadOdds) ?? num(o.pointSpread?.home?.close?.odds);
    const as = num(o.awayTeamOdds?.spreadOdds) ?? num(o.pointSpread?.away?.close?.odds);
    if (hs != null && as != null) out.spreadPrice = { home: hs, away: as };
    if (out.homeML == null && out.awayML == null && out.spread == null && out.total == null) return null;
    return out;
  }

  function normTeam(c) {
    const recs = c.records || [];
    const rt = (recs.find((r) => r.type === 'total' || r.name === 'overall' || r.name === 'All Splits') || recs[0] || {}).summary;
    return {
      id: c.team.id, abbr: c.team.abbreviation, name: c.team.displayName, short: c.team.shortDisplayName || c.team.name,
      logo: c.team.logo, score: parseInt(c.score, 10) || 0, record: M.parseRecord(rt), recordText: rt || '',
      homeRec: (recs.find((r) => r.type === 'home') || {}).summary, awayRec: (recs.find((r) => r.type === 'road' || r.type === 'away') || {}).summary,
      winner: c.winner,
    };
  }

  function normEvent(ev, league) {
    const c = ev.competitions && ev.competitions[0];
    if (!c) return null;
    const H = c.competitors.find((x) => x.homeAway === 'home');
    const A = c.competitors.find((x) => x.homeAway === 'away');
    if (!H || !A) return null;
    const st = c.status || ev.status;
    const home = normTeam(H), away = normTeam(A);
    return {
      id: ev.id, league, date: ev.date, neutral: !!c.neutralSite,
      state: st.type.state, detail: st.type.shortDetail, period: st.period, clock: st.clock, displayClock: st.displayClock,
      home, away, odds: parseOdds(c.odds && c.odds[0], home, away, league),
      broadcast: (c.broadcasts && c.broadcasts[0] && c.broadcasts[0].names || [])[0],
    };
  }

  async function loadScoreboard(league, date) {
    const q = league === 'ncaab' ? '?groups=50&limit=200' : league === 'ncaaf' ? '?groups=80&limit=200' : '';
    const sep = q ? '&' : '?';
    const url = API + LEAGUES[league].path + '/scoreboard' + q + (date ? `${sep}dates=${date}` : '');
    const j = await getJSON(url);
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
    const [ratings, odds, injuries, gameday, h2h] = await Promise.all([get('ratings.json'), get('odds.json'), get('injuries.json'), get('gameday.json'), get('h2h.json')]);
    state.ratings = ratings; state.odds = odds; state.injuries = injuries; state.gameday = gameday; state.h2h = h2h;
  }

  const normName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/^la /, 'los angeles ').replace(/[^a-z0-9]/g, '');
  const mascot = (s) => String(s || '').trim().split(/\s+/).pop().toLowerCase();
  function nameScore(espn, odds) {
    const a = normName(espn), b = normName(odds);
    if (a === b) return 2;
    if (a.length > 5 && b.length > 5 && (a.includes(b) || b.includes(a))) return 1.5;
    return mascot(espn) === mascot(odds) ? 1 : 0;
  }
  // Find this game's event in odds.json and orient each book to ESPN's home/away.
  function matchBooks(g) {
    const events = state.odds && state.odds.leagues && state.odds.leagues[g.league];
    if (!events) return null;
    let best = null, bestScore = 0;
    for (const e of events) {
      if (Math.abs(new Date(e.start) - new Date(g.date)) > 18 * 3600e3) continue;
      for (const flip of [false, true]) {
        const h = nameScore(g.home.name, flip ? e.away : e.home), a = nameScore(g.away.name, flip ? e.home : e.away);
        if (h && a && h + a >= 3 && h + a > bestScore) { best = { e, flip }; bestScore = h + a; }
      }
    }
    if (!best) return null;
    return best.e.books.map((b) => best.flip ? {
      title: b.title, t: b.t,
      ml: b.ml && [b.ml[1], b.ml[0]], sp: b.sp && [b.sp[2], b.sp[3], b.sp[0], b.sp[1]], tot: b.tot,
    } : b);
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
    state.games.forEach((g) => {
      const ext = state.demo ? {} : { ratings: state.ratings && state.ratings.leagues[g.league], books: matchBooks(g),
        injuries: state.injuries && state.injuries.leagues && state.injuries.leagues[g.league], gameday: state.gameday };
      g.postRatings = !!(state.ratings && g.state === 'post' && new Date(state.ratings.updated) > new Date(g.date));
      g.a = M.analyze(g, ext); trackOpeningLine(g);
      g.a.h2h = state.h2h && state.h2h.games && state.h2h.games[g.id];
      if (g.league === 'nba' && state.injuries && state.injuries.official) {
        const o = state.injuries.official;
        g.a.officialReport = `published ${o.published.replace(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2}) ET$/, (m, mo, d, hh, mm) => `${+mo}/${+d} ${((+hh + 11) % 12) + 1}:${mm} ${+hh >= 12 ? 'PM' : 'AM'} ET`)}`;
        g.a.notSubmitted = o.notSubmitted || [];
      }
    });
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
  const mvSpan = (v, digits = 1, invert = false) => {
    if (!v) return '';
    const good = invert ? v < 0 : v > 0;
    return `<div class="mv ${good ? 'up' : 'down'}">${v > 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(digits)}</div>`;
  };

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
  function teamRow(t, p, g) {
    const showScore = g.state !== 'pre';
    const loser = g.state === 'post' && t.score < (t === g.home ? g.away.score : g.home.score);
    return `<div class="team-row ${loser ? 'loser' : ''}">${logo(t)}
      <div class="nm">${esc(t.short || t.name)}<span class="rec">${esc(t.recordText)}</span></div>
      <div class="prob" title="Win probability (blended)">${p != null ? M.pct(p) : ''}</div>
      <div class="sc">${showScore ? t.score : ''}</div></div>`;
  }

  function gameCard(g) {
    const a = g.a, o = g.odds || {};
    const pH = a.pHome;
    const tracked = isTracked(g, a.best);
    const half = (x) => (x == null ? null : Math.round(x * 2) / 2);
    const sp = half(a.mktSpread), nb = a.books.length;
    const fav = sp != null ? (sp <= 0 ? g.home : g.away) : null;
    const mlA = nb ? bestOf(a.books, (b) => b.ml && b.ml[0]) : o.awayML, mlH = nb ? bestOf(a.books, (b) => b.ml && b.ml[1]) : o.homeML;
    const lines = `<div class="lines">
      <div class="line-box"><div class="k">Spread${nb ? ' (cons.)' : ''}</div><div class="v">${fav ? esc(fav.abbr) + ' ' + M.fmtLine(-Math.abs(sp)) : '—'}</div>${g.move ? mvSpan(g.move.spread, 1, true) : ''}</div>
      <div class="line-box"><div class="k">${nb ? 'Best ML' : 'Moneyline'}</div><div class="v">${mlA != null ? M.fmtAm(mlA) + ' / ' + M.fmtAm(mlH) : '—'}</div></div>
      <div class="line-box"><div class="k">Total${nb ? ' (cons.)' : ''}</div><div class="v">${half(a.mktTotal) ?? '—'}</div>${g.move ? mvSpan(g.move.total) : ''}</div>
    </div>`;

    let verdict = '';
    if (g.state === 'pre') {
      if (a.best) {
        const b = a.best;
        verdict = `<div class="pick"><div>
          <div class="lbl">MODEL PICK · ${b.units}u</div>
          <div class="txt">${esc(b.label)}</div>
          <div class="why">${b.book && nb ? `Best price at <b>${esc(b.book)}</b> · ` : ''}${M.pct(b.prob, 1)} to hit vs ${M.pct(b.breakeven, 1)} breakeven · EV <b class="up">+${M.pct(b.ev, 1)}</b></div>
          <div class="stars">${stars(b.stars)}</div></div>
          <button class="btn small track ${tracked ? 'tracked' : ''}" data-id="${esc(g.id)}">${tracked ? '✓ Tracked' : '+ Track'}</button></div>`;
      } else if (!a.suspect) {
        verdict = `<div class="lean"><span class="lbl">LEAN</span> ${esc(EdgeInsights.lean(g, a))}<div class="muted small">Edge too small to beat the vig. Information only, not a bet.</div></div>`;
      }
    }
    const ins = EdgeInsights.build(g, a);
    const li = (x) => `<li class="${x.tone}"><span class="ic">${x.icon}</span><span>${esc(x.t)}</span></li>`;
    const insights = `<div class="ins-wrap"><div class="ins-h">INSIGHTS</div><ul class="insights">${ins.slice(0, 4).map(li).join('')}</ul>` +
      (ins.length > 4 ? `<details class="more"><summary>${ins.length - 4} more insight${ins.length > 5 ? 's' : ''}</summary><ul class="insights">${ins.slice(4).map(li).join('')}</ul></details>` : '') + '</div>';

    const tags = (a.tags || []).map((t) => `<span class="tag ${t.cls}">${esc(t.t)}</span>`).join('');
    const top = `<div class="gc-top"><span><span class="lgtag">${lgName(g.league)}</span>${g.broadcast ? ' · ' + esc(g.broadcast) : ''}</span>
      <span class="${g.state === 'in' ? 'live' : ''}">${g.state === 'in' ? '● ' : ''}${esc(statusText(g))}</span></div>`;
    const bar = `<div class="prob-bar" title="Blended win probability"><div class="a" style="width:${(1 - pH) * 100}%"></div><div class="h" style="width:${pH * 100}%"></div></div>`;
    return `<div class="card game-card ${a.best && g.state === 'pre' ? 'has-pick' : ''}">${top}
      ${teamRow(g.away, 1 - pH, g)}${teamRow(g.home, pH, g)}${bar}${lines}${verdict}${insights}
      ${tags ? `<div class="tags">${tags}</div>` : ''}${nb ? compareTable(g) : ''}${h2hTable(g)}</div>`;
  }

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
  function renderModel() {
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

  function renderBoard() {
    const pre = state.games.filter((g) => g.state === 'pre');
    const top = pre.filter((g) => g.a.best).sort((a, b) => b.a.best.ev - a.a.best.ev).slice(0, 4);
    $('topPicks').innerHTML = top.length ? top.map((g, i) => {
      const b = g.a.best;
      return `<div class="top-pick"><div class="rank">#${i + 1} · ${lgName(g.league)} · ${esc(timeStr(g.date))}</div>
        <div class="txt">${esc(b.label)}</div>
        <div class="mu">${esc(g.away.name)} @ ${esc(g.home.name)}</div>
        <div class="stars" style="color:var(--gold)">${stars(b.stars)}</div>
        <div class="stats"><span>EV <b>+${M.pct(b.ev, 1)}</b></span><span>Win ${M.pct(b.prob)}</span><span>${b.units}u</span></div></div>`;
    }).join('') : '<div class="empty">No pregame edges above +2% EV right now. Check back as lines move.</div>';

    let list = state.games.slice();
    if (state.league !== 'all') list = list.filter((g) => g.league === state.league);
    if (state.onlyEdges) list = list.filter((g) => g.state === 'pre' && g.a.best);
    const order = { pre: 0, in: 1, post: 2 };
    list.sort((a, b) => {
      if (state.sort === 'edge') return (b.a.best?.ev ?? -1) - (a.a.best?.ev ?? -1);
      if (state.sort === 'conf') return (b.a.best?.stars ?? 0) - (a.a.best?.stars ?? 0) || (b.a.best?.ev ?? -1) - (a.a.best?.ev ?? -1);
      return order[a.state] - order[b.state] || new Date(a.date) - new Date(b.date);
    });
    $('gamesGrid').innerHTML = list.length ? list.map(gameCard).join('') : '<div class="empty">No games match this filter.</div>';
  }

  function renderLive() {
    const live = state.games.filter((g) => g.state === 'in');
    $('liveGrid').innerHTML = live.length ? live.map(gameCard).join('') : '<div class="empty">No games in progress. Live pace projections show up here once games start.</div>';
    const tab = document.querySelector('[data-view="live"]');
    tab.textContent = live.length ? `Live Edges (${live.length})` : 'Live Edges';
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
  $('onlyEdges').addEventListener('change', (e) => { state.onlyEdges = e.target.checked; renderBoard(); });
  $('sortBy').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });

  initTools();
  loadAll();
  setInterval(() => { if (!document.hidden) loadAll(); }, REFRESH_MS);
})();
