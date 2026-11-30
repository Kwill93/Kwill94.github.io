/**
 * EdgeBoard predictive model: power ratings, efficiency ratings, pace, player
 * absences, walk-forward backtest, tuning and per-team insight stats. Pure functions.
 *
 * Margin model:   home_margin = (r_home - r_away + hfa) * pace_factor + absences + bias
 *   r is fit (ridge, time-decayed) to a per-game TARGET margin, which is one of:
 *     scores  - the actual final margin
 *     eff50   - 50/50 blend of actual and "deserved" margin
 *     eff100  - deserved margin only
 *   deserved margin = what the efficiency stats say the margin should have been:
 *     football:   learned  b0 + b1·(yards/play diff) + ½·b2·(turnover diff)   (turnovers are half luck)
 *     basketball: actual margin minus half of each side's 3-point shooting luck, per average-pace game
 * Points model:   team_pts = mu + off_team - def_opp ± hfa/2   (basketball optionally per possession × pace)
 * Absences:       regulars missing from the box score; impact per unit learned from the backtest.
 * Whichever variant predicts best in the walk-forward backtest is used.
 */

export const etYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)).replace(/-/g, '');
const DAY = 864e5;
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

function solve(A, b, n) {
  for (let i = 0; i < n; i++) {
    const pi = A[i * n + i];
    for (let r = i + 1; r < n; r++) {
      const f = A[r * n + i] / pi;
      if (!f) continue;
      const ro = r * n, io = i * n;
      for (let c = i; c < n; c++) A[ro + c] -= f * A[io + c];
      b[r] -= f * b[i];
    }
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i * n + c] * x[c]; x[i] = s / A[i * n + i]; }
  return x;
}

export function index(games) {
  const ids = [], idx = new Map();
  for (const g of games) for (const t of [g.home, g.away]) if (!idx.has(t.id)) { idx.set(t.id, ids.length); ids.push(t.id); }
  return { ids, idx };
}

function priors(games, ids, idx, P) {
  const gp = new Array(ids.length).fill(0);
  for (const g of games) { gp[idx.get(g.home.id)]++; gp[idx.get(g.away.id)]++; }
  const max = Math.max(0, ...gp);
  return gp.map((n) => (P.lowTierPrior && max >= 5 && n <= 2 ? P.lowTierPrior : 0));
}

const weightFn = (P, now) => (g) => (P.halfLife === Infinity ? 1 : Math.pow(0.5, (now - new Date(g.date)) / DAY / P.halfLife));
const capM = (m, cap) => Math.sign(m) * Math.min(Math.abs(m), cap);
const actualMargin = (g) => g.home.score - g.away.score;

// ---------- efficiency features ----------
// basketball box: [fgm, fga, tpm, tpa, ftm, fta, orb, tov]; football box: [plays, yards, to, 3rdM, 3rdA]
const possOf = (b) => b[1] - b[6] + b[7] + 0.44 * b[5];
export const gamePoss = (g) => (possOf(g.box.h) + possOf(g.box.a)) / 2;
const ypp = (b) => b[1] / Math.max(1, b[0]);
const epaPP = (a) => a[1] / Math.max(1, a[0]);
const srt = (a) => a[2] / Math.max(1, a[0]);

/** League context from training games only: average pace, 3-point %, and football's yards/turnover → points coefficients. */
function effContext(train, P, mode = 'box') {
  if (mode === 'adv') {
    // football EPA (nflverse / CFBD): margin = b0 + b1·ΔEPA/play + b2·Δsuccess rate
    const wa = train.filter((g) => g.adv);
    if (P.box !== 'football' || wa.length < 30) return null;
    const X = new Float64Array(9), y = new Float64Array(3);
    for (const g of wa) {
      const r = [1, epaPP(g.adv.h) - epaPP(g.adv.a), srt(g.adv.h) - srt(g.adv.a)], m = actualMargin(g);
      for (let i = 0; i < 3; i++) { y[i] += r[i] * m; for (let j = 0; j < 3; j++) X[i * 3 + j] += r[i] * r[j]; }
    }
    for (let i = 0; i < 3; i++) X[i * 3 + i] += 1e-6;
    return { kind: 'fa', coef: Array.from(solve(X, y, 3)), n: wa.length };
  }
  const wb = train.filter((g) => g.box);
  if (P.box === 'basketball') {
    if (wb.length < 20) return null;
    let tpm = 0, tpa = 0, poss = 0;
    for (const g of wb) { tpm += g.box.h[2] + g.box.a[2]; tpa += g.box.h[3] + g.box.a[3]; poss += gamePoss(g); }
    return { kind: 'b', l3: tpa ? tpm / tpa : 0.35, avgPoss: poss / wb.length, n: wb.length };
  }
  if (P.box === 'football') {
    if (wb.length < 30) return null;
    // OLS: margin = b0 + b1·ΔYPP + b2·ΔTO   (ΔTO = away turnovers − home turnovers)
    const X = new Float64Array(9), y = new Float64Array(3);
    for (const g of wb) {
      const r = [1, ypp(g.box.h) - ypp(g.box.a), g.box.a[2] - g.box.h[2]], m = actualMargin(g);
      for (let i = 0; i < 3; i++) { y[i] += r[i] * m; for (let j = 0; j < 3; j++) X[i * 3 + j] += r[i] * r[j]; }
    }
    for (let i = 0; i < 3; i++) X[i * 3 + i] += 1e-6;
    return { kind: 'f', coef: Array.from(solve(X, y, 3)), n: wb.length };
  }
  return null;
}

/** Margin the efficiency stats say the game "should" have had (basketball: per average-pace game). */
function deserved(g, ctx) {
  if (ctx && ctx.kind === 'fa') {
    if (!g.adv) return null;
    const [b0, b1, b2] = ctx.coef;
    return b0 + b1 * (epaPP(g.adv.h) - epaPP(g.adv.a)) + b2 * (srt(g.adv.h) - srt(g.adv.a));
  }
  if (!ctx || !g.box) return null;
  if (ctx.kind === 'b') {
    const luck = (b) => b[2] - b[3] * ctx.l3;   // threes made above expectation
    return (actualMargin(g) - 1.5 * (luck(g.box.h) - luck(g.box.a))) * ctx.avgPoss / gamePoss(g);
  }
  const [b0, b1, b2] = ctx.coef;
  return b0 + b1 * (ypp(g.box.h) - ypp(g.box.a)) + 0.5 * b2 * (g.box.a[2] - g.box.h[2]);
}
const paceNorm = (g, ctx) => (ctx && ctx.kind === 'b' && g.box ? ctx.avgPoss / gamePoss(g) : 1);

// ---------- fits ----------
export function fitMargin(games, ids, idx, P, now, prior, target = actualMargin) {
  const n = ids.length, A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) { A[i * n + i] = P.lambda; b[i] = P.lambda * prior[i]; }
  const w = weightFn(P, now);
  for (const g of games) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id), wt = w(g);
    const m = capM(target(g), P.cap) - (g.neutral ? 0 : P.hfa);
    A[h * n + h] += wt; A[a * n + a] += wt; A[h * n + a] -= wt; A[a * n + h] -= wt;
    b[h] += wt * m; b[a] -= wt * m;
  }
  return solve(A, b, n);
}

export function fitPoints(games, ids, idx, P, now, prior, scale = () => 1) {
  const n = ids.length, N = 2 * n, A = new Float64Array(N * N), b = new Float64Array(N);
  for (let i = 0; i < N; i++) { A[i * N + i] = P.lambda; b[i] = P.lambda * prior[i % n] / 2; }
  const w = weightFn(P, now);
  let ws = 0, ps = 0;
  for (const g of games) { const wt = w(g), s = scale(g); ws += 2 * wt; ps += wt * s * (g.home.score + g.away.score); }
  const mu = ps / ws;
  for (const g of games) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id), wt = w(g), hfa = g.neutral ? 0 : P.hfa, s = scale(g);
    for (const [o, d, pts, adj] of [[h, a, g.home.score, hfa / 2], [a, h, g.away.score, -hfa / 2]]) {
      const y = pts * s - mu - adj, oi = o, di = n + d;
      A[oi * N + oi] += wt; A[di * N + di] += wt; A[oi * N + di] -= wt; A[di * N + oi] -= wt;
      b[oi] += wt * y; b[di] -= wt * y;
    }
  }
  const x = solve(A, b, N);
  return { mu, off: x.subarray(0, n), def: x.subarray(n) };
}

/** Pace: possessions = mu + p_home + p_away. */
function fitPace(games, ids, idx, P, now) {
  const n = ids.length, A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) A[i * n + i] = P.lambda;
  const w = weightFn(P, now), wb = games.filter((g) => g.box);
  const mu = avg(wb.map(gamePoss));
  for (const g of wb) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id), wt = w(g), y = gamePoss(g) - mu;
    A[h * n + h] += wt; A[a * n + a] += wt; A[h * n + a] += wt; A[a * n + h] += wt;
    b[h] += wt * y; b[a] += wt * y;
  }
  return { mu, p: solve(A, b, n) };
}

// ---------- rosters & absences ----------
/** From earlier games: each team's regulars and their value (basketball) or starting QB (football). */
function buildRosters(train, P) {
  const byTeam = new Map();
  for (const g of train) {
    if (!g.players && !g.qbStart) continue;
    for (const [s, t] of [['h', g.home], ['a', g.away]]) {
      if (!(g.players && g.players[s]) && !(g.qbStart && g.qbStart[s])) continue;
      if (!byTeam.has(t.id)) byTeam.set(t.id, []);
      byTeam.get(t.id).push({ date: g.date, pl: (g.players && g.players[s]) || [], qbStart: g.qbStart && g.qbStart[s], qbStats: g.qbStats && g.qbStats[s] });
    }
  }
  const out = new Map();
  for (const [tid, list] of byTeam) {
    list.sort((x, y) => new Date(x.date) - new Date(y.date));
    const recent = list.slice(-10), last3 = list.slice(-3);
    if (P.box === 'basketball') {
      const agg = new Map();
      for (const gm of recent) for (const [id, name, pos, min, gs] of gm.pl) {
        const a = agg.get(id) || { id, name, pos, n: 0, min: 0, gs: 0 };
        a.n++; a.min += min; a.gs += gs; agg.set(id, a);
      }
      const seen3 = new Set(last3.flatMap((gm) => gm.pl.map((p) => p[0])));
      const regs = [...agg.values()].map((a) => ({ id: a.id, name: a.name, pos: a.pos, min: a.min / a.n, gs: a.gs / a.n, apps: a.n / recent.length, recent: seen3.has(a.id) }))
        .filter((a) => a.apps >= 0.5 && a.min >= 15)
        .map((a) => ({ ...a, value: Math.max(0, a.gs - 0.25 * a.min) }));   // game score above a replacement-level player
      out.set(tid, { regs });
    } else if (list.some((gm) => gm.qbStart)) {
      // nflverse: official starters + EPA per dropback (value = EPA above a replacement QB per game)
      const starts = new Map();
      for (const gm of last3) if (gm.qbStart) starts.set(gm.qbStart.id, (starts.get(gm.qbStart.id) || 0) + 1);
      const sid = [...starts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
      let db = 0, epa = 0, gms = 0, name = null;
      for (const gm of list) {
        if (gm.qbStart?.id === sid) name = gm.qbStart.n;
        const q = gm.qbStats && gm.qbStats[sid];
        if (q) { db += q[0]; epa += q[1]; gms++; }
      }
      const perGame = gms ? db / gms : 35;
      // shrink small samples hard (a hot half-season is not a true talent level)
      const value = sid && db ? Math.max(0, (epa / db + 0.10) * perGame * (db / (db + 300))) : 0;
      const skill = new Map();
      for (const gm of recent) for (const [id, nm, role, v] of gm.pl || []) if (role !== 'QB') {
        const a = skill.get(id) || { id, name: nm, role, v: 0 }; a.v += v; skill.set(id, a);
      }
      out.set(tid, { qb: sid ? { id: sid, name, value, epa: db ? epa / db : null, db } : null, epaMode: true,
        skill: [...skill.values()].sort((x, y) => y.v - x.v).slice(0, 4) });
    } else {
      const att = new Map();
      for (const gm of last3) for (const [id, name, role, v] of gm.pl) if (role === 'QB') {
        const a = att.get(id) || { id, name, att: 0 }; a.att += v; att.set(id, a);
      }
      const qb = [...att.values()].sort((x, y) => y.att - x.att)[0];
      const skill = new Map();
      for (const gm of recent) for (const [id, name, role, v] of gm.pl) if (role !== 'QB') {
        const a = skill.get(id) || { id, name, role, v: 0 }; a.v += v; skill.set(id, a);
      }
      out.set(tid, { qb: qb && qb.att / Math.max(1, last3.length) >= 15 ? { id: qb.id, name: qb.name } : null,
        skill: [...skill.values()].sort((x, y) => y.v - x.v).slice(0, 4) });
    }
  }
  return out;
}

/** Value missing from this game: basketball = sum of absent recent regulars' value; football = 1 if the usual QB didn't start. */
function lostValue(g, side, rosters, P) {
  const t = side === 'h' ? g.home : g.away, R = rosters.get(t.id), pl = g.players && g.players[side];
  if (R && R.epaMode) {
    const st = g.qbStart && g.qbStart[side];
    return R.qb && st && st.id && st.id !== R.qb.id ? Math.min(R.qb.value, 10) : 0;
  }
  if (!R || !pl) return 0;
  if (P.box === 'basketball') {
    const played = new Set(pl.map((p) => p[0]));
    return R.regs.filter((r) => r.recent && !played.has(r.id)).reduce((s, r) => s + r.value, 0);
  }
  if (!R.qb) return 0;
  const top = pl.filter((p) => p[2] === 'QB').sort((x, y) => y[3] - x[3])[0];
  return top && top[0] !== R.qb.id ? 1 : 0;
}

// ---------- walk-forward backtest ----------
/**
 * Train on games before each weekly checkpoint, predict the following week.
 * opts.alpha: null = scores-only (legacy); 0..1 = weight on deserved margin (efficiency variants, with pace).
 */
export function walkForward(games, P, { totals = false, alpha = null, mode = 'box' } = {}) {
  const sorted = games.slice().sort((x, y) => new Date(x.date) - new Date(y.date));
  if (sorted.length < 30) return [];
  const first = new Date(sorted[0].date).getTime(), last = new Date(sorted.at(-1).date).getTime();
  const preds = [];
  let bm = 0, bmn = 0, bt = 0, btp = 0, btn = 0;
  for (let t = first + (P.warmupDays || 21) * DAY; t <= last; t += 7 * DAY) {
    const train = sorted.filter((g) => new Date(g.date) < t);
    const test = sorted.filter((g) => { const d = new Date(g.date).getTime(); return d >= t && d < t + 7 * DAY; });
    if (train.length < 20 || !test.length) continue;
    const { ids, idx } = index(train);
    const pr = priors(train, ids, idx, P);
    const ctx = P.box ? effContext(train, P, alpha != null ? mode : 'box') : null;
    const bctx = mode === 'adv' && P.box === 'basketball' ? null : ctx;
    const eff = alpha != null && ctx;
    const target = eff ? (g) => { const d = deserved(g, ctx), act = actualMargin(g) * paceNorm(g, ctx); return d == null ? act : alpha * d + (1 - alpha) * act; } : actualMargin;
    const r = fitMargin(train, ids, idx, P, t, pr, target);
    const pace = eff && ctx.kind === 'b' ? fitPace(train, ids, idx, P, t) : null;
    const pts = totals ? fitPoints(train, ids, idx, P, t, pr) : null;
    const ptsP = totals && ctx && ctx.kind === 'b' ? fitPoints(train, ids, idx, P, t, pr, (g) => paceNorm(g, ctx)) : null;
    const rosters = P.box ? buildRosters(train, P) : null;
    const lowTier = P.lowTierPrior || 0;
    const biasM = bmn >= 30 ? bm / bmn : 0, biasT = btn >= 30 ? bt / btn : 0, biasTP = btn >= 30 ? btp / btn : 0;
    const week = [];
    for (const g of test) {
      const h = idx.get(g.home.id), a = idx.get(g.away.id);
      const rh = h == null ? lowTier : r[h], ra = a == null ? lowTier : r[a];
      const pf = pace && h != null && a != null ? (pace.mu + pace.p[h] + pace.p[a]) / ctx.avgPoss : 1;
      const raw = (rh - ra + (g.neutral ? 0 : P.hfa)) * pf;
      const p = { id: g.id, date: g.date, raw, pred: raw + biasM, actual: actualMargin(g), actualTotal: g.home.score + g.away.score,
        spread: g.line?.spread ?? null, total: g.line?.total ?? null };
      if (pts && h != null && a != null) { p.rawTotal = 2 * pts.mu + pts.off[h] - pts.def[a] + pts.off[a] - pts.def[h]; p.predTotal = p.rawTotal + biasT; }
      if (ptsP && h != null && a != null && pace) {
        const pp = (pace.mu + pace.p[h] + pace.p[a]) / ctx.avgPoss;
        p.rawTotalPace = (2 * ptsP.mu + ptsP.off[h] - ptsP.def[a] + ptsP.off[a] - ptsP.def[h]) * pp;
        p.predTotalPace = p.rawTotalPace + biasTP;
      }
      if (rosters && (g.players || g.qbStart)) { p.lostH = lostValue(g, 'h', rosters, P); p.lostA = lostValue(g, 'a', rosters, P); }
      if (g.wx && g.wx.wind != null && !g.wx.indoor) p.wind = g.wx.wind;
      week.push(p);
    }
    for (const p of week) {
      preds.push(p);
      bm += p.actual - p.raw; bmn++;
      if (p.rawTotal != null) { bt += p.actualTotal - p.rawTotal; btp += p.actualTotal - (p.rawTotalPace ?? p.rawTotal); btn++; }
    }
  }
  preds.qbEpa = sorted.some((g) => g.qbStart);
  preds.bias = bmn ? bm / bmn : 0;
  preds.totalBias = btn ? bt / btn : 0;
  preds.totalBiasPace = btn ? btp / btn : 0;
  return preds;
}

const mse = (preds, f = (p) => p.pred) => avg(preds.map((p) => (p.actual - f(p)) ** 2));

export function tune(games, P) {
  let best = { halfLife: P.halfLife, lambda: P.lambda, mse: Infinity, tuned: false };
  const base = walkForward(games, P);
  if (base.length < 60) return { ...best, mse: base.length ? mse(base) : null };
  for (const hm of [0.5, 1, 2]) for (const lm of [0.5, 1, 2]) {
    const Q = { ...P, halfLife: P.halfLife * hm, lambda: P.lambda * lm };
    const e = mse(walkForward(games, Q));
    if (e < best.mse) best = { halfLife: Q.halfLife, lambda: Q.lambda, mse: e, tuned: true };
  }
  return best;
}

/** Impact of a missing unit of value, shrunk toward a prior: least squares on backtest residuals. */
function learnAbsence(preds, P) {
  const rows = preds.filter((p) => p.lostH != null && (p.lostH || p.lostA));
  const epaMode = P.box === 'football' && preds.qbEpa;
  const prior = epaMode ? 0.7 : P.box === 'football' ? 3.0 : 0.35, max = epaMode ? 1.5 : P.box === 'football' ? 7 : 0.8;
  if (!rows.length) return { beta: prior, events: 0, gain: 0, prior: true };
  const x2 = avg(rows.map((p) => (p.lostA - p.lostH) ** 2));
  let num = 0, den = 0;
  for (const p of rows) { const x = p.lostA - p.lostH; num += (p.actual - p.pred) * x; den += x * x; }
  const k = 15 * x2;   // prior worth ~15 typical absence games
  const beta = Math.min(max, Math.max(0, (num + k * prior) / (den + k)));
  const before = mse(rows), after = mse(rows, (p) => p.pred + beta * (p.lostA - p.lostH));
  return { beta: +beta.toFixed(3), events: rows.length, gain: +(Math.sqrt(before) - Math.sqrt(after)).toFixed(3) };
}

export function evaluate(preds, P) {
  const out = { n: preds.length };
  if (!preds.length) return out;
  const decided = preds.filter((p) => p.actual !== 0 && p.pred !== 0);
  out.su = { w: decided.filter((p) => Math.sign(p.pred) === Math.sign(p.actual)).length, n: decided.length };
  out.mae = avg(preds.map((p) => Math.abs(p.actual - p.pred)));
  out.sigma = Math.sqrt(mse(preds));
  const L = preds.filter((p) => p.spread != null);
  out.lines = L.length;
  if (L.length) {
    out.marketMae = avg(L.map((p) => Math.abs(p.actual + p.spread)));
    out.ats = record(L, (p) => p.pred + p.spread, (p) => p.actual + p.spread);
    out.atsStrong = record(L.filter((p) => Math.abs(p.pred + p.spread) >= P.strongEdge), (p) => p.pred + p.spread, (p) => p.actual + p.spread);
    if (L.length >= 40) {
      let num = 0, den = 0;
      for (const p of L) { const m = -p.spread; num += (p.actual - m) * (p.pred - m); den += (p.pred - m) ** 2; }
      out.weight = den ? Math.min(0.6, Math.max(0.1, num / den)) : null;
    }
  }
  const T = preds.filter((p) => p.predTotal != null);
  if (T.length) {
    out.totalMae = avg(T.map((p) => Math.abs(p.actualTotal - p.predTotal)));
    out.sigmaT = Math.sqrt(avg(T.map((p) => (p.actualTotal - p.predTotal) ** 2)));
    const TL = T.filter((p) => p.total != null);
    if (TL.length) {
      out.ou = record(TL, (p) => p.predTotal - p.total, (p) => p.actualTotal - p.total);
      out.marketTotalMae = avg(TL.map((p) => Math.abs(p.actualTotal - p.total)));
      if (TL.length >= 40) {
        // how much the model total deserves vs. the market total (0 = ignore the model)
        let num = 0, den = 0;
        for (const p of TL) { num += (p.actualTotal - p.total) * (p.predTotal - p.total); den += (p.predTotal - p.total) ** 2; }
        out.weightT = den ? +Math.min(0.6, Math.max(0, num / den)).toFixed(3) : null;
      }
    }
  }
  const buckets = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]].map(([lo, hi]) => ({ lo, hi, n: 0, w: 0, p: 0 }));
  for (const p of decided) {
    const fp = normCdf(Math.abs(p.pred) / out.sigma);
    const b = buckets.find((x) => fp >= x.lo && fp < x.hi);
    if (!b) continue;
    b.n++; b.p += fp; if (Math.sign(p.actual) === Math.sign(p.pred)) b.w++;
  }
  out.calibration = buckets.filter((b) => b.n).map((b) => ({ range: `${Math.round(b.lo * 100)}–${Math.min(100, Math.round(b.hi * 100))}%`, n: b.n, predicted: +(b.p / b.n).toFixed(3), actual: +(b.w / b.n).toFixed(3) }));
  for (const k of ['mae', 'sigma', 'marketMae', 'totalMae', 'sigmaT', 'weight', 'marketTotalMae']) if (out[k] != null) out[k] = +out[k].toFixed(3);
  return out;
}
function record(list, lean, result) {
  const r = { w: 0, l: 0, p: 0 };
  for (const x of list) {
    const ln = lean(x), rs = result(x);
    if (!ln) continue;
    if (!rs) r.p++; else if (Math.sign(ln) === Math.sign(rs)) r.w++; else r.l++;
  }
  return r;
}

const VARIANTS = { scores: [null], eff50: [0.5, 'box'], eff100: [1, 'box'], adv50: [0.5, 'adv'], adv100: [1, 'adv'] };

/** Wind effect on totals (pts per mph above 10), least squares on backtest residuals, shrunk toward a prior. */
function learnWind(preds) {
  const rows = preds.filter((p) => p.wind != null && p.predTotal != null);
  const prior = -0.25;
  if (rows.length < 20) return { beta: prior, games: rows.length, prior: true };
  let num = 0, den = 0;
  for (const p of rows) { const x = Math.max(0, p.wind - 10); num += (p.actualTotal - p.predTotal) * x; den += x * x; }
  const windy = rows.filter((p) => p.wind > 10);
  const k = 30 * (windy.length ? avg(windy.map((p) => (p.wind - 10) ** 2)) : 25);   // prior worth ~30 windy games
  return { beta: +Math.min(0.1, Math.max(-0.6, (num + k * prior) / (den + k))).toFixed(3), games: rows.length, windy: windy.length };
}

/** Full-season fit + every per-team stat the site turns into insights. */
export function buildLeague(games, P0, now = new Date()) {
  if (!games.length) return { teams: {}, games: 0 };
  const tuned = tune(games, P0);
  const P = { ...P0, halfLife: tuned.halfLife, lambda: tuned.lambda };
  const boxN = games.filter((g) => g.box).length;

  // 1. pick the margin model by blind backtest error
  const runs = {};
  const advN = games.filter((g) => g.adv).length;
  for (const [name, [alpha, mode]] of Object.entries(VARIANTS)) {
    if (alpha != null && mode === 'box' && (!P.box || boxN < 40)) continue;
    if (mode === 'adv' && (P.box !== 'football' || advN < 40)) continue;
    const preds = walkForward(games, P, { totals: !!P.totals, alpha, mode });
    if (preds.length) runs[name] = preds;
  }
  const variantRmse = Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, +Math.sqrt(mse(v)).toFixed(3)]));
  const variant = Object.keys(runs).sort((a, b) => variantRmse[a] - variantRmse[b])[0] || 'scores';
  const preds = runs[variant] || [];

  // 2. totals: plain points vs per-possession × pace (basketball)
  const T = preds.filter((p) => p.predTotalPace != null);
  const tm = (f) => avg(T.map((p) => (p.actualTotal - f(p)) ** 2));
  const totalsPace = T.length >= 60 && tm((p) => p.predTotalPace) < tm((p) => p.predTotal);
  if (totalsPace) preds.forEach((p) => { if (p.predTotalPace != null) p.predTotal = p.predTotalPace; });

  // 3. absences: learn points lost per unit of missing value, then include it in the scorecard
  const absence = P.box ? learnAbsence(preds, P) : null;
  if (absence) preds.forEach((p) => { if (p.lostH != null) p.pred += absence.beta * (p.lostA - p.lostH); });
  // 3b. weather: wind lowers football totals
  const wind = P.box === 'football' ? learnWind(preds) : null;
  if (wind) preds.forEach((p) => { if (p.wind != null && p.predTotal != null) p.predTotal += wind.beta * Math.max(0, p.wind - 10); });

  const model = { ...evaluate(preds, P), variant, variantRmse, totalsPace, absence, wind, boxGames: boxN, advGames: advN,
    bias: +(preds.bias || 0).toFixed(2), totalBias: +((totalsPace ? preds.totalBiasPace : preds.totalBias) || 0).toFixed(2),
    halfLife: P.halfLife, lambda: P.lambda, tuned: tuned.tuned, hfa: P.hfa };

  // 4. final fit on everything, with the chosen variant
  const sorted = games.slice().sort((x, y) => new Date(x.date) - new Date(y.date));
  const { ids, idx } = index(sorted);
  const pr = priors(sorted, ids, idx, P);
  const [alpha, vmode] = VARIANTS[variant];
  const ctx = P.box ? effContext(sorted, P, alpha != null ? vmode : 'box') : null;
  const eff = alpha != null && ctx;
  const target = eff ? (g) => { const d = deserved(g, ctx), act = actualMargin(g) * paceNorm(g, ctx); return d == null ? act : alpha * d + (1 - alpha) * act; } : actualMargin;
  const r = fitMargin(sorted, ids, idx, P, now, pr, target);
  const bc = P.box === 'basketball' ? effContext(sorted, P, 'box') : null;
  const pace = bc ? fitPace(sorted, ids, idx, P, now) : null;
  const pts = fitPoints(sorted, ids, idx, P, now, pr, totalsPace ? (g) => paceNorm(g, bc) : () => 1);
  const rosters = P.box ? buildRosters(sorted, P) : null;
  if (ctx) model.context = ctx.kind === 'b' ? { avgPoss: +ctx.avgPoss.toFixed(1), threePct: +ctx.l3.toFixed(3) }
    : ctx.kind === 'fa' ? { pointsPerEpaPerPlay: +ctx.coef[1].toFixed(1), pointsPerSuccessRate: +(ctx.coef[2] / 100).toFixed(2) }
    : { pointsPerYardPerPlay: +ctx.coef[1].toFixed(2), pointsPerTurnover: +ctx.coef[2].toFixed(2) };
  model.marginPace = !!(eff && pace && ctx.kind === 'b');

  // per-team aggregates
  const T2 = ids.map((id) => ({ id, gp: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, home: { w: 0, l: 0, m: 0, n: 0 }, away: { w: 0, l: 0, m: 0, n: 0 },
    ats: { w: 0, l: 0, p: 0 }, ou: { o: 0, u: 0, p: 0 }, log: [], resid: [], oppR: [], bx: { n: 0, o: new Array(8).fill(0), d: new Array(8).fill(0), poss: 0 }, av: { n: 0, o: [0, 0, 0], d: [0, 0, 0] } }));
  const meta = new Map();
  for (const g of sorted) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id);
    meta.set(g.home.id, g.home); meta.set(g.away.id, g.away);
    const exp = r[h] - r[a] + (g.neutral ? 0 : P.hfa);
    for (const [i, me, op, isHome, opp, oi, s, os] of [[h, g.home.score, g.away.score, true, g.away, a, 'h', 'a'], [a, g.away.score, g.home.score, false, g.home, h, 'a', 'h']]) {
      const t = T2[i], m = me - op;
      t.gp++; t.pf += me; t.pa += op; m > 0 ? t.w++ : m < 0 ? t.l++ : t.t++;
      const sp = isHome ? t.home : t.away; sp.n++; sp.m += m; m > 0 ? sp.w++ : m < 0 && sp.l++;
      t.resid.push(isHome ? m - exp : m + exp);
      t.oppR.push(r[oi]);
      if (g.line?.spread != null) { const c = m + (isHome ? g.line.spread : -g.line.spread); c > 0 ? t.ats.w++ : c < 0 ? t.ats.l++ : t.ats.p++; }
      if (g.line?.total != null) { const d = me + op - g.line.total; d > 0 ? t.ou.o++ : d < 0 ? t.ou.u++ : t.ou.p++; }
      if (g.adv) { t.av.n++; g.adv[s].forEach((v, k) => (t.av.o[k] += v)); g.adv[os].forEach((v, k) => (t.av.d[k] += v)); }
      if (g.box) {
        t.bx.n++; g.box[s].forEach((v, k) => (t.bx.o[k] += v)); g.box[os].forEach((v, k) => (t.bx.d[k] += v));
        t.bx.pf = (t.bx.pf || 0) + me; t.bx.pa = (t.bx.pa || 0) + op;
        if (P.box === 'basketball') t.bx.poss += gamePoss(g);
      }
      t.log.push({ d: etYmd(g.date), o: opp.abbr, h: isHome ? 1 : 0, s: `${me}-${op}`, r: m > 0 ? 'W' : m < 0 ? 'L' : 'T' });
      t.last = etYmd(g.date);
    }
  }
  const maxGp = Math.max(...T2.map((t) => t.gp));
  const member = T2.map((t) => t.gp >= Math.max(2, Math.floor(maxGp / 3)));
  const memberIdx = T2.map((_, i) => i).filter((i) => member[i]);
  const rk = (vals, asc = false) => {
    const list = memberIdx.filter((i) => vals[i] != null).map((i) => [vals[i], i]).sort((x, y) => (asc ? x[0] - y[0] : y[0] - x[0]));
    const out = {}; list.forEach(([, i], k) => (out[i] = k + 1)); return out;
  };
  // efficiency stats (season, raw)
  const effStat = T2.map((t) => {
    const b = t.bx;
    if (!b.n && !t.av.n) return null;
    if (P.box === 'football') {
      const av = t.av;
      return { ...(av.n ? { epa: +(av.o[1] / av.o[0]).toFixed(3), epaAllowed: +(av.d[1] / av.d[0]).toFixed(3), sr: +(av.o[2] / av.o[0]).toFixed(3), srAllowed: +(av.d[2] / av.d[0]).toFixed(3) } : {}),
        ...(b.n ? { ypp: +(b.o[1] / b.o[0]).toFixed(2), yppAllowed: +(b.d[1] / b.d[0]).toFixed(2), toMargin: +((b.d[2] - b.o[2]) / b.n).toFixed(2),
          third: b.o[4] ? +(b.o[3] / b.o[4]).toFixed(3) : null, plays: +(b.o[0] / b.n).toFixed(1) } : {}), n: b.n || av.n };
    }
    const poss = b.poss;
    return { ortg: +(100 * b.pf / poss).toFixed(1), drtg: +(100 * b.pa / poss).toFixed(1), pace: +(poss / b.n).toFixed(1),
      efg: +((b.o[0] + 0.5 * b.o[2]) / b.o[1]).toFixed(3), oppEfg: +((b.d[0] + 0.5 * b.d[2]) / b.d[1]).toFixed(3),
      threePct: b.o[3] ? +(b.o[2] / b.o[3]).toFixed(3) : null, opp3: b.d[3] ? +(b.d[2] / b.d[3]).toFixed(3) : null,
      tov: +(b.o[7] / poss).toFixed(3), n: b.n };
  });
  const get = (k) => effStat.map((e) => (e ? e[k] : null));
  const ranks = P.box === 'football'
    ? { ypp: rk(get('ypp')), yppAllowed: rk(get('yppAllowed'), true), toMargin: rk(get('toMargin')), epa: rk(get('epa')), epaAllowed: rk(get('epaAllowed'), true) }
    : P.box === 'basketball' ? { ortg: rk(get('ortg')), drtg: rk(get('drtg'), true), pace: rk(get('pace')), net: rk(effStat.map((e) => (e ? e.ortg - e.drtg : null))) } : {};
  const rR = rk(Array.from(r)), rO = rk(Array.from(pts.off)), rD = rk(Array.from(pts.def));

  const teams = {};
  T2.forEach((t, i) => {
    if (!member[i]) return;
    const m = meta.get(t.id), log = t.log;
    let streak = 0; const lastR = log.at(-1)?.r;
    for (let k = log.length - 1; k >= 0 && log[k].r === lastR; k--) streak++;
    const f3 = t.resid.slice(-3);
    const team = {
      abbr: m.abbr, name: m.name, logo: m.logo, gp: t.gp, rec: `${t.w}-${t.l}${t.t ? '-' + t.t : ''}`,
      rating: +r[i].toFixed(2), off: +pts.off[i].toFixed(2), def: +pts.def[i].toFixed(2),
      rank: rR[i] ?? null, offRank: rO[i] ?? null, defRank: rD[i] ?? null, of: memberIdx.length,
      ppg: +(t.pf / t.gp).toFixed(1), papg: +(t.pa / t.gp).toFixed(1),
      home: { rec: `${t.home.w}-${t.home.l}`, m: t.home.n ? +(t.home.m / t.home.n).toFixed(1) : null },
      away: { rec: `${t.away.w}-${t.away.l}`, m: t.away.n ? +(t.away.m / t.away.n).toFixed(1) : null },
      ats: t.ats, ou: t.ou, streak: lastR ? `${lastR}${streak}` : '',
      form3: f3.length ? +(f3.reduce((s, x) => s + x, 0) / f3.length).toFixed(1) : null,
      sos: +(t.oppR.reduce((s, x) => s + x, 0) / t.oppR.length).toFixed(2),
      last5: log.slice(-5), last: t.last,
    };
    if (pace) team.pace = +pace.p[i].toFixed(2);
    if (effStat[i]) { team.eff = effStat[i]; team.effRank = Object.fromEntries(Object.entries(ranks).map(([k, v]) => [k, v[i] ?? null])); }
    const R = rosters && rosters.get(t.id);
    if (R && P.box === 'basketball') {
      team.players = R.regs.sort((x, y) => y.value - x.value).slice(0, 9).map((p) => ({ id: p.id, n: p.name, pos: p.pos, min: +p.min.toFixed(1),
        gs: +p.gs.toFixed(1), pts: +(absence.beta * p.value).toFixed(2), recent: p.recent }));
    } else if (R && P.box === 'football') {
      team.qb = R.qb ? { id: R.qb.id, n: R.qb.name, pts: +Math.min(7, absence.beta * (R.epaMode ? R.qb.value : 1)).toFixed(2),
        ...(R.epaMode ? { epa: R.qb.epa != null ? +R.qb.epa.toFixed(3) : null, db: R.qb.db } : {}) } : null;
      team.skill = R.skill.map((s) => ({ id: s.id, n: s.name, role: s.role }));
    }
    teams[t.id] = team;
  });
  return { teams, mu: +pts.mu.toFixed(2), hfa: P.hfa, games: games.length, pace: pace ? { mu: +pace.mu.toFixed(2) } : null, model };
}
