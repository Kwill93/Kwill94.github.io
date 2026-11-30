#!/usr/bin/env node
/**
 * EdgeBoard data refresher (run by .github/workflows/refresh-edge-data.yml).
 *
 *  1. Power ratings: pulls this season's final scores from ESPN for NFL, NBA and
 *     college football and fits margin-based ratings (weighted ridge regression
 *     with time decay) plus offense/defense ratings for totals.
 *     -> edge/data/ratings.json
 *  2. Odds: if ODDS_API_KEY is set, pulls spreads/moneylines/totals from every US
 *     book on The Odds API, with a budget guard so a plan's monthly credits last.
 *     -> edge/data/odds.json
 *
 * Node 20+, no dependencies.  Usage: node edge/scripts/update-data.mjs [--ratings-only|--odds-only] [--force-odds]
 */
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';
const ODDS = 'https://api.the-odds-api.com/v4';
const args = new Set(process.argv.slice(2));

const LEAGUES = {
  nfl:   { path: 'football/nfl', oddsKey: 'americanfootball_nfl', hfa: 1.5, cap: 21, halfLifeDays: 70, lambda: 2, scoring: 'weeks', weeks: [[2, 18], [3, 5]] },
  nba:   { path: 'basketball/nba', oddsKey: 'basketball_nba', hfa: 2.5, cap: 25, halfLifeDays: 45, lambda: 5, scoring: 'days' },
  ncaaf: { path: 'football/college-football', oddsKey: 'americanfootball_ncaaf', hfa: 3.0, cap: 28, halfLifeDays: 70, lambda: 2, scoring: 'weeks', weeks: [[2, 16], [3, 1]], groups: 80, lowTierPrior: -14 },
};

// ---------- helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'edgeboard-data-refresh' } });
      if (r.ok) return { json: await r.json(), headers: r.headers };
      if (r.status === 401 || r.status === 422 || r.status === 404) {
        const body = (await r.text().catch(() => '')).slice(0, 300).replace(/[0-9a-f]{32}/gi, '***');
        throw Object.assign(new Error(`${r.status} ${url.replace(/apiKey=[^&]+/, 'apiKey=***')} :: ${body}`), { fatal: true });
      }
    } catch (e) { if (e.fatal || i === tries - 1) throw e; }
    await sleep(800 * (i + 1));
  }
  throw new Error('unreachable');
}
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}
const etYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
async function readJSON(p, d) { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return d; } }

// ---------- 1. results + ratings ----------
function seasonYear(now = new Date()) { return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1; }

function normEvent(ev) {
  const c = ev.competitions?.[0];
  if (!c || c.status?.type?.state !== 'post') return null;
  if (ev.season && ev.season.type === 1) return null; // skip preseason / exhibitions
  const H = c.competitors.find((x) => x.homeAway === 'home'), A = c.competitors.find((x) => x.homeAway === 'away');
  if (!H || !A) return null;
  const t = (x) => ({ id: x.team.id, abbr: x.team.abbreviation, name: x.team.displayName, logo: x.team.logo, score: Number(x.score) });
  const h = t(H), a = t(A);
  if (!Number.isFinite(h.score) || !Number.isFinite(a.score)) return null;
  return { id: ev.id, date: ev.date, neutral: !!c.neutralSite, home: h, away: a };
}

async function fetchResults(key) {
  const L = LEAGUES[key];
  const yr = seasonYear();
  const urls = [];
  if (L.scoring === 'weeks') {
    for (const [type, last] of L.weeks) for (let w = 1; w <= last; w++) {
      urls.push(`${ESPN}${L.path}/scoreboard?dates=${yr}&seasontype=${type}&week=${w}&limit=500${L.groups ? `&groups=${L.groups}` : ''}`);
    }
  } else {
    const start = new Date(Date.UTC(yr, 9, 1)); // Oct 1
    for (let d = new Date(start); d < new Date(); d.setUTCDate(d.getUTCDate() + 1)) {
      urls.push(`${ESPN}${L.path}/scoreboard?dates=${d.toISOString().slice(0, 10).replace(/-/g, '')}&limit=200`);
    }
  }
  const pages = await pool(urls, 6, async (u) => { try { return (await getJSON(u)).json.events || []; } catch { return []; } });
  const seen = new Map();
  pages.flat().forEach((e) => { const g = normEvent(e); if (g) seen.set(g.id, g); });
  return [...seen.values()];
}

// Solve A x = b (symmetric positive definite) by Gaussian elimination with partial pivoting.
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      if (!f) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
const zeros = (n) => Array.from({ length: n }, () => new Array(n).fill(0));

export function fitRatings(games, L, now = new Date()) {
  const teams = new Map();
  for (const g of games) for (const t of [g.home, g.away]) {
    if (!teams.has(t.id)) teams.set(t.id, { id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, w: 0, l: 0, t: 0, gp: 0, pf: 0, pa: 0, last: null });
  }
  const ids = [...teams.keys()], idx = new Map(ids.map((id, i) => [id, i])), n = ids.length;
  if (!n) return { teams: {}, games: 0 };
  const sorted = games.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  for (const g of sorted) {
    const H = teams.get(g.home.id), A = teams.get(g.away.id);
    for (const [T, me, op] of [[H, g.home.score, g.away.score], [A, g.away.score, g.home.score]]) {
      T.gp++; T.pf += me; T.pa += op; me > op ? T.w++ : me < op ? T.l++ : T.t++;
      T.last = etYmd(new Date(g.date));
    }
  }
  // Prior: in college football, teams that only show up 1-2 times once the season is underway
  // are almost always lower-division (FCS) opponents, so start them well below average.
  const maxGp = Math.max(...[...teams.values()].map((t) => t.gp));
  const prior = ids.map((id) => (L.lowTierPrior && maxGp >= 5 && teams.get(id).gp <= 2 ? L.lowTierPrior : 0));

  const weight = (g) => Math.pow(0.5, (now - new Date(g.date)) / 864e5 / L.halfLifeDays);
  const capM = (m) => Math.sign(m) * Math.min(Math.abs(m), L.cap);

  // Margin ratings: m = r_h - r_a + hfa
  const A = zeros(n), b = prior.map((p) => L.lambda * p);
  for (let i = 0; i < n; i++) A[i][i] = L.lambda;
  // Points model for totals: pts_i = mu + o_i - d_j (+ hfa/2 for home)
  const A2 = zeros(2 * n), b2 = new Array(2 * n).fill(0);
  for (let i = 0; i < n; i++) { A2[i][i] = L.lambda; A2[n + i][n + i] = L.lambda; b2[i] = L.lambda * prior[i] / 2; b2[n + i] = L.lambda * prior[i] / 2; }
  let wsum = 0, ptsum = 0;
  for (const g of games) { const w = weight(g); wsum += 2 * w; ptsum += w * (g.home.score + g.away.score); }
  const mu = ptsum / wsum;

  for (const g of games) {
    const w = weight(g), h = idx.get(g.home.id), a = idx.get(g.away.id);
    const hfa = g.neutral ? 0 : L.hfa;
    const m = capM(g.home.score - g.away.score) - hfa;
    A[h][h] += w; A[a][a] += w; A[h][a] -= w; A[a][h] -= w;
    b[h] += w * m; b[a] -= w * m;
    // offense/defense: rows (team scoring, opponent defending)
    for (const [o, d, pts, adj] of [[h, a, g.home.score, hfa / 2], [a, h, g.away.score, -hfa / 2]]) {
      const y = pts - mu - adj;
      const oi = o, di = n + d; // x: +1 at o_o, -1 at d_d
      A2[oi][oi] += w; A2[di][di] += w; A2[oi][di] -= w; A2[di][oi] -= w;
      b2[oi] += w * y; b2[di] -= w * y;
    }
  }
  const r = solve(A, b), od = solve(A2, b2);
  const out = {};
  ids.forEach((id, i) => {
    const t = teams.get(id);
    out[id] = { abbr: t.abbr, name: t.name, logo: t.logo, rec: `${t.w}-${t.l}${t.t ? '-' + t.t : ''}`, gp: t.gp,
      rating: +r[i].toFixed(2), off: +od[i].toFixed(2), def: +od[n + i].toFixed(2),
      ppg: +(t.pf / t.gp).toFixed(1), papg: +(t.pa / t.gp).toFixed(1), last: t.last };
  });
  return { teams: out, mu: +mu.toFixed(2), hfa: L.hfa, games: games.length };
}

async function updateRatings() {
  const out = { updated: new Date().toISOString(), season: seasonYear(), leagues: {} };
  for (const key of Object.keys(LEAGUES)) {
    try {
      const games = await fetchResults(key);
      out.leagues[key] = fitRatings(games, LEAGUES[key]);
      console.log(`ratings ${key}: ${games.length} games, ${Object.keys(out.leagues[key].teams).length} teams`);
    } catch (e) { console.warn(`ratings ${key} failed: ${e.message}`); }
  }
  if (!Object.values(out.leagues).some((l) => l.games)) { console.warn('No results fetched; keeping existing ratings.json'); return; }
  await writeFile(join(DATA_DIR, 'ratings.json'), JSON.stringify(out));
}

// ---------- 2. odds ----------
const RUNS_PER_DAY = Number(process.env.RUNS_PER_DAY || 12);  // must match the workflow cron
const RESERVE = Number(process.env.ODDS_CREDIT_RESERVE || 25);  // credits left untouched for manual runs
const MARKETS = 'h2h,spreads,totals';

function slimEvent(ev) {
  const books = (ev.bookmakers || []).map((bk) => {
    const o = { key: bk.key, title: bk.title, t: bk.last_update };
    for (const m of bk.markets || []) {
      const by = (name) => m.outcomes.find((x) => x.name === name);
      if (m.key === 'h2h') { const h = by(ev.home_team), a = by(ev.away_team); if (h && a) o.ml = [a.price, h.price]; }
      if (m.key === 'spreads') { const h = by(ev.home_team), a = by(ev.away_team); if (h && a) o.sp = [a.point, a.price, h.point, h.price]; }
      if (m.key === 'totals') { const ov = by('Over'), un = by('Under'); if (ov && un) o.tot = [ov.point, ov.price, un.point, un.price]; }
    }
    return o;
  }).filter((b) => b.ml || b.sp || b.tot);
  return { id: ev.id, start: ev.commence_time, home: ev.home_team, away: ev.away_team, books };
}

async function updateOdds() {
  const key = (process.env.ODDS_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (key) console.log(`odds: key length ${key.length}`);
  if (!key) { console.log('ODDS_API_KEY not set; skipping odds'); return; }
  const outPath = join(DATA_DIR, 'odds.json');
  const prev = await readJSON(outPath, null);

  // Free calls: active sports (also reports remaining credits) and upcoming events.
  const { json: sports, headers } = await getJSON(`${ODDS}/sports?apiKey=${key}`);
  const remaining = Number(headers.get('x-requests-remaining'));
  const active = new Set(sports.filter((s) => s.active).map((s) => s.key));
  const soon = Date.now() + 36 * 3600e3;
  const todo = [];
  for (const [lg, L] of Object.entries(LEAGUES)) {
    if (!active.has(L.oddsKey)) continue;
    const { json: evs } = await getJSON(`${ODDS}/sports/${L.oddsKey}/events?apiKey=${key}`);
    if (evs.some((e) => new Date(e.commence_time) < soon)) todo.push(lg);
  }
  const cost = todo.length * 3; // 3 markets x 1 region
  console.log(`odds: ${remaining} credits left, ${todo.length} sports with games soon, run cost ${cost}`);
  if (!cost) return;

  // Budget guard: spread remaining credits across the scheduled runs left this month.
  const now = new Date();
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const runsLeft = Math.max(1, Math.ceil(((monthEnd - now) / 864e5) * RUNS_PER_DAY));
  const usable = (Number.isFinite(remaining) ? remaining : Infinity) - RESERVE;
  const ageH = prev ? (Date.now() - new Date(prev.updated)) / 3600e3 : Infinity;
  const affordableRuns = Math.floor(usable / cost);
  const every = affordableRuns >= runsLeft ? 1 : Math.ceil(runsLeft / Math.max(1, affordableRuns));
  const slot = Math.floor(now.getTime() / (864e5 / RUNS_PER_DAY));
  const go = args.has('--force-odds') || (usable >= cost && (slot % every === 0 || ageH > 24));
  console.log(`odds budget: ${affordableRuns} affordable runs vs ${runsLeft} scheduled; fetching every ${every} run(s); data age ${ageH.toFixed(1)}h -> ${go ? 'FETCH' : 'skip'}`);
  if (!go) return;

  const out = { updated: now.toISOString(), creditsRemaining: null, leagues: {} };
  for (const lg of todo) {
    const { json, headers: h } = await getJSON(`${ODDS}/sports/${LEAGUES[lg].oddsKey}/odds?apiKey=${key}&regions=us&markets=${MARKETS}&oddsFormat=american`);
    out.leagues[lg] = json.map(slimEvent);
    out.creditsRemaining = Number(h.get('x-requests-remaining'));
    console.log(`odds ${lg}: ${json.length} events`);
  }
  await writeFile(outPath, JSON.stringify(out));
}

// ---------- main ----------
if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(DATA_DIR, { recursive: true });
  let failed = false;
  if (!args.has('--odds-only')) await updateRatings().catch((e) => { failed = true; console.error('ratings:', e.message); });
  if (!args.has('--ratings-only')) await updateOdds().catch((e) => { failed = true; console.error('odds:', e.message); });
  process.exit(failed ? 1 : 0);
}
