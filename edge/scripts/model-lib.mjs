/**
 * EdgeBoard predictive model: power ratings, walk-forward backtest, tuning and
 * per-team insight stats. Pure functions, no I/O.
 *
 * Margin model:   home_margin = r_home - r_away + hfa            (ridge, time-decayed)
 * Points model:   team_pts    = mu + off_team - def_opponent ± hfa/2
 */

export const etYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)).replace(/-/g, '');
const DAY = 864e5;

function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// Solve A x = b (symmetric positive definite) with Gaussian elimination on flat arrays.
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
  const ids = [];
  const idx = new Map();
  for (const g of games) for (const t of [g.home, g.away]) if (!idx.has(t.id)) { idx.set(t.id, ids.length); ids.push(t.id); }
  return { ids, idx };
}

// Teams seen only once or twice when others have 5+ games are lower-division
// opponents (FCS in football, non-D1 in college hoops): give them a low prior.
function priors(games, ids, idx, P) {
  const gp = new Array(ids.length).fill(0);
  for (const g of games) { gp[idx.get(g.home.id)]++; gp[idx.get(g.away.id)]++; }
  const max = Math.max(0, ...gp);
  return gp.map((n) => (P.lowTierPrior && max >= 5 && n <= 2 ? P.lowTierPrior : 0));
}

const weightFn = (P, now) => (g) => (P.halfLife === Infinity ? 1 : Math.pow(0.5, (now - new Date(g.date)) / DAY / P.halfLife));
const capM = (m, cap) => Math.sign(m) * Math.min(Math.abs(m), cap);

export function fitMargin(games, ids, idx, P, now, prior) {
  const n = ids.length, A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) { A[i * n + i] = P.lambda; b[i] = P.lambda * prior[i]; }
  const w = weightFn(P, now);
  for (const g of games) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id), wt = w(g);
    const m = capM(g.home.score - g.away.score, P.cap) - (g.neutral ? 0 : P.hfa);
    A[h * n + h] += wt; A[a * n + a] += wt; A[h * n + a] -= wt; A[a * n + h] -= wt;
    b[h] += wt * m; b[a] -= wt * m;
  }
  return solve(A, b, n);
}

export function fitPoints(games, ids, idx, P, now, prior) {
  const n = ids.length, N = 2 * n, A = new Float64Array(N * N), b = new Float64Array(N);
  for (let i = 0; i < N; i++) { A[i * N + i] = P.lambda; b[i] = P.lambda * prior[i % n] / 2; }
  const w = weightFn(P, now);
  let ws = 0, ps = 0;
  for (const g of games) { const wt = w(g); ws += 2 * wt; ps += wt * (g.home.score + g.away.score); }
  const mu = ps / ws;
  for (const g of games) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id), wt = w(g), hfa = g.neutral ? 0 : P.hfa;
    for (const [o, d, pts, adj] of [[h, a, g.home.score, hfa / 2], [a, h, g.away.score, -hfa / 2]]) {
      const y = pts - mu - adj, oi = o, di = n + d;
      A[oi * N + oi] += wt; A[di * N + di] += wt; A[oi * N + di] -= wt; A[di * N + oi] -= wt;
      b[oi] += wt * y; b[di] -= wt * y;
    }
  }
  const x = solve(A, b, N);
  return { mu, off: x.subarray(0, n), def: x.subarray(n) };
}

/** Train on games before each weekly checkpoint, predict the following week. */
export function walkForward(games, P, { totals = false } = {}) {
  const sorted = games.slice().sort((x, y) => new Date(x.date) - new Date(y.date));
  if (sorted.length < 30) return [];
  const first = new Date(sorted[0].date).getTime(), last = new Date(sorted.at(-1).date).getTime();
  const preds = [];
  // running bias corrections learned only from weeks already predicted
  let bm = 0, bmn = 0, bt = 0, btn = 0;
  for (let t = first + (P.warmupDays || 21) * DAY; t <= last; t += 7 * DAY) {
    const train = sorted.filter((g) => new Date(g.date) < t);
    const test = sorted.filter((g) => { const d = new Date(g.date).getTime(); return d >= t && d < t + 7 * DAY; });
    if (train.length < 20 || !test.length) continue;
    const { ids, idx } = index(train);
    const pr = priors(train, ids, idx, P);
    const r = fitMargin(train, ids, idx, P, t, pr);
    const pts = totals ? fitPoints(train, ids, idx, P, t, pr) : null;
    const lowTier = P.lowTierPrior || 0;
    const biasM = bmn >= 30 ? bm / bmn : 0, biasT = btn >= 30 ? bt / btn : 0;
    const weekPreds = [];
    for (const g of test) {
      const h = idx.get(g.home.id), a = idx.get(g.away.id);
      // unseen team: lower-division prior in college, average otherwise
      const rh = h == null ? lowTier : r[h], ra = a == null ? lowTier : r[a];
      const raw = rh - ra + (g.neutral ? 0 : P.hfa);
      const p = { id: g.id, date: g.date, raw, pred: raw + biasM, actual: g.home.score - g.away.score,
        actualTotal: g.home.score + g.away.score, spread: g.line?.spread ?? null, total: g.line?.total ?? null };
      if (pts && h != null && a != null) { p.rawTotal = 2 * pts.mu + pts.off[h] - pts.def[a] + pts.off[a] - pts.def[h]; p.predTotal = p.rawTotal + biasT; }
      weekPreds.push(p);
    }
    for (const p of weekPreds) {
      preds.push(p);
      bm += p.actual - p.raw; bmn++;
      if (p.rawTotal != null) { bt += p.actualTotal - p.rawTotal; btn++; }
    }
  }
  preds.bias = bmn ? bm / bmn : 0;
  preds.totalBias = btn ? bt / btn : 0;
  return preds;
}

const mse = (preds) => preds.reduce((s, p) => s + (p.actual - p.pred) ** 2, 0) / preds.length;

/** Small grid search over recency half-life and shrinkage, scored on walk-forward error. */
export function tune(games, P) {
  let best = { halfLife: P.halfLife, lambda: P.lambda, mse: Infinity, tuned: false };
  const base = walkForward(games, P);
  if (base.length < 60) return { ...best, mse: base.length ? mse(base) : null };
  for (const hm of [0.5, 1, 2]) for (const lm of [0.5, 1, 2]) {
    const Q = { ...P, halfLife: P.halfLife * hm, lambda: P.lambda * lm };
    const preds = walkForward(games, Q);
    const e = mse(preds);
    if (e < best.mse) best = { halfLife: Q.halfLife, lambda: Q.lambda, mse: e, tuned: true };
  }
  return best;
}

/** Backtest scorecard from walk-forward predictions. */
export function evaluate(preds, P) {
  const out = { n: preds.length };
  if (!preds.length) return out;
  const decided = preds.filter((p) => p.actual !== 0 && p.pred !== 0);
  out.su = { w: decided.filter((p) => Math.sign(p.pred) === Math.sign(p.actual)).length, n: decided.length };
  out.mae = avg(preds.map((p) => Math.abs(p.actual - p.pred)));
  out.sigma = Math.sqrt(mse(preds));

  // vs. the closing spread (ESPN line)
  const L = preds.filter((p) => p.spread != null);
  out.lines = L.length;
  if (L.length) {
    out.marketMae = avg(L.map((p) => Math.abs(p.actual + p.spread)));
    out.ats = record(L, (p) => p.pred + p.spread, (p) => p.actual + p.spread);
    out.atsStrong = record(L.filter((p) => Math.abs(p.pred + p.spread) >= P.strongEdge), (p) => p.pred + p.spread, (p) => p.actual + p.spread);
    if (L.length >= 40) {
      // least-squares weight on the model when blending with the market margin
      let num = 0, den = 0;
      for (const p of L) { const m = -p.spread; num += (p.actual - m) * (p.pred - m); den += (p.pred - m) ** 2; }
      out.weight = den ? Math.min(0.6, Math.max(0.1, num / den)) : null;
    }
  }
  // totals
  const T = preds.filter((p) => p.predTotal != null);
  if (T.length) {
    out.totalMae = avg(T.map((p) => Math.abs(p.actualTotal - p.predTotal)));
    out.sigmaT = Math.sqrt(avg(T.map((p) => (p.actualTotal - p.predTotal) ** 2)));
    const TL = T.filter((p) => p.total != null);
    if (TL.length) out.ou = record(TL, (p) => p.predTotal - p.total, (p) => p.actualTotal - p.total);
  }
  // calibration: favourite's predicted win probability vs. how often it actually won
  const buckets = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]].map(([lo, hi]) => ({ lo, hi, n: 0, w: 0, p: 0 }));
  for (const p of decided) {
    const fp = normCdf(Math.abs(p.pred) / out.sigma);
    const b = buckets.find((x) => fp >= x.lo && fp < x.hi);
    if (!b) continue;
    b.n++; b.p += fp; if (Math.sign(p.actual) === Math.sign(p.pred)) b.w++;
  }
  out.calibration = buckets.filter((b) => b.n).map((b) => ({ range: `${Math.round(b.lo * 100)}–${Math.min(100, Math.round(b.hi * 100))}%`, n: b.n, predicted: +(b.p / b.n).toFixed(3), actual: +(b.w / b.n).toFixed(3) }));
  for (const k of ['mae', 'sigma', 'marketMae', 'totalMae', 'sigmaT', 'weight']) if (out[k] != null) out[k] = +out[k].toFixed(3);
  return out;
}
function avg(a) { return a.reduce((s, x) => s + x, 0) / a.length; }
function record(list, lean, result) {
  const r = { w: 0, l: 0, p: 0 };
  for (const x of list) {
    const ln = lean(x), rs = result(x);
    if (!ln) continue;
    if (!rs) r.p++; else if (Math.sign(ln) === Math.sign(rs)) r.w++; else r.l++;
  }
  return r;
}

/** Full-season fit + every per-team stat the site turns into insights. */
export function buildLeague(games, P0, now = new Date()) {
  if (!games.length) return { teams: {}, games: 0 };
  const tuned = tune(games, P0);
  const P = { ...P0, halfLife: tuned.halfLife, lambda: tuned.lambda };
  const preds = walkForward(games, P, { totals: !!P.totals });
  const model = { ...evaluate(preds, P), bias: +(preds.bias || 0).toFixed(2), totalBias: +(preds.totalBias || 0).toFixed(2), halfLife: P.halfLife, lambda: P.lambda, tuned: tuned.tuned, hfa: P.hfa };

  const sorted = games.slice().sort((x, y) => new Date(x.date) - new Date(y.date));
  const { ids, idx } = index(sorted);
  const pr = priors(sorted, ids, idx, P);
  const r = fitMargin(sorted, ids, idx, P, now, pr);
  const pts = fitPoints(sorted, ids, idx, P, now, pr);
  const n = ids.length;

  const T = ids.map((id) => ({ id, gp: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, home: { w: 0, l: 0, m: 0, n: 0 }, away: { w: 0, l: 0, m: 0, n: 0 },
    ats: { w: 0, l: 0, p: 0 }, ou: { o: 0, u: 0, p: 0 }, log: [], resid: [], oppR: [] }));
  const meta = new Map();
  for (const g of sorted) {
    const h = idx.get(g.home.id), a = idx.get(g.away.id);
    meta.set(g.home.id, g.home); meta.set(g.away.id, g.away);
    const exp = r[h] - r[a] + (g.neutral ? 0 : P.hfa);
    for (const [i, me, op, isHome, opp, oi] of [[h, g.home.score, g.away.score, true, g.away, a], [a, g.away.score, g.home.score, false, g.home, h]]) {
      const t = T[i], m = me - op;
      t.gp++; t.pf += me; t.pa += op; m > 0 ? t.w++ : m < 0 ? t.l++ : t.t++;
      const s = isHome ? t.home : t.away; s.n++; s.m += m; m > 0 ? s.w++ : m < 0 && s.l++;
      t.resid.push(isHome ? m - exp : m + exp);
      t.oppR.push(r[oi]);
      if (g.line?.spread != null) { const c = m + (isHome ? g.line.spread : -g.line.spread); c > 0 ? t.ats.w++ : c < 0 ? t.ats.l++ : t.ats.p++; }
      if (g.line?.total != null) { const d = me + op - g.line.total; d > 0 ? t.ou.o++ : d < 0 ? t.ou.u++ : t.ou.p++; }
      t.log.push({ d: etYmd(g.date), o: opp.abbr, h: isHome ? 1 : 0, s: `${me}-${op}`, r: m > 0 ? 'W' : m < 0 ? 'L' : 'T' });
      t.last = etYmd(g.date);
    }
  }
  const rank = (vals) => { const order = vals.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]); const out = new Array(vals.length); order.forEach(([, i], k) => (out[i] = k + 1)); return out; };
  // rank only regular members of the league (not one-off lower-division opponents)
  const maxGp = Math.max(...T.map((t) => t.gp));
  const member = T.map((t) => t.gp >= Math.max(2, Math.floor(maxGp / 3)));
  const memberIdx = T.map((_, i) => i).filter((i) => member[i]);
  const rk = (arr) => { const rr = rank(memberIdx.map((i) => arr[i])); const out = {}; memberIdx.forEach((i, k) => (out[i] = rr[k])); return out; };
  const rR = rk(r), rO = rk(Array.from(pts.off)), rD = rk(Array.from(pts.def));

  const teams = {};
  T.forEach((t, i) => {
    if (!member[i] && !P.keepAll) return;
    const m = meta.get(t.id), log = t.log;
    let streak = 0; const lastR = log.at(-1)?.r;
    for (let k = log.length - 1; k >= 0 && log[k].r === lastR; k--) streak++;
    const f3 = t.resid.slice(-3);
    teams[t.id] = {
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
  });
  return { teams, mu: +pts.mu.toFixed(2), hfa: P.hfa, games: games.length, model };
}
