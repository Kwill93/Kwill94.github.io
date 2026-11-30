#!/usr/bin/env node
/**
 * EdgeBoard data refresher (run by .github/workflows/refresh-edge-data.yml).
 *
 *  1. Predictive model: pulls this season's final scores (and ESPN's closing lines)
 *     for every league on the site, backtests the model week by week, tunes it,
 *     and fits power + offense/defense ratings and per-team insight stats
 *     (see model-lib.mjs).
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
import { buildLeague, etYmd } from './model-lib.mjs';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';
const ODDS = 'https://api.the-odds-api.com/v4';
const args = new Set(process.argv.slice(2));

// halfLife (days) and lambda (shrinkage, in games) are starting points; the
// backtest tunes them each run. strongEdge = model-vs-line gap (pts) that counts as "strong".
const LEAGUES = {
  nfl:   { path: 'football/nfl', oddsKey: 'americanfootball_nfl', hfa: 1.5, cap: 21, halfLife: 70, lambda: 2, strongEdge: 3, totals: true, warmupDays: 21,
           scoring: 'weeks', weeks: [[2, 18], [3, 5]] },
  nba:   { path: 'basketball/nba', oddsKey: 'basketball_nba', hfa: 2.5, cap: 25, halfLife: 45, lambda: 5, strongEdge: 3, totals: true, warmupDays: 14,
           scoring: 'days', start: [9, 1] },
  ncaaf: { path: 'football/college-football', oddsKey: 'americanfootball_ncaaf', hfa: 3.0, cap: 28, halfLife: 70, lambda: 2, strongEdge: 4, totals: true, warmupDays: 21,
           scoring: 'weeks', weeks: [[2, 16], [3, 1]], groups: 80, lowTierPrior: -14 },
  ncaab: { path: 'basketball/mens-college-basketball', hfa: 3.5, cap: 25, halfLife: 40, lambda: 3, strongEdge: 3, totals: true, warmupDays: 14,
           scoring: 'days', start: [10, 1], groups: 50, lowTierPrior: -12 },
  nhl:   { noSpread: true, path: 'hockey/nhl', hfa: 0.15, cap: 4, halfLife: 60, lambda: 8, strongEdge: 0.5, totals: true, warmupDays: 14,
           scoring: 'days', start: [9, 1] },
  epl:   { noSpread: true, path: 'soccer/eng.1', hfa: 0.3, cap: 3, halfLife: 90, lambda: 4, strongEdge: 0.5, totals: true, warmupDays: 21,
           scoring: 'days', start: [7, 1] },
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
async function readJSON(p, d) { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return d; } }

// ---------- 1. results + ratings ----------
function seasonYear(now = new Date()) { return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1; }

const LEAGUE_NOSPREAD = new Set(Object.keys(LEAGUES).filter((k) => LEAGUES[k].noSpread));
const num = (v) => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(/^[ou]/i, '')); return Number.isFinite(n) ? n : null; };

// Closing line ESPN keeps on finished games, as a home spread (e.g. -3.5) and total.
// ESPN's "details" is a moneyline in hockey/soccer, so those leagues keep totals only.
function parseLine(o, h, a, noSpread = false) {
  if (!o) return null;
  const out = { total: num(o.overUnder) };
  const d = String(o.details || '').trim(), m = d.match(/^(\S+)\s+([+-]?\d+(?:\.\d+)?)$/);
  if (/^(EVEN|PK|PICK)/i.test(d)) out.spread = 0;
  else if (m) out.spread = m[1] === h.abbr ? +m[2] : m[1] === a.abbr ? -m[2] : null;
  if (out.spread == null) out.spread = num(o.spread);
  if (noSpread || (out.spread != null && Math.abs(out.spread) > 70)) out.spread = null;
  return out.spread == null && out.total == null ? null : out;
}

function normEvent(ev) {
  const c = ev.competitions?.[0];
  if (!c || c.status?.type?.state !== 'post') return null;
  if (ev.season && ev.season.type === 1) return null; // skip preseason / exhibitions
  const H = c.competitors.find((x) => x.homeAway === 'home'), A = c.competitors.find((x) => x.homeAway === 'away');
  if (!H || !A) return null;
  const t = (x) => ({ id: x.team.id, abbr: x.team.abbreviation, name: x.team.displayName, logo: x.team.logo, score: Number(x.score) });
  const h = t(H), a = t(A);
  if (!Number.isFinite(h.score) || !Number.isFinite(a.score)) return null;
  return { id: ev.id, date: ev.date, neutral: !!c.neutralSite, home: h, away: a, line: parseLine(c.odds?.[0], h, a, LEAGUE_NOSPREAD.has(ev.__lg)) };
}

async function fetchResults(key) {
  const L = LEAGUES[key];
  const yr = seasonYear();
  const grp = L.groups ? `&groups=${L.groups}` : '';
  const urls = [];
  if (L.scoring === 'weeks') {
    for (const [type, last] of L.weeks) for (let w = 1; w <= last; w++) urls.push(`${ESPN}${L.path}/scoreboard?dates=${yr}&seasontype=${type}&week=${w}&limit=500${grp}`);
  } else {
    for (let d = new Date(Date.UTC(yr, L.start[0], L.start[1])); d < new Date(); d.setUTCDate(d.getUTCDate() + 1)) {
      urls.push(`${ESPN}${L.path}/scoreboard?dates=${d.toISOString().slice(0, 10).replace(/-/g, '')}&limit=500${grp}`);
    }
  }
  const pages = await pool(urls, 8, async (u) => { try { return (await getJSON(u)).json.events || []; } catch { return []; } });
  const seen = new Map();
  pages.flat().forEach((e) => { e.__lg = key; const g = normEvent(e); if (g) seen.set(g.id, g); });
  return [...seen.values()];
}

// Finished games on the scoreboard usually have no line, so pull the closing line from
// each game's summary ("pickcenter") once and cache it. Capped per run; the backlog
// fills over a few runs.
const LINES_PER_RUN = Number(process.env.LINES_PER_RUN || 700);
async function attachLines(key, games, cache) {
  const L = LEAGUES[key];
  const ck = (g) => `${key}:${g.id}`;
  const todo = games.filter((g) => !g.line && !(ck(g) in cache)).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, LINES_PER_RUN);
  let found = 0;
  await pool(todo, 8, async (g) => {
    try {
      const { json } = await getJSON(`${ESPN}${L.path}/summary?event=${g.id}`);
      const pcs = json.pickcenter || [];
      const line = pcs.map((pc) => parseLine(pc, g.home, g.away, !!L.noSpread)).find(Boolean) || null;
      cache[ck(g)] = line ? [line.spread ?? null, line.total ?? null] : 0;
      if (line) found++;
    } catch { /* try again next run */ }
  });
  for (const g of games) {
    const c = cache[ck(g)];
    if (!g.line && Array.isArray(c)) g.line = { spread: L.noSpread ? null : c[0], total: c[1] };
  }
  return { fetched: todo.length, found, remaining: games.filter((g) => !g.line && !(ck(g) in cache)).length };
}

async function updateRatings() {
  const cachePath = join(DATA_DIR, 'lines-cache.json');
  const cache = await readJSON(cachePath, {});
  const out = { updated: new Date().toISOString(), season: seasonYear(), leagues: {} };
  const prev = await readJSON(join(DATA_DIR, 'ratings.json'), { leagues: {} });
  for (const key of Object.keys(LEAGUES)) {
    try {
      const t0 = Date.now();
      const games = await fetchResults(key);
      if (!games.length) { console.log(`ratings ${key}: no games this season yet`); continue; }
      const lr = await attachLines(key, games, cache);
      console.log(`lines ${key}: looked up ${lr.fetched}, found ${lr.found}, ${lr.remaining} still to fetch`);
      const L = buildLeague(games, LEAGUES[key]);
      out.leagues[key] = L;
      const m = L.model;
      console.log(`ratings ${key}: ${games.length} games (${games.filter((g) => g.line).length} with lines), ${Object.keys(L.teams).length} teams, ` +
        `backtest n=${m.n} SU ${m.su ? m.su.w + '/' + m.su.n : '-'} MAE ${m.mae} ATS ${m.ats ? `${m.ats.w}-${m.ats.l}-${m.ats.p}` : '-'} ` +
        `O/U ${m.ou ? `${m.ou.w}-${m.ou.l}-${m.ou.p}` : '-'} w=${m.weight ?? '-'} hl=${m.halfLife} λ=${m.lambda} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) {
      console.warn(`ratings ${key} failed: ${e.message}`);
      if (prev.leagues[key]) out.leagues[key] = prev.leagues[key]; // keep last good
    }
  }
  await writeFile(cachePath, JSON.stringify(cache));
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

// ---------- diagnostics: print ESPN box score + injury shapes (temporary) ----------
async function probe() {
  const short = (o, n = 600) => JSON.stringify(o)?.slice(0, n);
  for (const key of ['nfl', 'nba', 'ncaab', 'ncaaf']) {
    const L = LEAGUES[key];
    try {
      const sb = (await getJSON(`${ESPN}${L.path}/scoreboard?limit=50${L.groups ? `&groups=${L.groups}` : ''}`)).json;
      let ev = (sb.events || []).find((e) => e.status?.type?.state === 'post');
      if (!ev) { const games = await fetchResults(key); ev = { id: games.at(-1)?.id }; }
      const sm = (await getJSON(`${ESPN}${L.path}/summary?event=${ev.id}`)).json;
      const bt = sm.boxscore?.teams?.[0];
      console.log(`PROBE ${key} summary keys: ${Object.keys(sm).join(',')}`);
      console.log(`PROBE ${key} team stats: ${short((bt?.statistics || []).map((x) => [x.name, x.label, x.displayValue]), 2500)}`);
      const bp = sm.boxscore?.players?.[0];
      console.log(`PROBE ${key} players[0] keys: ${Object.keys(bp || {}).join(',')} team=${bp?.team?.id}`);
      (bp?.statistics || []).forEach((st, i) => console.log(`PROBE ${key} players.stat[${i}] name=${st.name} keys=${short(st.keys || st.names || st.labels, 400)} athlete0=${short(st.athletes?.[0], 500)}`));
      console.log(`PROBE ${key} summary.injuries: ${short(sm.injuries, 800)}`);
    } catch (e) { console.log(`PROBE ${key} summary failed: ${e.message}`); }
    try {
      const inj = (await getJSON(`${ESPN}${L.path}/injuries`)).json;
      console.log(`PROBE ${key} injuries keys: ${Object.keys(inj).join(',')} count=${inj.injuries?.length}`);
      console.log(`PROBE ${key} injuries[0]: ${short(inj.injuries?.[0], 1500)}`);
    } catch (e) { console.log(`PROBE ${key} injuries failed: ${e.message}`); }
  }
}

// ---------- main ----------
if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir(DATA_DIR, { recursive: true });
  let failed = false;
  await probe().catch((e) => console.log('probe error', e.message));
  if (!args.has('--odds-only')) await updateRatings().catch((e) => { failed = true; console.error('ratings:', e.message); });
  if (!args.has('--ratings-only')) await updateOdds().catch((e) => { failed = true; console.error('odds:', e.message); });
  process.exit(failed ? 1 : 0);
}
