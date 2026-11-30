#!/usr/bin/env node
/**
 * EdgeBoard Daily Brief.
 *  1. Loads today's games (ESPN) + the site's data files and runs the SAME model/insights code as the website.
 *  2. Logs every pick and lean before kickoff to edge/data/picklog.json, and grades earlier entries -> live public record.
 *  3. Writes the brief to edge/brief/ (latest page, dated archive page, archive index).
 *  4. Emails it through Buttondown when BUTTONDOWN_API_KEY is set (once per day).
 * Usage: node edge/scripts/newsletter.mjs [--no-send] [--date=YYYYMMDD]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const EDGE = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(EDGE, 'data'), BRIEF = join(EDGE, 'brief');
const SITE = (process.env.SITE_URL || 'https://kwill93.github.io/Kwill94.github.io/edge/').replace(/\/?$/, '/');
const args = process.argv.slice(2);
const NO_SEND = args.includes('--no-send');

// ---------- load the browser model code into Node ----------
globalThis.window = globalThis;
for (const f of ['model.js', 'shared.js', 'insights.js']) vm.runInThisContext(await readFile(join(EDGE, f), 'utf8'), { filename: f });
const M = globalThis.EdgeModel, S = globalThis.EdgeShared, INS = globalThis.EdgeInsights;
const L = M.LEAGUES;

const readJSON = async (p, d) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return d; } };
const etYmd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)).replace(/-/g, '');
const etTime = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const longDate = (ymd) => new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const half = (x) => Math.round(x * 2) / 2;
const sgn = (x) => (x > 0 ? '+' : '') + (Math.round(x * 10) / 10).toFixed(1);
const PRIORITY = ['nfl', 'nba', 'ncaaf', 'ncaab', 'nhl', 'epl', 'mlb'];

async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
  }
  return null;
}
async function scoreboard(league, ymd) {
  const j = await getJSON(S.scoreboardUrl(league, ymd));
  return ((j && j.events) || []).map((e) => S.normEvent(e, league)).filter(Boolean);
}

// ---------- pick log ----------
function logEntries(games, ymd) {
  const out = [], now = new Date().toISOString();
  for (const g of games) {
    if (g.state !== 'pre') continue;
    const a = g.a, base = { date: ymd, logged: now, start: g.date, eventId: g.id, league: g.league, matchup: `${g.away.abbr} @ ${g.home.abbr}` };
    if (a.best) {
      const b = a.best;
      out.push({ ...base, kind: 'pick', bet: { type: b.type, side: b.side, line: b.line, am: b.am, label: b.label, book: g.a.books.length ? b.book : null }, ev: +b.ev.toFixed(4), prob: +b.prob.toFixed(4), units: b.units });
    }
    // spread leans in the featured leagues (information only, tracked to keep the model honest)
    if (L[g.league].priority && a.mktSpread != null && a.source === 'ratings') {
      const x = a.projMargin + a.mktSpread;
      if (Math.abs(x) >= 1) {
        const side = x > 0 ? 'home' : 'away', line = side === 'home' ? half(a.mktSpread) : -half(a.mktSpread);
        out.push({ ...base, kind: 'lean', bet: { type: 'SPREAD', side, line, am: -110, label: `${g[side].abbr} ${M.fmtLine(line)}` }, edgePts: +Math.abs(x).toFixed(2) });
      }
    }
  }
  return out;
}

async function gradeLog(log) {
  const pending = log.entries.filter((e) => !e.result && e.date < todayYmd);
  const boards = new Map();
  for (const e of pending) {
    const k = `${e.league}:${e.date}`;
    if (!boards.has(k)) boards.set(k, await scoreboard(e.league, e.date));
    const g = boards.get(k).find((x) => x.id === e.eventId);
    if (!g) continue;
    if (g.state === 'post') {
      const r = M.gradePick({ type: e.bet.type, side: e.bet.side, line: e.bet.line }, g);
      if (r) { e.result = r; e.final = `${g.away.abbr} ${g.away.score} - ${g.home.abbr} ${g.home.score}`; }
    } else if (/postponed|canceled|cancelled/i.test(g.detail || '')) e.result = 'NA';
  }
}

function record(entries, kind) {
  const xs = entries.filter((e) => e.kind === kind && e.result && e.result !== 'NA');
  const w = xs.filter((e) => e.result === 'W').length, l = xs.filter((e) => e.result === 'L').length, p = xs.length - w - l;
  let units = 0, risked = 0;
  for (const e of xs) { const u = e.units || 1; risked += u; units += e.result === 'W' ? u * (M.amToDec(e.bet.am) - 1) : e.result === 'L' ? -u : 0; }
  return { w, l, p, n: xs.length, units: +units.toFixed(2), roi: risked ? +(units / risked).toFixed(4) : 0 };
}
const recTxt = (r) => `${r.w}-${r.l}${r.p ? '-' + r.p : ''}`;

// ---------- build the brief ----------
const todayYmd = (args.find((x) => x.startsWith('--date=')) || '').slice(7) || etYmd(Date.now());
const data = {};
for (const f of ['ratings', 'odds', 'injuries', 'gameday', 'h2h']) data[f] = await readJSON(join(DATA, `${f}.json`), null);

let games = [];
for (const lg of PRIORITY) games = games.concat(await scoreboard(lg, todayYmd));
games = games.filter((g) => etYmd(g.date) === todayYmd);
games.forEach((g) => S.analyzeGame(g, data, false));
const pre = games.filter((g) => g.state === 'pre').sort((x, y) => new Date(x.date) - new Date(y.date));
console.log(`brief ${todayYmd}: ${games.length} games today, ${pre.length} not started`);

const logPath = join(DATA, 'picklog.json');
const log = await readJSON(logPath, { started: todayYmd, entries: [], sent: {} });
await gradeLog(log);
log.entries = log.entries.filter((e) => !(e.date === todayYmd && !e.result)).concat(logEntries(pre, todayYmd));
const yday = log.entries.filter((e) => e.result && e.date === [...new Set(log.entries.filter((x) => x.result).map((x) => x.date))].sort().at(-1));
const recPicks = record(log.entries, 'pick'), recLeans = record(log.entries, 'lean');
const ydPicks = record(yday, 'pick'), ydLeans = record(yday, 'lean');

const picks = pre.filter((g) => g.a.best).sort((x, y) => y.a.best.ev - x.a.best.ev);
const leans = pre.filter((g) => L[g.league].priority && g.a.mktSpread != null && g.a.source === 'ratings' && !g.a.best)
  .map((g) => ({ g, x: g.a.projMargin + g.a.mktSpread })).filter((o) => Math.abs(o.x) >= 1).sort((p, q) => Math.abs(q.x) - Math.abs(p.x)).slice(0, 6);

// injury watch: biggest modeled losses + QB changes
const injuries = [];
for (const g of pre) for (const [t, side] of [[g.home, g.a.injuries?.home], [g.away, g.a.injuries?.away]]) {
  if (!side) continue;
  if (side.qbChange) injuries.push({ g, t, pts: side.qbChange.pts, text: `${side.qbChange.listed} listed to start at QB instead of ${side.qbChange.usual}` });
  for (const x of side.list.filter((i) => i.pts >= 1 && !(side.qbChange && i.note === 'starting QB'))) injuries.push({ g, t, pts: x.pts, text: `${x.n} ${x.st}${x.reason ? ` (${x.reason})` : ''}` });
}
injuries.sort((x, y) => y.pts - x.pts);
const weather = pre.filter((g) => g.a.weather && !g.a.weather.indoor && (g.a.weather.wind >= 15 || g.a.weather.precip >= 0.1));

const leanTxt = (g) => (g.a.best ? `PICK ${g.a.best.label}${g.a.best.book && g.a.books.length ? ` @ ${g.a.best.book}` : ''}` : INS.lean(g, g.a));
const lineTxt = (g) => {
  const a = g.a, sp = a.mktSpread != null ? half(a.mktSpread) : null;
  const fav = sp != null ? (sp <= 0 ? g.home : g.away) : null;
  return [fav ? `${fav.abbr} ${M.fmtLine(-Math.abs(sp))}` : null, a.mktTotal != null ? `O/U ${half(a.mktTotal)}` : null].filter(Boolean).join(', ') || 'no line yet';
};
const projTxt = (g) => `${(g.a.projMargin >= 0 ? g.home : g.away).abbr} by ${Math.abs(g.a.projMargin).toFixed(1)}`;
const slate = PRIORITY.map((lg) => ({ lg, gs: pre.filter((g) => g.league === lg) })).filter((x) => x.gs.length);
const SLATE_CAP = 12;

const subject = `EdgeBoard Daily Brief: ${longDate(todayYmd).replace(/, \d{4}$/, '')}` + (picks.length ? ` · ${picks.length} pick${picks.length > 1 ? 's' : ''}` : '');

// ---------- markdown (email) ----------
function markdown() {
  const o = [];
  o.push(`**${longDate(todayYmd)}** · ${pre.length} games on the board${picks.length ? ` · ${picks.length} model pick${picks.length > 1 ? 's' : ''}` : ' · no bets clear our +2% EV bar'}`, '');
  o.push('## Model picks');
  if (picks.length) picks.forEach((g) => { const b = g.a.best; o.push(`- **${b.label}**${b.book && g.a.books.length ? ` at ${b.book}` : ''}: ${g.away.abbr} @ ${g.home.abbr}, ${etTime(g.date)} ET. Hits ${M.pct(b.prob, 1)} vs ${M.pct(b.breakeven, 1)} breakeven, EV +${M.pct(b.ev, 1)}, ${b.units}u ${'★'.repeat(b.stars)}`); });
  else o.push('No bets clear the +2% expected-value bar this morning. Lines move, so check the site before games.');
  o.push('', '## Biggest leans (information, not bets)');
  if (leans.length) leans.forEach(({ g }) => o.push(`- ${L[g.league].name} · ${g.away.abbr} @ ${g.home.abbr} (${etTime(g.date)} ET): **${INS.lean(g, g.a)}**. Projection ${projTxt(g)} vs line ${lineTxt(g)}.`));
  else o.push('No leans of a point or more in the featured leagues today.');
  if (injuries.length) { o.push('', '## Injury watch'); injuries.slice(0, 8).forEach((x) => o.push(`- **${x.t.abbr}** (${x.g.away.abbr} @ ${x.g.home.abbr}): ${x.text}, model impact −${x.pts.toFixed(1)} pts`)); }
  if (weather.length) { o.push('', '## Weather watch'); weather.forEach((g) => { const w = g.a.weather; o.push(`- ${g.away.abbr} @ ${g.home.abbr}${w.city ? ` (${w.city})` : ''}: ${Math.round(w.wind)} mph wind${w.gust ? `, gusts ${Math.round(w.gust)}` : ''}${w.precip ? `, ${w.precip}" rain` : ''}${w.temp != null ? `, ${w.temp}°F` : ''}`); }); }
  o.push('', "## Today's slate");
  for (const { lg, gs } of slate) {
    o.push('', `**${L[lg].name}**`);
    gs.slice(0, SLATE_CAP).forEach((g) => o.push(`- ${etTime(g.date)} · ${g.away.abbr} @ ${g.home.abbr} · ${lineTxt(g)} · model ${projTxt(g)} · ${leanTxt(g)}`));
    if (gs.length > SLATE_CAP) o.push(`- …and ${gs.length - SLATE_CAP} more on the site`);
  }
  o.push('', '## Track record (logged before kickoff, graded automatically)');
  if (ydPicks.n + ydLeans.n) o.push(`- Last graded day: picks ${recTxt(ydPicks)}, leans ${recTxt(ydLeans)} against the spread`);
  o.push(`- Since ${longDate(log.started)}: picks ${recTxt(recPicks)} (${recPicks.units >= 0 ? '+' : ''}${recPicks.units}u, ROI ${M.pct(recPicks.roi, 1)}), leans ${recTxt(recLeans)} ATS`);
  o.push('', `[Open today's board](${SITE}) · [Model record](${SITE}#model) · [How it works](${SITE}#method)`, '',
    '_EdgeBoard is research, not betting advice, and never takes bets. 21+. Gambling problem? Call 1-800-GAMBLER._');
  return o.join('\n');
}

// ---------- HTML (site) ----------
function html(archive) {
  const li = (s) => `<li>${s}</li>`;
  const sec = (title, body) => `<section class="card brief-sec"><h2>${esc(title)}</h2>${body}</section>`;
  const pickHtml = picks.length ? `<ul>${picks.map((g) => { const b = g.a.best; return li(`<b class="gold">${esc(b.label)}</b>${b.book && g.a.books.length ? ` at ${esc(b.book)}` : ''}: ${esc(g.away.abbr)} @ ${esc(g.home.abbr)}, ${etTime(g.date)} ET. Hits ${M.pct(b.prob, 1)} vs ${M.pct(b.breakeven, 1)} breakeven, EV <b class="up">+${M.pct(b.ev, 1)}</b>, ${b.units}u <span class="gold">${'★'.repeat(b.stars)}</span>`); }).join('')}</ul>`
    : '<p class="muted">No bets clear the +2% expected-value bar this morning. Lines move, so check the board before games.</p>';
  const leanHtml = leans.length ? `<ul>${leans.map(({ g }) => li(`${L[g.league].name} · ${esc(g.away.abbr)} @ ${esc(g.home.abbr)} (${etTime(g.date)} ET): <b>${esc(INS.lean(g, g.a))}</b>. Projection ${esc(projTxt(g))} vs line ${esc(lineTxt(g))}.`)).join('')}</ul>` : '<p class="muted">No leans of a point or more in the featured leagues today.</p>';
  const injHtml = injuries.length ? sec('Injury watch', `<ul>${injuries.slice(0, 8).map((x) => li(`<b>${esc(x.t.abbr)}</b> (${esc(x.g.away.abbr)} @ ${esc(x.g.home.abbr)}): ${esc(x.text)}, model impact <span class="down">−${x.pts.toFixed(1)} pts</span>`)).join('')}</ul>`) : '';
  const wxHtml = weather.length ? sec('Weather watch', `<ul>${weather.map((g) => { const w = g.a.weather; return li(`${esc(g.away.abbr)} @ ${esc(g.home.abbr)}${w.city ? ` (${esc(w.city)})` : ''}: ${Math.round(w.wind)} mph wind${w.gust ? `, gusts ${Math.round(w.gust)}` : ''}${w.precip ? `, ${w.precip}" rain` : ''}${w.temp != null ? `, ${w.temp}°F` : ''}`); }).join('')}</ul>`) : '';
  const slateHtml = slate.map(({ lg, gs }) => `<h3>${L[lg].name}</h3><table class="brief-table"><thead><tr><th>Time (ET)</th><th>Game</th><th>Line</th><th>Model</th><th>Call</th></tr></thead><tbody>${gs.slice(0, SLATE_CAP).map((g) => `<tr><td>${etTime(g.date)}</td><td>${esc(g.away.abbr)} @ ${esc(g.home.abbr)}</td><td>${esc(lineTxt(g))}</td><td>${esc(projTxt(g))}</td><td class="${g.a.best ? 'gold' : ''}">${esc(leanTxt(g))}</td></tr>`).join('')}</tbody></table>${gs.length > SLATE_CAP ? `<p class="muted small">…and ${gs.length - SLATE_CAP} more on the <a href="../">board</a>.</p>` : ''}`).join('');
  const recHtml = `<ul>${ydPicks.n + ydLeans.n ? li(`Last graded day: picks ${recTxt(ydPicks)}, leans ${recTxt(ydLeans)} against the spread`) : ''}${li(`Since ${esc(longDate(log.started))}: picks <b>${recTxt(recPicks)}</b> (<span class="${recPicks.units >= 0 ? 'up' : 'down'}">${recPicks.units >= 0 ? '+' : ''}${recPicks.units}u</span>, ROI ${M.pct(recPicks.roi, 1)}), leans <b>${recTxt(recLeans)}</b> ATS`)}</ul><p class="muted small">Every pick and lean is logged before the game starts and graded automatically against the final score.</p>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(subject)}</title>
<meta property="og:title" content="${esc(subject)}" /><meta property="og:description" content="Model picks, leans, injuries and weather for ${esc(longDate(todayYmd))}." />
<link rel="stylesheet" href="../styles.css" /><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230b0f14'/%3E%3Cpath d='M16 4 28 16 16 28 4 16Z' fill='%2322d37f'/%3E%3C/svg%3E" />
</head><body>
<header class="site-header"><div class="brand"><a href="../" class="logo" style="text-decoration:none">◆</a><div><h1>EdgeBoard Daily Brief</h1><p class="tagline">${esc(longDate(todayYmd))} · ${pre.length} games on the board</p></div></div>
<div class="header-meta"><a class="btn btn-ghost" href="../">← Back to the board</a></div></header>
<main class="brief">
<div id="signupSlot"></div>
${sec('Model picks', pickHtml)}
${sec('Biggest leans (information, not bets)', leanHtml)}
${injHtml}${wxHtml}
${sec("Today's slate", slateHtml || '<p class="muted">No games today.</p>')}
${sec('Track record', recHtml)}
<section class="card brief-sec"><h2>Archive</h2><ul class="archive">${archive.slice(0, 30).map((d) => `<li><a href="${d}.html">${esc(longDate(d))}</a></li>`).join('')}</ul></section>
</main>
<footer class="site-footer"><p>EdgeBoard is research, not betting advice, and never takes bets. 21+. Gambling problem? Call <strong>1-800-GAMBLER</strong>.</p><p class="credits">Data: ESPN · nflverse · NBA.com · weather by <a href="https://open-meteo.com/">Open-Meteo.com</a> · <a href="../privacy.html">Privacy</a></p></footer>
<script src="../config.js"></script><script src="../signup.js"></script>
</body></html>`;
}

// ---------- write + send ----------
await mkdir(BRIEF, { recursive: true });
const archivePath = join(BRIEF, 'archive.json');
const archive = [...new Set([todayYmd, ...(await readJSON(archivePath, []))])].sort().reverse();
const page = html(archive);
await writeFile(join(BRIEF, `${todayYmd}.html`), page);
await writeFile(join(BRIEF, 'index.html'), page.replace(/href="(\d{8})\.html"/g, 'href="$1.html"'));
await writeFile(archivePath, JSON.stringify(archive));
const md = markdown();
await writeFile(join(BRIEF, `${todayYmd}.md`), `# ${subject}\n\n${md}\n`);
console.log(`brief: ${picks.length} picks, ${leans.length} leans, ${injuries.length} injury notes, ${weather.length} weather notes; logged ${log.entries.filter((e) => e.date === todayYmd).length} entries; record picks ${recTxt(recPicks)} leans ${recTxt(recLeans)}`);

log.sent = log.sent || {};
const key = (process.env.BUTTONDOWN_API_KEY || '').trim();
if (!key) console.log('email: BUTTONDOWN_API_KEY not set; brief published on the site only');
else if (NO_SEND) console.log('email: --no-send');
else if (log.sent[todayYmd]) console.log(`email: already sent today (${log.sent[todayYmd]})`);
else if (!pre.length) console.log('email: no games today, not sending');
else {
  const r = await fetch('https://api.buttondown.com/v1/emails', {
    method: 'POST',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json', 'X-Buttondown-Live-Dangerously': 'true' },
    body: JSON.stringify({ subject, body: md, status: 'about_to_send' }),
  });
  const txt = await r.text();
  console.log(`email: Buttondown responded ${r.status} ${txt.slice(0, 300).replace(/\s+/g, ' ')}`);
  if (r.ok) log.sent[todayYmd] = new Date().toISOString();
  else process.exitCode = 1;
}
await writeFile(logPath, JSON.stringify(log));
