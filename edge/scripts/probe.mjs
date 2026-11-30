// Temporary: inspect NBA official injury report + ESPN team schedule formats.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
const ua = { 'user-agent': 'Mozilla/5.0 (edgeboard data refresh)' };
for (const page of ['https://official.nba.com/nba-injury-report-2026-27-season/', 'https://official.nba.com/nba-injury-report-2025-26-season/']) {
  try {
    const r = await fetch(page, { headers: ua }); const html = await r.text();
    const links = [...html.matchAll(/https?:[^"' ]+Injury-Report[^"' ]+\.pdf/g)].map((m) => m[0]);
    console.log('PROBE index', page, r.status, 'links', links.length, JSON.stringify(links.slice(-4)));
    if (!links.length) continue;
    const url = links.at(-1);
    const buf = new Uint8Array(await (await fetch(url, { headers: ua })).arrayBuffer());
    const doc = await getDocument({ data: buf, useSystemFonts: true }).promise;
    console.log('PROBE pdf', url, 'pages', doc.numPages, 'bytes', buf.length);
    const pg = await doc.getPage(1); const tc = await pg.getTextContent();
    const items = tc.items.filter((i) => i.str.trim()).map((i) => [Math.round(i.transform[4]), Math.round(i.transform[5]), i.str]);
    console.log('PROBE items', items.length, JSON.stringify(items.slice(0, 90)));
    break;
  } catch (e) { console.log('PROBE fail', page, e.message); }
}
for (const [lg, path, season] of [['nba', 'basketball/nba', 2026], ['nfl', 'football/nfl', 2025], ['ncaaf', 'football/college-football', 2025]]) {
  try {
    const j = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/teams/2/schedule?season=${season}`)).json();
    console.log('PROBE sched', lg, 'keys', Object.keys(j).join(','), 'events', j.events?.length, JSON.stringify(j.events?.[0]).slice(0, 1500));
  } catch (e) { console.log('PROBE sched fail', lg, e.message); }
}
