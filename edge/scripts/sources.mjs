/**
 * Non-ESPN data sources for EdgeBoard.
 *   nflverse          NFL play-by-play EPA / success rate, starting QBs, roof + weather   (free, no key)
 *   Open-Meteo        game-time wind / temperature / rain for outdoor football           (free, no key)
 *   CollegeFootballData  per-game EPA (PPA) and success rate for FBS                    (free key: CFBD_API_KEY)
 */
import { gunzipSync } from 'node:zlib';

const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download';

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function table(text) {
  const rows = parseCSV(text), head = rows.shift();
  const ix = Object.fromEntries(head.map((h, i) => [h, i]));
  return { rows, ix };
}

async function fetchBuf(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { redirect: 'follow' }); if (r.ok) return Buffer.from(await r.arrayBuffer()); } catch {}
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error('download failed: ' + url);
}

// ---------- nflverse ----------
/**
 * Returns Map(espnEventId -> { roof, wind, temp, qb: {h:{id,n}, a:{id,n}}, adv: {h:[plays, epa, succ], a:[...]},
 *                               qbStats: {h: {qbId: [dropbacks, epa]}, a: {...}}, final })
 * Upcoming games are included (no adv/qbStats) so their projected starters can be used.
 */
export async function loadNflverse(season, { gamesText, pbpBuf } = {}) {
  gamesText = gamesText || (await fetchBuf(`${NFLVERSE}/schedules/games.csv`)).toString('utf8');
  const G = table(gamesText);
  const out = new Map(), byGid = new Map();
  for (const r of G.rows) {
    const v = (k) => r[G.ix[k]];
    if (v('season') !== String(season) || !v('espn')) continue;
    const rec = {
      gid: v('game_id'), home: v('home_team'), away: v('away_team'), roof: v('roof') || null,
      wind: v('wind') !== '' && v('wind') != null ? Number(v('wind')) : null, temp: v('temp') !== '' && v('temp') != null ? Number(v('temp')) : null,
      qb: { h: { id: v('home_qb_id'), n: v('home_qb_name') }, a: { id: v('away_qb_id'), n: v('away_qb_name') } },
      final: v('home_score') !== '', adv: null, qbStats: null,
    };
    out.set(v('espn'), rec); byGid.set(rec.gid, rec);
  }
  try {
    pbpBuf = pbpBuf || await fetchBuf(`${NFLVERSE}/pbp/play_by_play_${season}.csv.gz`);
    const P = table(gunzipSync(pbpBuf).toString('utf8'));
    const ix = P.ix;
    for (const r of P.rows) {
      const type = r[ix.play_type];
      if (type !== 'pass' && type !== 'run') continue;
      const epa = r[ix.epa];
      if (epa === '' || epa === 'NA') continue;
      const rec = byGid.get(r[ix.game_id]);
      if (!rec) continue;
      const side = r[ix.posteam] === rec.home ? 'h' : r[ix.posteam] === rec.away ? 'a' : null;
      if (!side) continue;
      rec.adv = rec.adv || { h: [0, 0, 0], a: [0, 0, 0] };
      const t = rec.adv[side];
      t[0]++; t[1] += Number(epa); t[2] += r[ix.success] === '1' ? 1 : 0;
      if (r[ix.qb_dropback] === '1') {
        const qid = r[ix.passer_player_id] || r[ix.id];
        if (qid && qid !== 'NA') {
          rec.qbStats = rec.qbStats || { h: {}, a: {} };
          const q = rec.qbStats[side][qid] || (rec.qbStats[side][qid] = [0, 0]);
          q[0]++; q[1] += Number(r[ix.qb_epa] || epa);
        }
      }
    }
  } catch (e) { console.warn('nflverse pbp:', e.message); }
  out.gamesText = gamesText;
  return out;
}

// ---------- Open-Meteo weather ----------
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };

const throttle = (() => { let next = 0; return async (ms = 150) => { const now = Date.now(), wait = Math.max(0, next - now); next = Math.max(now, next) + ms; if (wait) await new Promise((r) => setTimeout(r, wait)); }; })();
// Commercial use requires Open-Meteo's paid API: same syntax, customer-* hosts, plus &apikey=.
const OM_KEY = (process.env.OPEN_METEO_API_KEY || '').trim();
const om = (url) => (OM_KEY ? url.replace('://api.', '://customer-api.').replace('://archive-api.', '://customer-archive-api.').replace('://geocoding-api.', '://customer-geocoding-api.') + `&apikey=${encodeURIComponent(OM_KEY)}` : url);
async function getJ(url) {
  url = /open-meteo\.com/.test(url) ? om(url) : url;
  for (let i = 0; i < 3; i++) {
    await throttle();
    try { const r = await fetch(url); if (r.ok) return await r.json(); if (r.status === 400) return null; } catch {}
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
  return null;
}

/** venue {city, state} -> {lat, lon}; cached by "city|state". */
export async function geocode(venue, cache) {
  const key = `${venue.city}|${venue.state}`;
  if (key in cache) return cache[key];
  if (!venue.city) return (cache[key] = null);
  const j = await getJ(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(venue.city)}&count=10&countryCode=US&language=en`);
  const want = STATES[venue.state] || venue.state;
  const hit = (j?.results || []).find((x) => !want || x.admin1 === want) || (j?.results || [])[0];
  return (cache[key] = hit ? { lat: +hit.latitude.toFixed(3), lon: +hit.longitude.toFixed(3) } : null);
}

const HOURLY = 'temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m';
function summarize(j, kickoffIso) {
  const h = j?.hourly;
  if (!h?.time) return null;
  const k = new Date(kickoffIso).getTime();
  const idx = h.time.map((t, i) => [new Date(t + 'Z').getTime(), i]).filter(([t]) => t >= k - 1800e3 && t <= k + 3 * 3600e3).map(([, i]) => i);
  if (!idx.length) return null;
  const m = (arr) => arr && idx.map((i) => arr[i]).filter((x) => x != null);
  const avg = (a) => (a && a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const wind = avg(m(h.wind_speed_10m)), gust = m(h.wind_gusts_10m), temp = avg(m(h.temperature_2m)), pr = m(h.precipitation);
  return { wind: wind != null ? +wind.toFixed(1) : null, gust: gust && gust.length ? Math.max(...gust) : null, temp: temp != null ? Math.round(temp) : null,
    precip: pr ? +pr.reduce((s, x) => s + x, 0).toFixed(2) : null };
}

/** Weather during the game window (kickoff to +3h) for past or upcoming games at one location. */
export async function gameWeather(coords, games) {
  if (!coords || !games.length) return {};
  const days = games.map((g) => g.date.slice(0, 10)).sort();
  const start = days[0], end = days.at(-1);
  const old = (Date.now() - new Date(end + 'T00:00:00Z')) / 864e5 > 6;
  const base = old ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const j = await getJ(`${base}?latitude=${coords.lat}&longitude=${coords.lon}&hourly=${HOURLY}&wind_speed_unit=mph&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=GMT&start_date=${start}&end_date=${end}`);
  const out = {};
  for (const g of games) { const s = summarize(j, g.date); if (s) out[g.id] = s; }
  return out;
}

// ---------- CollegeFootballData ----------
/** Map(espnId -> {adv: {h:[plays, epa, succ], a:[...]}}) from CFBD advanced game stats. ESPN and CFBD share game ids. */
export async function loadCfbd(season, key, games) {
  const out = new Map();
  if (!key) return out;
  const byId = new Map(games.map((g) => [String(g.id), g]));
  for (const st of ['regular', 'postseason']) {
    const r = await fetch(`https://api.collegefootballdata.com/stats/game/advanced?year=${season}&seasonType=${st}&excludeGarbageTime=true`, { headers: { Authorization: `Bearer ${key}`, accept: 'application/json' } });
    if (!r.ok) throw new Error(`CFBD ${r.status}: ${(await r.text()).slice(0, 200)}`);
    for (const x of await r.json()) {
      const g = byId.get(String(x.gameId));
      if (!g || !x.offense) continue;
      const nm = String(x.team || '').toLowerCase();
      const side = g.home.name.toLowerCase().startsWith(nm) ? 'h' : g.away.name.toLowerCase().startsWith(nm) ? 'a' : null;
      if (!side) continue;
      const o = x.offense, plays = Number(o.plays) || 0;
      if (!plays) continue;
      const rec = out.get(g.id) || { adv: {} };
      rec.adv[side] = [plays, (Number(o.ppa) || 0) * plays, (Number(o.successRate) || 0) * plays];
      out.set(g.id, rec);
    }
  }
  for (const [id, rec] of out) if (!rec.adv.h || !rec.adv.a) out.delete(id);
  return out;
}

// ---------- NBA official injury report (PDF, published every 15 minutes on game days) ----------
const NBA_INJ_INDEX = (season) => `https://official.nba.com/nba-injury-report-${season}-${String(season + 1).slice(2)}-season/`;

/** "Porter Jr., Michael" -> "Michael Porter Jr." */
export function flipName(s) {
  const i = s.indexOf(',');
  return i < 0 ? s.trim() : `${s.slice(i + 1).trim()} ${s.slice(0, i).trim()}`.trim();
}

/**
 * Parse positioned text items [[x, y, str], ...] (one page, y grows upward) into report rows.
 * Columns (by x): date <110, time <195, matchup <260, team <420, player <580, status <660, reason.
 * Team/matchup/date only appear on a team's first row, so they carry forward.
 */
export function parseInjuryItems(items, carry = {}) {
  const col = (x) => (x < 110 ? 'date' : x < 195 ? 'time' : x < 260 ? 'matchup' : x < 420 ? 'team' : x < 580 ? 'player' : x < 660 ? 'status' : 'reason');
  const body = items.filter(([, y, s]) => y > 60 && y < 470 && s.trim());
  // group into lines by y (±2)
  const lines = [];
  for (const it of body.slice().sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    const L = lines.find((l) => Math.abs(l.y - it[1]) <= 2);
    if (L) L.items.push(it); else lines.push({ y: it[1], items: [it] });
  }
  const rows = [];
  let cur = { ...carry };
  const join = (its, c) => its.filter((i) => col(i[0]) === c).sort((a, b) => a[0] - b[0]).map((i) => i[2]).join(' ').trim();
  for (const L of lines) {
    const d = join(L.items, 'date'), m = join(L.items, 'matchup'), t = join(L.items, 'team'), p = join(L.items, 'player'), st = join(L.items, 'status');
    if (d) cur.date = d;
    if (m) cur.matchup = m;
    if (t) cur.team = t;
    if (/NOT YET SUBMITTED/i.test(p + ' ' + join(L.items, 'reason'))) { rows.push({ team: cur.team, matchup: cur.matchup, date: cur.date, notSubmitted: true }); continue; }
    if (p && st) rows.push({ team: cur.team, matchup: cur.matchup, date: cur.date, name: flipName(p), status: st, y: L.y, reasonParts: [] });
  }
  // reasons: every reason-column fragment goes to the nearest player row within 12 units
  for (const it of body.filter((i) => col(i[0]) === 'reason')) {
    let best = null;
    for (const r of rows) if (r.y != null && Math.abs(r.y - it[1]) <= 12 && (!best || Math.abs(r.y - it[1]) < Math.abs(best.y - it[1]))) best = r;
    if (best) best.reasonParts.push(it);
  }
  for (const r of rows) {
    if (r.reasonParts) {
      r.reason = r.reasonParts.sort((a, b) => b[1] - a[1] || a[0] - b[0]).map((i) => i[2]).join(' ').replace(/\s+/g, ' ').replace(/^Injury\/Illness - /, '').trim();
      delete r.reasonParts; delete r.y;
    }
  }
  return { rows, carry: cur };
}

/** Latest official report -> { url, published, rows: [{team, matchup, date, name, status, reason}] } */
export async function loadNbaOfficialInjuries(season, getDocument) {
  const ua = { 'user-agent': 'Mozilla/5.0 (EdgeBoard data refresh)' };
  const html = await (await fetch(NBA_INJ_INDEX(season), { headers: ua })).text();
  const links = [...new Set([...html.matchAll(/https?:[^"' ]+Injury-Report_(\d{4}-\d{2}-\d{2})_(\d{2})_?(\d{2})?(AM|PM)\.pdf/g)].map((m) => m[0]))];
  const stamp = (u) => {
    const m = u.match(/Injury-Report_(\d{4}-\d{2}-\d{2})_(\d{2})_?(\d{2})?(AM|PM)/);
    let h = Number(m[2]) % 12 + (m[4] === 'PM' ? 12 : 0);
    return `${m[1]}T${String(h).padStart(2, '0')}:${m[3] || '00'}`;
  };
  if (!links.length) throw new Error('no report links on index page');
  const url = links.sort((a, b) => stamp(a).localeCompare(stamp(b))).at(-1);
  const buf = new Uint8Array(await (await fetch(url, { headers: ua })).arrayBuffer());
  const doc = await getDocument({ data: buf, useSystemFonts: true }).promise;
  let carry = {}, rows = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const items = tc.items.filter((t) => t.str.trim()).map((t) => [Math.round(t.transform[4]), Math.round(t.transform[5]), t.str]);
    const res = parseInjuryItems(items, carry);
    rows = rows.concat(res.rows); carry = res.carry;
  }
  return { url, published: stamp(url) + ' ET', rows };
}
