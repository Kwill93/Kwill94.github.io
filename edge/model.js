/* EdgeBoard prediction model: pure functions, no DOM. */
(function (global) {
  'use strict';

  // Per-league settings.
  //   sigma: std-dev of final margin (points/goals/runs)
  //   hfa:   home-field advantage in the same units
  //   k:     pseudo-games of .500 added to records (shrinkage)
  //   periods/periodMin: regulation length for live pace projection
  const LEAGUES = {
    nfl:   { name: 'NFL',   path: 'football/nfl',                       sigma: 13.5, hfa: 1.5,  k: 4,  periods: 4, periodMin: 15 },
    nba:   { name: 'NBA',   path: 'basketball/nba',                     sigma: 12.0, hfa: 2.5,  k: 10, periods: 4, periodMin: 12 },
    nhl:   { name: 'NHL',   path: 'hockey/nhl',                         sigma: 2.3,  hfa: 0.15, k: 10, periods: 3, periodMin: 20 },
    ncaaf: { name: 'NCAAF', path: 'football/college-football',          sigma: 16.0, hfa: 3.0,  k: 3,  periods: 4, periodMin: 15 },
    ncaab: { name: 'NCAAB', path: 'basketball/mens-college-basketball', sigma: 11.0, hfa: 3.5,  k: 6,  periods: 2, periodMin: 20 },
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
  function analyze(game) {
    const L = LEAGUES[game.league];
    const out = { league: L, picks: [], best: null, tags: [] };

    // 1. team-strength model (home perspective)
    const wh = shrunkWinPct(game.home.record, L.k, L.soccer);
    const wa = shrunkWinPct(game.away.record, L.k, L.soccer);
    const neutralP = log5(wh, wa);
    let neutralMargin = L.sigma * normInv(neutralP);
    const modelMargin = neutralMargin + (game.neutral ? 0 : L.hfa);
    out.pHomeModel = normCdf(modelMargin / L.sigma);

    // 2. market (no-vig)
    const o = game.odds || {};
    if (o.homeML != null && o.awayML != null) {
      const nv = noVig(o.homeML, o.awayML);
      out.pHomeMarket = nv.a;
      out.hold = nv.hold;
    } else if (o.spread != null) {
      out.pHomeMarket = normCdf(-o.spread / L.sigma); // spread is home line: -3 = home favored by 3
    }

    // 3. blend
    out.pHome = out.pHomeMarket != null
      ? (1 - MODEL_WEIGHT) * out.pHomeMarket + MODEL_WEIGHT * out.pHomeModel
      : out.pHomeModel;
    out.projMargin = L.sigma * normInv(out.pHome); // home margin
    out.projMarginModelOnly = modelMargin;

    if (game.state !== 'pre') { out.live = livePace(game, L); return out; }

    // 4. price check — moneyline
    const cands = [];
    if (o.homeML != null && o.awayML != null && !L.soccer) {
      [['home', out.pHome, o.homeML], ['away', 1 - out.pHome, o.awayML]].forEach(([side, p, am]) => {
        cands.push(mkPick('ML', side, game, p, am, null));
      });
    }
    // spread (each side priced at -110 unless given). In low-scoring sports a
    // puck/run line is not priced near -110, so skip it unless real prices exist.
    const lowScoring = L.sigma < 5;
    if (o.spread != null && o.spread !== 0 && (!lowScoring || o.spreadPrice)) {
      const sp = o.spreadPrice || {};
      const homeLine = o.spread;
      const pHomeCover = normCdf((out.projMargin + homeLine) / L.sigma);
      const pAwayCover = 1 - pHomeCover;
      cands.push(mkPick('SPREAD', 'home', game, pHomeCover, sp.home ?? SPREAD_PRICE, homeLine));
      cands.push(mkPick('SPREAD', 'away', game, pAwayCover, sp.away ?? SPREAD_PRICE, -homeLine));
    }

    out.picks = cands.filter((c) => c.ev >= MIN_EV && c.prob < 0.9).sort((a, b) => b.ev - a.ev);
    out.best = out.picks[0] || null;

    // 5. tags
    if (out.pHomeMarket != null) {
      const diff = out.pHomeModel - out.pHomeMarket;
      if (Math.abs(diff) > 0.12) out.tags.push({ cls: 'hot', t: `Model disagrees ${diff > 0 ? game.home.abbr : game.away.abbr} +${pct(Math.abs(diff))}` });
    }
    if (out.best && out.best.prob < 0.45 && out.best.type === 'ML') out.tags.push({ cls: 'good', t: 'Value dog' });
    if (out.hold != null && out.hold > 0.06) out.tags.push({ cls: '', t: `High vig ${pct(out.hold, 1)}` });
    return out;
  }

  function mkPick(type, side, game, prob, am, line) {
    const team = game[side];
    const dec = amToDec(am);
    const ev = prob * dec - 1;
    const b = dec - 1;
    const kelly = Math.max(0, (b * prob - (1 - prob)) / b);
    const units = Math.min(3, Math.round(kelly * 0.25 * 100 * 2) / 2); // quarter Kelly, 1u = 1% bankroll
    const stars = ev >= 0.10 ? 5 : ev >= 0.07 ? 4 : ev >= 0.05 ? 3 : ev >= 0.035 ? 2 : 1;
    const label = type === 'ML' ? `${team.abbr} ML ${fmtAm(am)}` : `${team.abbr} ${fmtLine(line)} (${fmtAm(am)})`;
    return { type, side, team, prob, am, line, ev, units: Math.max(units, 0.5), stars, label, breakeven: amToProb(am) };
  }

  function livePace(game, L) {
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
    const m = my - opp + (pick.type === 'SPREAD' ? pick.line : 0);
    return m > 0 ? 'W' : m < 0 ? 'L' : 'P';
  }

  global.EdgeModel = { LEAGUES, analyze, gradePick, amToProb, amToDec, decToAm, probToAm, noVig, fmtAm, fmtLine, pct, normCdf, parseRecord, MIN_EV };
})(window);
