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
import { loadNflverse, loadCfbd, geocode, gameWeather, loadNbaOfficialInjuries, parseCSV } from './sources.mjs';

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';
const ODDS = 'https://api.the-odds-api.com/v4';
const args = new Set(process.argv.slice(2));

// halfLife (days) and lambda (shrinkage, in games) are starting points; the
// backtest tunes them each run. strongEdge = model-vs-line gap (pts) that counts as "strong".
const LEAGUES = {
  nfl:   { box: 'football', injuries: true, path: 'football/nfl', oddsKey: 'americanfootball_nfl', hfa: 1.5, cap: 21, halfLife: 70, lambda: 2, strongEdge: 3, totals: true, warmupDays: 21,
           scoring: 'weeks', weeks: [[2, 18], [3, 5]] },
  nba:   { box: 'basketball', injuries: true, path: 'basketball/nba', oddsKey: 'basketball_nba', hfa: 2.5, cap: 25, halfLife: 45, lambda: 5, strongEdge: 3, totals: true, warmupDays: 14,
           scoring: 'days', start: [9, 1] },
  ncaaf: { box: 'football', path: 'football/college-football', oddsKey: 'americanfootball_ncaaf', hfa: 3.0, cap: 28, halfLife: 70, lambda: 2, strongEdge: 4, totals: true, warmupDays: 21,
           scoring: 'weeks', weeks: [[2, 16], [3, 1]], groups: 80, lowTierPrior: -14 },
  ncaab: { box: 'basketball', path: 'basketball/mens-college-basketball', hfa: 3.5, cap: 25, halfLife: 40, lambda: 3, strongEdge: 3, totals: true, warmupDays: 14,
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
  const v = c.venue || {};
  return { id: ev.id, date: ev.date, neutral: !!c.neutralSite, home: h, away: a, line: parseLine(c.odds?.[0], h, a, LEAGUE_NOSPREAD.has(ev.__lg)),
    venue: { id: v.id, name: v.fullName, city: v.address?.city, state: v.address?.state, indoor: v.indoor === true } };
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

// ---------- box scores (efficiency stats + who played) ----------
const CACHE_DIR = join(DATA_DIR, '..', '.cache');   // persisted between runs by actions/cache, not committed
const BOX_PER_RUN = Number(process.env.BOX_PER_RUN || 900);
const pair = (s, sep) => { const [a, b] = String(s || '').split(sep).map(Number); return [a || 0, b || 0]; };

function teamBox(stats, kind) {
  const v = Object.fromEntries((stats || []).map((x) => [x.name, x.displayValue]));
  if (kind === 'football') {
    const [, passAtt] = pair(v.completionAttempts, '/');
    const [sacks] = pair(v.sacksYardsLost, '-');
    const plays = Number(v.totalOffensivePlays) || (Number(v.rushingAttempts) || 0) + passAtt + sacks;
    const [t3m, t3a] = pair(v.thirdDownEff, '-');
    if (!plays || v.totalYards == null) return null;
    return [plays, Number(v.totalYards) || 0, Number(v.turnovers) || 0, t3m, t3a];       // plays, yards, TO, 3rd made, 3rd att
  }
  const [fgm, fga] = pair(v['fieldGoalsMade-fieldGoalsAttempted'], '-');
  const [tpm, tpa] = pair(v['threePointFieldGoalsMade-threePointFieldGoalsAttempted'], '-');
  const [ftm, fta] = pair(v['freeThrowsMade-freeThrowsAttempted'], '-');
  if (!fga) return null;
  const tov = Number(v.totalTurnovers ?? v.turnovers) || 0;
  return [fgm, fga, tpm, tpa, ftm, fta, Number(v.offensiveRebounds) || 0, tov];          // basketball shooting/possession inputs
}

function playerBox(group, kind) {
  const out = [];
  if (kind === 'basketball') {
    const st = group.statistics?.[0];
    if (!st) return out;
    const k = Object.fromEntries((st.keys || []).map((x, i) => [x, i]));
    for (const a of st.athletes || []) {
      if (a.didNotPlay || !a.stats?.length) continue;
      const g = (key) => a.stats[k[key]];
      const min = Number(g('minutes')) || 0;
      if (min < 3) continue;
      const [fgm, fga] = pair(g('fieldGoalsMade-fieldGoalsAttempted'), '-'), [ftm, fta] = pair(g('freeThrowsMade-freeThrowsAttempted'), '-');
      const n = (key) => Number(g(key)) || 0;
      // Hollinger Game Score
      const gmsc = n('points') + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * n('offensiveRebounds') + 0.3 * n('defensiveRebounds') +
        n('steals') + 0.7 * n('assists') + 0.7 * n('blocks') - 0.4 * n('fouls') - n('turnovers');
      out.push([a.athlete.id, a.athlete.displayName, a.athlete.position?.abbreviation || '', min, +gmsc.toFixed(1)]);
    }
    return out;
  }
  // football: passers (att), top rushers (carries), top receivers (yards) — enough to know who started at QB
  for (const st of group.statistics || []) {
    const k = Object.fromEntries((st.keys || []).map((x, i) => [x, i]));
    const rows = (st.athletes || []).map((a) => ({ id: a.athlete.id, n: a.athlete.displayName, s: a.stats || [] }));
    if (st.name === 'passing') rows.forEach((r) => out.push([r.id, r.n, 'QB', pair(r.s[k['completions/passingAttempts']], '/')[1]]));
    if (st.name === 'rushing') rows.slice(0, 2).forEach((r) => out.push([r.id, r.n, 'RUSH', Number(r.s[k.rushingAttempts]) || 0]));
    if (st.name === 'receiving') rows.slice(0, 3).forEach((r) => out.push([r.id, r.n, 'REC', Number(r.s[k.receivingYards]) || 0]));
  }
  return out;
}

async function attachBox(key, games, cache, linesCache) {
  const L = LEAGUES[key];
  if (!L.box) return null;
  const ck = (g) => `${key}:${g.id}`;
  const todo = games.filter((g) => !(ck(g) in cache)).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, BOX_PER_RUN);
  await pool(todo, 10, async (g) => {
    try {
      const { json } = await getJSON(`${ESPN}${L.path}/summary?event=${g.id}`);
      const side = (tid) => (tid === g.home.id ? 'h' : tid === g.away.id ? 'a' : null);
      const rec = { t: {}, p: {} };
      for (const t of json.boxscore?.teams || []) { const s = side(t.team?.id); if (s) rec.t[s] = teamBox(t.statistics, L.box); }
      for (const grp of json.boxscore?.players || []) { const s = side(grp.team?.id); if (s) rec.p[s] = playerBox(grp, L.box); }
      cache[ck(g)] = rec;
      if (!(ck(g) in linesCache)) {
        const line = (json.pickcenter || []).map((pc) => parseLine(pc, g.home, g.away, !!L.noSpread)).find(Boolean);
        linesCache[ck(g)] = line ? [line.spread ?? null, line.total ?? null] : 0;
      }
    } catch { /* retry next run */ }
  });
  let n = 0;
  for (const g of games) {
    const c = cache[ck(g)];
    if (c && c.t.h && c.t.a) { g.box = c.t; g.players = c.p; n++; }
  }
  return { fetched: todo.length, withBox: n, remaining: games.filter((g) => !(ck(g) in cache)).length };
}

// ---------- injuries (ESPN keeps live reports for NFL and NBA) ----------
async function updateInjuries() {
  const out = { updated: new Date().toISOString(), leagues: {} };
  for (const [key, L] of Object.entries(LEAGUES)) {
    if (!L.injuries) continue;
    try {
      const { json } = await getJSON(`${ESPN}${L.path}/injuries`);
      const teams = {};
      let n = 0;
      for (const t of json.injuries || []) {
        teams[t.id] = (t.injuries || []).map((i) => {
          const a = i.athlete || {};
          const href = (a.links || []).map((l) => l.href).find((h) => /\/id\/\d+/.test(h || '')) || '';
          n++;
          return { id: a.id || (href.match(/\/id\/(\d+)/) || [])[1] || null, n: a.displayName, pos: a.position?.abbreviation || '',
            st: i.status, c: i.shortComment || '', d: i.date };
        });
      }
      out.leagues[key] = teams;
      console.log(`injuries ${key}: ${n} players on ${Object.keys(teams).length} teams`);
      if (key === 'nba') {
        const names = Object.fromEntries((json.injuries || []).map((t) => [t.displayName, t.id]));
        await mergeNbaOfficial(teams, names, out).catch((e) => console.warn('NBA official report failed:', e.message));
      }
    } catch (e) { console.warn(`injuries ${key} failed: ${e.message}`); }
  }
  // only rewrite when something other than the timestamp changed (keeps the 15-minute job quiet)
  const path = join(DATA_DIR, 'injuries.json'), prev = await readJSON(path, null);
  const strip = (o) => JSON.stringify({ ...o, updated: null, official: o?.official ? { ...o.official, checked: null } : null });
  if (prev && strip(prev) === strip(out)) { console.log('injuries unchanged'); return false; }
  await writeFile(path, JSON.stringify(out));
  return true;
}

// Official NBA report overrides ESPN's status for every player it lists.
const normN = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
async function mergeNbaOfficial(teams, nameToId, out) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const ratings = await readJSON(join(DATA_DIR, 'ratings.json'), { leagues: {} });
  for (const [id, t] of Object.entries(ratings.leagues?.nba?.teams || {})) nameToId[t.name] = nameToId[t.name] || id;
  const rep = await loadNbaOfficialInjuries(seasonYear(), getDocument);
  let matched = 0, added = 0;
  const notSubmitted = new Set();
  for (const r of rep.rows) {
    const tid = nameToId[r.team];
    if (!tid) continue;
    if (r.notSubmitted) { notSubmitted.add(tid); continue; }
    const list = teams[tid] || (teams[tid] = []);
    const hit = list.find((x) => normN(x.n) === normN(r.name));
    if (hit) { hit.st = r.status; hit.src = 'nba'; hit.reason = r.reason; matched++; }
    else { list.push({ id: null, n: r.name, pos: '', st: r.status, c: '', reason: r.reason, src: 'nba' }); added++; }
  }
  out.official = { published: rep.published, url: rep.url, checked: new Date().toISOString(), notSubmitted: [...notSubmitted] };
  console.log(`NBA official report ${rep.published}: ${rep.rows.length} rows, ${matched} matched ESPN entries, ${added} added, ${notSubmitted.size} teams not yet submitted`);
}

// ---------- head-to-head history for upcoming games ----------
let RESULTS = {};          // this season's finals by league (from updateRatings)
let NFL_GAMES_TEXT = null; // nflverse schedule (all seasons, with lines)
const H2H = { nba: { past: 4, types: [2, 3], endYear: true, days: 7 }, nhl: { past: 4, types: [2, 3], endYear: true, days: 7 },
  ncaab: { past: 3, types: [2, 3], endYear: true, days: 3 }, ncaaf: { past: 4, types: [2, 3], endYear: false, days: 8 }, epl: { past: 3, types: [null], endYear: false, days: 8 } };
const NFLV_TO_ESPN = { LA: 'LAR', STL: 'LAR', WAS: 'WSH', OAK: 'LV', SD: 'LAC' };

async function teamSeason(key, teamId, season, type, cache) {
  const ck = `${key}:${teamId}:${season}:${type ?? ''}`;
  if (ck in cache) return cache[ck];
  const { json } = await getJSON(`${ESPN}${LEAGUES[key].path}/teams/${teamId}/schedule?season=${season}${type ? `&seasontype=${type}` : ''}`);
  const sc = (x) => (x.score && typeof x.score === 'object' ? Number(x.score.value ?? x.score.displayValue) : Number(x.score));
  const games = (json.events || []).map((ev) => {
    const c = ev.competitions?.[0];
    if (!c || new Date(ev.date) > new Date()) return null;
    const H = c.competitors?.find((x) => x.homeAway === 'home'), A = c.competitors?.find((x) => x.homeAway === 'away');
    if (!H || !A) return null;
    const g = { id: ev.id, d: ev.date, hid: H.team.id, aid: A.team.id, h: H.team.abbreviation, a: A.team.abbreviation, hs: sc(H), as: sc(A),
      po: ev.seasonType?.type === 3 ? 1 : 0, n: c.neutralSite ? 1 : 0 };
    return Number.isFinite(g.hs) && Number.isFinite(g.as) && (g.hs || g.as) ? g : null;
  }).filter(Boolean);
  cache[ck] = games;
  return games;
}

function nflHistory(homeAbbr, awayAbbr, fromSeason) {
  if (!NFL_GAMES_TEXT) return [];
  const rows = parseCSV(NFL_GAMES_TEXT), h = rows.shift(), ix = Object.fromEntries(h.map((x, i) => [x, i]));
  const ab = (c) => NFLV_TO_ESPN[c] || c;
  return rows.filter((r) => Number(r[ix.season]) >= fromSeason && r[ix.home_score] !== '' && r[ix.home_score] != null)
    .filter((r) => { const x = ab(r[ix.home_team]), y = ab(r[ix.away_team]); return (x === homeAbbr && y === awayAbbr) || (x === awayAbbr && y === homeAbbr); })
    .map((r) => ({ d: `${r[ix.gameday]}T${r[ix.gametime] || '13:00'}:00-05:00`, h: ab(r[ix.home_team]), a: ab(r[ix.away_team]), hs: +r[ix.home_score], as: +r[ix.away_score],
      po: r[ix.game_type] !== 'REG' ? 1 : 0, n: r[ix.location] === 'Neutral' ? 1 : 0,
      sp: r[ix.spread_line] !== '' ? -Number(r[ix.spread_line]) : null, tot: r[ix.total_line] !== '' ? Number(r[ix.total_line]) : null }));
}

async function updateH2H() {
  const cachePath = join(CACHE_DIR, 'sched-cache.json');
  const cache = await readJSON(cachePath, {});
  const out = { updated: new Date().toISOString(), games: {} };
  for (const key of ['nfl', ...Object.keys(H2H)]) {
    const L = LEAGUES[key], cfg = H2H[key] || { days: 8 };
    try {
      const days = Array.from({ length: cfg.days }, (_, i) => new Date(Date.now() + i * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
      const pages = await pool(days, 4, async (d) => { try { return (await getJSON(`${ESPN}${L.path}/scoreboard?dates=${d}&limit=400${L.groups ? `&groups=${L.groups}` : ''}`)).json.events || []; } catch { return []; } });
      const seen = new Set(), upcoming = [];
      for (const ev of pages.flat()) {
        const c = ev.competitions?.[0];
        if (!c || seen.has(ev.id) || c.status?.type?.state !== 'pre') continue;
        seen.add(ev.id);
        const H = c.competitors.find((x) => x.homeAway === 'home'), A = c.competitors.find((x) => x.homeAway === 'away');
        if (H && A) upcoming.push({ id: ev.id, hid: H.team.id, aid: A.team.id, h: H.team.abbreviation, a: A.team.abbreviation });
      }
      const cur = (RESULTS[key] || []).map((g) => ({ d: g.date, hid: g.home.id, aid: g.away.id, h: g.home.abbr, a: g.away.abbr, hs: g.home.score, as: g.away.score,
        po: 0, n: g.neutral ? 1 : 0, sp: g.line?.spread ?? null, tot: g.line?.total ?? null }));
      let fetched = 0;
      for (const u of upcoming) {
        let past = [];
        if (key === 'nfl') past = nflHistory(u.h, u.a, seasonYear() - 5).filter((m) => new Date(m.d) < new Date(seasonYear(), 6, 1));
        else {
          const curYear = cfg.endYear ? seasonYear() + 1 : seasonYear();
          for (let s = curYear - cfg.past; s < curYear; s++) for (const t of cfg.types) {
            const ck = `${key}:${u.hid}:${s}:${t ?? ''}`;
            if (!(ck in cache)) fetched++;
            try { past = past.concat(await teamSeason(key, u.hid, s, t, cache)); } catch { /* season unavailable */ }
          }
          past = past.filter((m) => (m.hid === u.hid && m.aid === u.aid) || (m.hid === u.aid && m.aid === u.hid));
        }
        const now = cur.filter((m) => (m.hid === u.hid && m.aid === u.aid) || (m.hid === u.aid && m.aid === u.hid));
        const all = [...past, ...now].map(({ hid, aid, id, ...m }) => m);
        const uniq = [...new Map(all.map((m) => [m.d.slice(0, 10) + m.h, m])).values()].sort((x, y) => new Date(y.d) - new Date(x.d)).slice(0, 12);
        out.games[u.id] = { league: key, h: u.h, a: u.a, m: uniq };
      }
      console.log(`h2h ${key}: ${upcoming.length} upcoming games, ${upcoming.filter((u) => out.games[u.id].m.length).length} with past meetings, ${fetched} schedules fetched`);
    } catch (e) { console.warn(`h2h ${key} failed: ${e.message}`); }
  }
  await writeFile(cachePath, JSON.stringify(cache));
  await writeFile(join(DATA_DIR, 'h2h.json'), JSON.stringify(out));
}

// ---------- extra sources: nflverse (NFL), CFBD (college football), Open-Meteo (weather) ----------
let NV = null;   // nflverse records by ESPN id, shared with the game-day file
async function attachSources(key, games, wxCache, geoCache) {
  if (key === 'nfl') {
    try {
      NV = await loadNflverse(seasonYear());
      NFL_GAMES_TEXT = NV.gamesText;
      let n = 0;
      for (const g of games) {
        const x = NV.get(String(g.id));
        if (!x) continue;
        if (x.adv) { g.adv = x.adv; n++; }
        g.qbStart = x.qb; g.qbStats = x.qbStats;
        g.wx = { wind: x.wind, temp: x.temp, indoor: x.roof === 'dome' || x.roof === 'closed' };
      }
      console.log(`nflverse: EPA for ${n}/${games.length} games`);
    } catch (e) { console.warn('nflverse failed:', e.message); }
  }
  if (key === 'ncaaf') {
    if (!process.env.CFBD_API_KEY) console.log('CFBD: no CFBD_API_KEY secret; college football uses ESPN box scores only');
    else try {
      const m = await loadCfbd(seasonYear(), process.env.CFBD_API_KEY.trim(), games);
      for (const g of games) { const x = m.get(g.id); if (x) g.adv = x.adv; }
      console.log(`CFBD: EPA for ${m.size}/${games.length} games`);
    } catch (e) { console.warn('CFBD failed:', e.message); }
  }
  if (key === 'nfl' || key === 'ncaaf') {
    // game-time weather for outdoor games that don't have it yet (Open-Meteo archive, grouped by venue)
    const need = new Map();
    for (const g of games) {
      const indoor = g.wx ? g.wx.indoor : g.venue?.indoor;
      if (indoor) { g.wx = { ...(g.wx || {}), indoor: true }; continue; }
      if (g.wx && g.wx.wind != null) continue;
      const c = wxCache[g.id];
      if (c) { g.wx = { ...(g.wx || {}), ...c, indoor: false }; continue; }
      if (!g.venue?.city) continue;
      const k = `${g.venue.city}|${g.venue.state}`;
      if (!need.has(k)) need.set(k, { venue: g.venue, games: [] });
      need.get(k).games.push(g);
    }
    let fetched = 0;
    for (const { venue, games: gs } of need.values()) {
      const coords = await geocode(venue, geoCache);
      const res = await gameWeather(coords, gs);
      for (const g of gs) if (res[g.id]) { wxCache[g.id] = res[g.id]; g.wx = { ...(g.wx || {}), ...res[g.id], indoor: false }; fetched++; }
    }
    const withWind = games.filter((g) => g.wx && g.wx.wind != null && !g.wx.indoor).length;
    console.log(`weather ${key}: ${fetched} games fetched from Open-Meteo (${need.size} venues), ${withWind} outdoor games with wind, ${games.filter((g) => g.wx?.indoor).length} indoor`);
  }
}

/** Upcoming football games: kickoff forecasts + nflverse projected starting QBs -> edge/data/gameday.json */
async function updateGameday(geoCache) {
  const out = { updated: new Date().toISOString(), weather: {}, starters: {} };
  for (const key of ['nfl', 'ncaaf']) {
    const L = LEAGUES[key];
    try {
      const days = Array.from({ length: 8 }, (_, i) => new Date(Date.now() + i * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
      const pages = await pool(days, 4, async (d) => { try { return (await getJSON(`${ESPN}${L.path}/scoreboard?dates=${d}&limit=300${L.groups ? `&groups=${L.groups}` : ''}`)).json.events || []; } catch { return []; } });
      const seen = new Set(), events = pages.flat().filter((e) => !seen.has(e.id) && seen.add(e.id));
      const up = [];
      for (const ev of events) {
        const c = ev.competitions?.[0];
        if (!c || c.status?.type?.state !== 'pre') continue;
        if (new Date(ev.date) - Date.now() > 8 * 864e5) continue;
        const v = c.venue || {}, nv = key === 'nfl' && NV ? NV.get(String(ev.id)) : null;
        if (nv) out.starters[ev.id] = { h: nv.qb.h.n, a: nv.qb.a.n };
        const indoor = nv ? nv.roof === 'dome' || nv.roof === 'closed' : v.indoor === true;
        if (indoor) { out.weather[ev.id] = { indoor: true, venue: v.fullName }; continue; }
        up.push({ id: ev.id, date: ev.date, venue: { city: v.address?.city, state: v.address?.state, name: v.fullName } });
      }
      const byVenue = new Map();
      for (const g of up) { const k = `${g.venue.city}|${g.venue.state}`; if (!byVenue.has(k)) byVenue.set(k, []); byVenue.get(k).push(g); }
      let n = 0;
      for (const gs of byVenue.values()) {
        const coords = await geocode(gs[0].venue, geoCache);
        const res = await gameWeather(coords, gs);
        for (const g of gs) if (res[g.id]) { out.weather[g.id] = { ...res[g.id], indoor: false, venue: g.venue.name, city: g.venue.city }; n++; }
      }
      console.log(`gameday ${key}: ${events.length} games in the next 8 days, forecasts for ${n} outdoor games${key === 'nfl' ? `, ${Object.keys(out.starters).length} projected QB matchups` : ''}`);
    } catch (e) { console.warn(`gameday ${key} failed: ${e.message}`); }
  }
  await writeFile(join(DATA_DIR, 'gameday.json'), JSON.stringify(out));
}

async function updateRatings() {
  const cachePath = join(DATA_DIR, 'lines-cache.json');
  const cache = await readJSON(cachePath, {});
  await mkdir(CACHE_DIR, { recursive: true });
  const boxPath = join(CACHE_DIR, 'box-cache.json');
  const boxCache = await readJSON(boxPath, {});
  const wxPath = join(CACHE_DIR, 'weather-cache.json'), geoPath = join(CACHE_DIR, 'geo-cache.json');
  const wxCache = await readJSON(wxPath, {}), geoCache = await readJSON(geoPath, {});
  const out = { updated: new Date().toISOString(), season: seasonYear(), leagues: {} };
  const prev = await readJSON(join(DATA_DIR, 'ratings.json'), { leagues: {} });
  for (const key of Object.keys(LEAGUES)) {
    try {
      const t0 = Date.now();
      const games = await fetchResults(key);
      if (!games.length) { console.log(`ratings ${key}: no games this season yet`); continue; }
      const br = await attachBox(key, games, boxCache, cache);
      if (br) console.log(`box ${key}: fetched ${br.fetched}, ${br.withBox}/${games.length} games have box scores, ${br.remaining} still to fetch`);
      await attachSources(key, games, wxCache, geoCache);
      const lr = await attachLines(key, games, cache);
      console.log(`lines ${key}: looked up ${lr.fetched}, found ${lr.found}, ${lr.remaining} still to fetch`);
      RESULTS[key] = games;
      const L = buildLeague(games, LEAGUES[key]);
      out.leagues[key] = L;
      const m = L.model;
      console.log(`ratings ${key}: ${games.length} games (${games.filter((g) => g.line).length} with lines), ${Object.keys(L.teams).length} teams, ` +
        `backtest n=${m.n} SU ${m.su ? m.su.w + '/' + m.su.n : '-'} MAE ${m.mae} ATS ${m.ats ? `${m.ats.w}-${m.ats.l}-${m.ats.p}` : '-'} ` +
        `O/U ${m.ou ? `${m.ou.w}-${m.ou.l}-${m.ou.p}` : '-'} w=${m.weight ?? '-'} hl=${m.halfLife} λ=${m.lambda} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      console.log(`model ${key}: variant=${m.variant} ${JSON.stringify(m.variantRmse)} absence=${JSON.stringify(m.absence)} wind=${JSON.stringify(m.wind)} ctx=${JSON.stringify(m.context)} strongATS=${m.atsStrong ? m.atsStrong.w + '-' + m.atsStrong.l : '-'}`);
    } catch (e) {
      console.warn(`ratings ${key} failed: ${e.message}`);
      if (prev.leagues[key]) out.leagues[key] = prev.leagues[key]; // keep last good
    }
  }
  await writeFile(cachePath, JSON.stringify(cache));
  await writeFile(boxPath, JSON.stringify(boxCache));
  await writeFile(wxPath, JSON.stringify(wxCache));
  await updateGameday(geoCache).catch((e) => console.warn('gameday:', e.message));
  await updateH2H().catch((e) => console.warn('h2h:', e.message));
  await writeFile(geoPath, JSON.stringify(geoCache));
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
  if (args.has('--injuries-only')) { await updateInjuries(); process.exit(0); }
  if (!args.has('--odds-only')) await updateInjuries().catch((e) => console.error('injuries:', e.message));
  if (!args.has('--odds-only')) await updateRatings().catch((e) => { failed = true; console.error('ratings:', e.message); });
  if (!args.has('--ratings-only')) await updateOdds().catch((e) => { failed = true; console.error('odds:', e.message); });
  process.exit(failed ? 1 : 0);
}
