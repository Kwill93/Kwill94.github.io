/* EdgeBoard shared logic: ESPN normalization, odds matching and per-game analysis.
   Used by the site (app.js) and by the daily newsletter job (scripts/newsletter.mjs). */
(function (global) {
  'use strict';
  const M = global.EdgeModel;
  const LEAGUES = M.LEAGUES;
  const API = 'https://site.api.espn.com/apis/site/v2/sports/';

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

  function scoreboardUrl(league, date) {
    const q = league === 'ncaab' ? '?groups=50&limit=200' : league === 'ncaaf' ? '?groups=80&limit=200' : '';
    const sep = q ? '&' : '?';
    return API + LEAGUES[league].path + '/scoreboard' + q + (date ? `${sep}dates=${date}` : '');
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
  function matchBooks(g, odds) {
    const events = odds && odds.leagues && odds.leagues[g.league];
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

  /** Run the model + context for one game. data = { ratings, odds, injuries, gameday, h2h }. */
  function analyzeGame(g, data, demo) {
    const ext = demo ? {} : { ratings: data.ratings && data.ratings.leagues[g.league], books: matchBooks(g, data.odds),
      injuries: data.injuries && data.injuries.leagues && data.injuries.leagues[g.league], gameday: data.gameday };
    g.postRatings = !!(data.ratings && g.state === 'post' && new Date(data.ratings.updated) > new Date(g.date));
    g.a = M.analyze(g, ext);
    g.a.h2h = data.h2h && data.h2h.games && data.h2h.games[g.id];
    if (g.league === 'nba' && data.injuries && data.injuries.official) {
      const o = data.injuries.official;
      g.a.officialReport = `published ${o.published.replace(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2}) ET$/, (m, mo, d, hh, mm) => `${+mo}/${+d} ${((+hh + 11) % 12) + 1}:${mm} ${+hh >= 12 ? 'PM' : 'AM'} ET`)}`;
      g.a.notSubmitted = o.notSubmitted || [];
    }
    return g;
  }

  global.EdgeShared = { API, num, parseOdds, normTeam, normEvent, scoreboardUrl, matchBooks, analyzeGame };
})(typeof window !== 'undefined' ? window : globalThis);
