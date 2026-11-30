/* EdgeBoard prediction model: pure functions, no DOM. */
(function (global) {
  'use strict';

  // Per-league settings.
  //   sigma: std-dev of final margin (points/goals/runs)
  //   hfa:   home-field advantage in the same units
  //   k:     pseudo-games of .500 added to records (shrinkage)
  //   periods/periodMin: regulation length for live pace projection
  //   sigmaT: std-dev of the final total vs. a good projection (totals picks only)
  //   rest(days): points added for rest situations; priority: featured leagues
  const LEAGUES = {
    nfl:   { name: 'NFL',   path: 'football/nfl',                       sigma: 13.5, sigmaT: 10, hfa: 1.5,  k: 4,  periods: 4, periodMin: 15, priority: true,
             rest: (d) => (d >= 13 && d <= 20 ? { pts: 1.0, note: 'off bye' } : null) },
    ncaaf: { name: 'NCAAF', path: 'football/college-football',          sigma: 16.0, sigmaT: 14, hfa: 3.0,  k: 3,  periods: 4, periodMin: 15, priority: true,
             rest: (d) => (d >= 13 && d <= 20 ? { pts: 0.75, note: 'off bye' } : null) },
    nba:   { name: 'NBA',   path: 'basketball/nba',                     sigma: 12.0, sigmaT: 17, hfa: 2.5,  k: 10, periods: 4, periodMin: 12, priority: true,
             rest: (d) => (d === 1 ? { pts: -1.5, note: 'on back-to-back' } : d >= 3 ? { pts: 0.5, note: `${d - 1} days rest` } : null) },
    ncaab: { name: 'NCAAB', path: 'basketball/mens-college-basketball', sigma: 11.0, hfa: 3.5,  k: 6,  periods: 2, periodMin: 20 },
    nhl:   { name: 'NHL',   path: 'hockey/nhl',                         sigma: 2.3,  hfa: 0.15, k: 10, periods: 3, periodMin: 20 },
    mlb:   { name: 'MLB',   path: 'baseball/mlb',                       sigma: 4.2,  hfa: 0.2,  k: 20, periods: 9, periodMin: null },
    epl:   { name: 'EPL',   path: 'soccer/eng.1',                       sigma: 1.7,  hfa: 0.3,  k: 5,  periods: 2, periodMin: 45, soccer: true },
  };

  const MODEL_WEIGHT = 0.35;   // weight of team-strength model vs. market
  const MIN_EV = 0.02;         // +2% EV threshold for a pick
  const SPREAD_PRICE = -110;   // assumed spread juice when not provided

  // ---------- odds math ----------
  const amToProb = (am) => (am > 0 ? 100 / (am + 100) : -am / (-am + 100));
  const amToDec = (am) => (am > 0 ? 1 + am / 100 : 1 + 100 / -am);
  const decToAm = (d) => (d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)));
  const probToAm = (p) => (p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
  const fmtAm = (am) => (am == null || isNaN(am) ? '—' : am > 0 ? '+' + am : String(am));
  const fmtLine = (x) => (x == null ? '—' : x === 0 ? 'PK' : x > 0 ? '+' + x : String(x));
  const pct = (p, d = 0) => (p * 100).toFixed(d) + '%';

  function noVig(amA, amB) {
    const a = amToProb(amA), b = amToProb(amB);
    return { a: a / (a + b), b: b / (a + b), hold: a + b - 1 };
  }

  // Standard normal CDF (Abramowitz-Stegun erf)
  function normCdf(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }
  // Inverse normal CDF (Acklam)
  function normInv(p) {
    p = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425;
    let q, r;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }

  function parseRecord(summary) {
    if (!summary) return null;
    const parts = String(summary).split('-').map((n) => parseInt(n, 10));
    if (parts.length < 2 || parts.some(isNaN)) return null;
    // NHL "W-L-OTL": treat OTL as half a loss; soccer "W-D-L" handled by caller flag
    return { w: parts[0], l: parts[1], t: parts[2] || 0 };
  }

  function shrunkWinPct(rec, k, soccer) {
    if (!rec) return 0.5;
    let w = rec.w, l = rec.l, t = rec.t;
    if (soccer) { // ESPN soccer summary is W-D-L
      const draws = rec.l; l = rec.t; t = draws;
    }
    const gp = w + l + t;
    return (w + 0.5 * t + 0.5 * k) / (gp + k);
  }

  function log5(a, b) {
    const den = a + b - 2 * a * b;
    return den === 0 ? 0.5 : (a - a * b) / den;
  }

  // ---------- core analysis ----------
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const etYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)).replace(/-/g, '');
  const ymdDays = (a, b) => (Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6)) - Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6))) / 864e5;

  function restAdj(game, L, rh, ra) {
    const out = { home: 0, away: 0, notes: [] };
    if (!L.rest) return out;
    const gd = etYmd(game.date);
    [['home', rh], ['away', ra]].forEach(([side, r]) => {
      if (!r.last) return;
      const days = ymdDays(gd, r.last);
      if (days <= 0) return;
      const adj = L.rest(days);
      if (adj) { out[side] = adj.pts; out.notes.push({ team: game[side].abbr, ...adj }); }
    });
    return out;
  }

  // Chance a listed player sits, by report status.
  function missProb(status, league) {
    const st = String(status || '').toLowerCase();
    if (/\bactive\b|available/.test(st) && !/inactive/.test(st)) return 0;
    if (/out|injured reserve|suspen|ir\b|pup/.test(st)) return 1;
    if (st.includes('doubtful')) return 0.8;
    if (st.includes('questionable')) return league === 'nfl' ? 0.3 : 0.5;
    if (st.includes('probable')) return 0.05;   // NBA official 'Probable' players almost always play
    if (st.includes('day-to-day')) return 0.25;
    return 0.5;
  }
  /**
   * Points lost to injuries per side. Only players still in the rotation count (they played in one of
   * the team's last 3 games); longer absences are already baked into the ratings.
   */
  function injuryAdj(game, rh, ra, inj, league, starters) {
    const side = (team, rt, listed) => {
      const list = (inj && inj[team.id]) || [];
      const res = { lost: 0, list: [], feed: !!inj };
      // nflverse lists a different starting QB than the one the ratings were built with
      if (rt.qb && listed && listed !== rt.qb.n) res.qbChange = { usual: rt.qb.n, listed, pts: rt.qb.pts };
      for (const i of list) {
        const p = missProb(i.st, league);
        if (!p) continue;   // cleared to play
        let pts = 0, note = '';
        if (rt.players) {                                   // basketball
          const pl = rt.players.find((x) => x.id === i.id || x.n === i.n);
          if (pl && pl.recent) { pts = pl.pts * p; note = `${pl.min} min, game score ${pl.gs}`; }
          else if (pl) note = 'already missing games, reflected in rating';
        } else if (rt.qb && (rt.qb.id === i.id || rt.qb.n === i.n)) {   // football: starting QB
          pts = rt.qb.pts * p; note = 'starting QB';
        } else if (rt.skill && rt.skill.some((x) => x.id === i.id || x.n === i.n)) note = 'key skill player (not modeled)';
        res.lost += pts;
        res.list.push({ n: i.n, pos: i.pos, st: i.st, c: i.c, p, pts: +pts.toFixed(2), note, src: i.src, reason: i.reason });
      }
      if (res.qbChange) {   // the starter change replaces (not adds to) any injury-report discount for the same QB
        const qbInj = res.list.find((x) => x.note === 'starting QB');
        res.lost = res.lost - (qbInj ? qbInj.pts : 0) + res.qbChange.pts;
      }
      res.list.sort((a, b) => b.pts - a.pts || (b.note ? 1 : 0) - (a.note ? 1 : 0));
      return res;
    };
    return { home: side(game.home, rh, starters && starters.h), away: side(game.away, ra, starters && starters.a) };
  }

  /**
   * game: normalized game.  ext.ratings: that league's entry in ratings.json.
   * ext.books: odds per sportsbook, oriented to this game's home/away:
   *   { title, ml: [awayAm, homeAm], sp: [awayPt, awayAm, homePt, homeAm], tot: [overPt, overAm, underPt, underAm] }
   */
  function analyze(game, ext = {}) {
    // Backtested error sizes (and the learned model weight) override the defaults when available.
    const MM = (ext.ratings && ext.ratings.model) || {};
    const L0 = LEAGUES[game.league];
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const L = { ...L0,
      sigma: MM.sigma && MM.n >= 60 ? clamp(MM.sigma, 0.8 * L0.sigma, 1.3 * L0.sigma) : L0.sigma,
      sigmaT: L0.sigma < 5 ? null : MM.sigmaT && MM.n >= 60 ? MM.sigmaT : L0.sigmaT };
    const out = { league: L, picks: [], best: null, tags: [], source: 'records', sigma: L.sigma };

    // 1. team strength -> model margin (home perspective)
    const R = ext.ratings && ext.ratings.teams;
    const rh = R && R[game.home.id], ra = R && R[game.away.id];
    const hfa = game.neutral ? 0 : (ext.ratings && ext.ratings.hfa) ?? L.hfa;
    let modelMargin, modelTotal = null;
    if (rh && ra && rh.gp >= 2 && ra.gp >= 2) {
      out.source = 'ratings';
      out.ratings = { home: rh, away: ra };
      out.rest = restAdj(game, L, rh, ra);
      const ok = MM.n >= 60;
      // pace: expected possessions relative to an average game (basketball efficiency model)
      const PM = ext.ratings.pace && ext.ratings.pace.mu;
      const pf = PM && rh.pace != null && ra.pace != null ? (PM + rh.pace + ra.pace) / PM : 1;
      out.pace = PM && rh.pace != null ? { poss: PM * pf, avg: PM } : null;
      out.injuries = injuryAdj(game, rh, ra, ext.injuries, game.league, ext.gameday && ext.gameday.starters && ext.gameday.starters[game.id]);
      out.league3 = MM.context && MM.context.threePct;
      const parts = {
        ratings: (rh.rating - ra.rating) * (MM.marginPace ? pf : 1),
        home: hfa * (MM.marginPace ? pf : 1),
        rest: out.rest.home - out.rest.away,
        injuries: out.injuries.away.lost - out.injuries.home.lost,
        bias: ok ? MM.bias || 0 : 0,
      };
      out.parts = parts;
      modelMargin = parts.ratings + parts.home + parts.rest + parts.injuries + parts.bias;
      if (ext.ratings.mu && L.sigmaT && rh.off != null) {
        modelTotal = (2 * ext.ratings.mu + rh.off - ra.def + ra.off - rh.def) * (MM.totalsPace ? pf : 1) + (ok ? MM.totalBias || 0 : 0);
      }
      // kickoff weather (Open-Meteo): wind lowers totals by a learned amount per mph over 10
      const wx = ext.gameday && ext.gameday.weather && ext.gameday.weather[game.id];
      if (wx) {
        out.weather = { ...wx, adj: 0, beta: MM.wind ? MM.wind.beta : null };
        if (!wx.indoor && wx.wind != null && MM.wind && modelTotal != null) {
          out.weather.adj = MM.wind.beta * Math.max(0, wx.wind - 10);
          modelTotal += out.weather.adj;
        }
      }
    } else {
      const wh = shrunkWinPct(game.home.record, L.k, L.soccer);
      const wa = shrunkWinPct(game.away.record, L.k, L.soccer);
      modelMargin = L.sigma * normInv(log5(wh, wa)) + (game.neutral ? 0 : L.hfa);
    }
    out.modelMargin = modelMargin;
    out.modelTotal = modelTotal;
    out.pHomeModel = normCdf(modelMargin / L.sigma);

    // 2. market: consensus across books (no-vig), else the single ESPN line
    const o = game.odds || {};
    const books = ext.books && ext.books.length ? ext.books : [];
    out.books = books;
    const nvs = books.filter((b) => b.ml).map((b) => noVig(b.ml[1], b.ml[0]));
    if (nvs.length) { out.pHomeMarket = mean(nvs.map((x) => x.a)); out.hold = mean(nvs.map((x) => x.hold)); }
    else if (o.homeML != null && o.awayML != null) { const nv = noVig(o.homeML, o.awayML); out.pHomeMarket = nv.a; out.hold = nv.hold; }
    const sps = books.filter((b) => b.sp).map((b) => b.sp[2]);
    const tots = books.filter((b) => b.tot).map((b) => b.tot[0]);
    out.mktSpread = sps.length ? median(sps) : o.spread ?? null;
    out.mktTotal = tots.length ? median(tots) : o.total ?? null;
    if (out.pHomeMarket == null && out.mktSpread != null) out.pHomeMarket = normCdf(-out.mktSpread / L.sigma);

    // 3. blend model with market
    const w = out.source === 'ratings' ? (MM.weight != null && MM.lines >= 40 ? MM.weight : 0.4) : 0.35;
    out.modelWeight = w;
    out.pHome = out.pHomeMarket != null ? (1 - w) * out.pHomeMarket + w * out.pHomeModel : out.pHomeModel;
    // Spreads are blended in points (market spread vs. model margin) so lopsided games
    // aren't distorted by converting extreme moneylines back into margins.
    const mktMargin = out.mktSpread != null ? -out.mktSpread : out.pHomeMarket != null ? L.sigma * normInv(out.pHomeMarket) : null;
    out.projMargin = mktMargin != null ? (1 - w) * mktMargin + w * modelMargin : modelMargin;
    const wT = MM.weightT != null && MM.n >= 60 ? MM.weightT : w;
    out.weightT = wT;
    out.projTotal = modelTotal != null ? (out.mktTotal != null ? (1 - wT) * out.mktTotal + wT * modelTotal : modelTotal) : out.mktTotal;

    // tags
    if (out.pHomeMarket != null) {
      const diff = out.pHomeModel - out.pHomeMarket;
      if (Math.abs(diff) > 0.12) out.tags.push({ cls: 'hot', t: `Model disagrees: ${diff > 0 ? game.home.abbr : game.away.abbr} +${pct(Math.abs(diff))}` });
    }

    if (game.state === 'in') { out.live = livePace(game, L, out); return out; }
    if (game.state === 'post') return out;

    // 4. price every offer at every book, keep the best per bet
    const lowScoring = L.sigma < 5;
    const offers = books.length ? books : [{
      title: o.provider || 'Consensus',
      ml: o.homeML != null && o.awayML != null ? [o.awayML, o.homeML] : null,
      sp: o.spread != null && o.spread !== 0 && !lowScoring
        ? [-o.spread, (o.spreadPrice || {}).away ?? SPREAD_PRICE, o.spread, (o.spreadPrice || {}).home ?? SPREAD_PRICE] : null,
      tot: o.total != null && modelTotal != null ? [o.total, SPREAD_PRICE, o.total, SPREAD_PRICE] : null,
    }];
    const best = {};
    const consider = (p) => { const k = p.type + p.side; if (!best[k] || p.ev > best[k].ev) best[k] = p; };
    const sdT = L.sigmaT;
    for (const b of offers) {
      if (b.ml && !L.soccer) {
        consider(mkPick('ML', 'home', game, out.pHome, b.ml[1], null, b.title));
        consider(mkPick('ML', 'away', game, 1 - out.pHome, b.ml[0], null, b.title));
      }
      if (b.sp && !lowScoring) { // puck/run lines aren't normally distributed enough for this math
        consider(mkPick('SPREAD', 'home', game, normCdf((out.projMargin + b.sp[2]) / L.sigma), b.sp[3], b.sp[2], b.title));
        consider(mkPick('SPREAD', 'away', game, normCdf((-out.projMargin + b.sp[0]) / L.sigma), b.sp[1], b.sp[0], b.title));
      }
      if (b.tot && modelTotal != null && sdT) {
        consider(mkPick('TOTAL', 'over', game, 1 - normCdf((b.tot[0] - out.projTotal) / sdT), b.tot[1], b.tot[0], b.title));
        consider(mkPick('TOTAL', 'under', game, normCdf((b.tot[2] - out.projTotal) / sdT), b.tot[3], b.tot[2], b.title));
      }
    }
    out.picks = Object.values(best).filter((c) => c.ev >= MIN_EV && c.prob < 0.9).sort((a, b) => b.ev - a.ev);
    // Sanity guard: a huge model/market gap or an absurd EV almost always means bad data
    // (mismatched teams, a stale line, a typo at one book), not a real edge.
    const gap = out.pHomeMarket != null ? Math.abs(out.pHomeModel - out.pHomeMarket) : 0;
    if (gap > 0.35 || (out.picks[0] && out.picks[0].ev > 0.25)) {
      out.picks = [];
      out.suspect = true;
      out.tags.push({ cls: 'hot', t: 'Data check: model and market far apart, no pick' });
    }
    out.best = out.picks[0] || null;

    if (out.best && out.best.prob < 0.45 && out.best.type === 'ML') out.tags.push({ cls: 'good', t: 'Value dog' });
    if (out.hold != null && out.hold > 0.06) out.tags.push({ cls: '', t: `High vig ${pct(out.hold, 1)}` });
    if (books.length > 1 && out.best) {
      // what line shopping is worth on the top pick
      const worst = Math.min(...offers.map((b) => {
        const v = out.best.type === 'ML' ? b.ml && b.ml[out.best.side === 'home' ? 1 : 0]
          : out.best.type === 'SPREAD' ? b.sp && (b.sp[out.best.side === 'home' ? 2 : 0] === out.best.line ? b.sp[out.best.side === 'home' ? 3 : 1] : null)
          : b.tot && (b.tot[out.best.side === 'over' ? 0 : 2] === out.best.line ? b.tot[out.best.side === 'over' ? 1 : 3] : null);
        return v == null ? Infinity : amToDec(v);
      }));
      if (isFinite(worst) && amToDec(out.best.am) - worst >= 0.04) out.tags.push({ cls: 'good', t: `Best price beats worst by ${Math.round((amToDec(out.best.am) - worst) * 100)}¢` });
    }
    return out;
  }

  function mkPick(type, side, game, prob, am, line, book) {
    const team = type === 'TOTAL' ? null : game[side];
    const dec = amToDec(am);
    const ev = prob * dec - 1;
    const b = dec - 1;
    const kelly = Math.max(0, (b * prob - (1 - prob)) / b);
    const units = Math.min(3, Math.round(kelly * 0.25 * 100 * 2) / 2); // quarter Kelly, 1u = 1% bankroll
    const stars = ev >= 0.10 ? 5 : ev >= 0.07 ? 4 : ev >= 0.05 ? 3 : ev >= 0.035 ? 2 : 1;
    const label = type === 'ML' ? `${team.abbr} ML ${fmtAm(am)}`
      : type === 'SPREAD' ? `${team.abbr} ${fmtLine(line)} (${fmtAm(am)})`
      : `${side === 'over' ? 'Over' : 'Under'} ${line} (${fmtAm(am)})`;
    return { type, side, team, prob, am, line, ev, units: Math.max(units, 0.5), stars, label, book, breakeven: amToProb(am) };
  }

  function livePace(game, L, a) {
    const p = game.period || 0;
    const total = (game.home.score || 0) + (game.away.score || 0);
    let frac = null;
    if (L.periodMin) {
      const regMin = L.periods * L.periodMin;
      if (L.soccer) {
        const min = parseInt(String(game.displayClock || '').replace(/\D.*/, ''), 10);
        if (!isNaN(min)) frac = Math.min(min, 90) / 90;
      } else if (p >= 1 && p <= L.periods) {
        const remain = (game.clock || 0) / 60;
        frac = ((p - 1) * L.periodMin + (L.periodMin - remain)) / regMin;
      }
    } else if (p >= 1 && p <= 9) {
      frac = (p - 0.5) / 9;
    }
    const out = { total, frac };
    // live win probability: current lead + the pregame projection over the time left
    if (frac != null && frac > 0 && frac < 1 && a) {
      const lead = (game.home.score || 0) - (game.away.score || 0), rem = 1 - frac;
      out.projFinal = lead + a.projMargin * rem;
      out.winProb = normCdf(out.projFinal / (L.sigma * Math.sqrt(rem)));
    }
    if (frac && frac >= 0.12 && frac < 1) {
      // regress pace toward the pregame total early in the game
      const raw = total / frac;
      const pre = game.odds && game.odds.total;
      out.pace = pre ? frac * raw + (1 - frac) * pre : raw;
      if (pre) {
        out.diff = out.pace - pre;
        const rel = Math.abs(out.diff) / pre;
        out.lean = rel > 0.04 ? (out.diff > 0 ? 'Over' : 'Under') : null;
      }
    }
    // favorite in trouble?
    if (game.odds && game.odds.homeML != null && game.odds.homeML !== game.odds.awayML && frac) {
      const homeFav = game.odds.homeML < game.odds.awayML;
      const favDiff = homeFav ? game.home.score - game.away.score : game.away.score - game.home.score;
      if (favDiff < 0 && frac > 0.3) out.favTrailing = { team: homeFav ? game.home : game.away, by: -favDiff };
    }
    return out;
  }

  function gradePick(pick, game) {
    if (game.state !== 'post') return null;
    const my = pick.side === 'home' ? game.home.score : game.away.score;
    const opp = pick.side === 'home' ? game.away.score : game.home.score;
    const tot = game.home.score + game.away.score;
    const m = pick.type === 'TOTAL' ? (pick.side === 'over' ? tot - pick.line : pick.line - tot)
      : my - opp + (pick.type === 'SPREAD' ? pick.line : 0);
    return m > 0 ? 'W' : m < 0 ? 'L' : 'P';
  }

  global.EdgeModel = { LEAGUES, analyze, gradePick, amToProb, amToDec, decToAm, probToAm, noVig, fmtAm, fmtLine, pct, normCdf, parseRecord, MIN_EV, etYmd, median };
})(window);
