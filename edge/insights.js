/* EdgeBoard insights: turns model output + team stats into plain-English notes for EVERY game. */
(function (global) {
  'use strict';
  const M = global.EdgeModel;
  const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const sgn = (x) => (x > 0 ? '+' : '') + f1(x);
  const ord = (n) => { const x = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (x[(v - 20) % 10] || x[v] || x[0]); };
  const rec = (r) => `${r.w}-${r.l}${r.p ? '-' + r.p : ''}`;
  const half = (x) => Math.round(x * 2) / 2;
  const unit = (lg) => (lg === 'nhl' || lg === 'epl' ? 'goals' : lg === 'mlb' ? 'runs' : 'pts');
  const I = (icon, t, tone = '') => ({ icon, t, tone });

  function pregame(g, a) {
    const out = [], H = g.home, A = g.away, u = unit(g.league);
    const rt = a.ratings, rh = rt && rt.home, ra = rt && rt.away;
    const fav = a.projMargin >= 0 ? H : A, dog = fav === H ? A : H;
    const pFav = fav === H ? a.pHome : 1 - a.pHome;

    // 1. projection
    if (a.projTotal != null && a.source === 'ratings' && a.modelTotal != null) {
      const hs = (a.projTotal + a.projMargin) / 2, as = (a.projTotal - a.projMargin) / 2;
      out.push(I('🎯', `Projected score: ${A.abbr} ${Math.round(as)}, ${H.abbr} ${Math.round(hs)} (${fav.abbr} by ${f1(Math.abs(a.projMargin))}, total ${f1(a.projTotal)})`));
    } else {
      out.push(I('🎯', `Projection: ${fav.abbr} by ${f1(Math.abs(a.projMargin))} ${u}, winning ${M.pct(pFav)} of the time`));
    }
    // 2. model vs market
    if (a.mktSpread != null) {
      const mm = -a.mktSpread, diff = a.modelMargin - mm, side = diff > 0 ? H : A;
      const mktTxt = mm === 0 ? 'a pick’em' : `${(mm > 0 ? H : A).abbr} by ${f1(Math.abs(mm))}`;
      const modTxt = `${(a.modelMargin >= 0 ? H : A).abbr} by ${f1(Math.abs(a.modelMargin))}`;
      out.push(Math.abs(diff) < 0.75
        ? I('⚖️', `The ${a.source === 'ratings' ? 'power ratings' : 'record model'} (${modTxt}) agree with the market (${mktTxt}).`)
        : I('📐', `${a.source === 'ratings' ? 'Power ratings' : 'Record model'} alone: ${modTxt}. Market: ${mktTxt}. The model is ${f1(Math.abs(diff))} ${u} higher on ${side.abbr}` +
            (a.modelWeight != null ? `. Given ${Math.round(a.modelWeight * 100)}% weight (${a.modelWeight < 0.3 ? 'the backtest says the market is usually sharper' : 'earned in the backtest'}), the blend moves the line ${f1(Math.abs(diff) * a.modelWeight)}.` : '.'),
            Math.abs(diff * (a.modelWeight || 0.4)) >= 1 ? 'up' : ''));
    } else {
      out.push(I('⏳', 'No betting line posted yet. The projection is the model alone.'));
    }
    // 2b. model math: what moves the number
    if (a.parts) {
      const P = a.parts, bits = [`ratings ${sgn(P.ratings)}`, `home ${sgn(P.home)}`];
      if (Math.abs(P.rest) >= 0.05) bits.push(`rest ${sgn(P.rest)}`);
      if (Math.abs(P.injuries) >= 0.05) bits.push(`injuries ${sgn(P.injuries)}`);
      if (Math.abs(P.bias) >= 0.05) bits.push(`home-field adj. this season ${sgn(P.bias)}`);
      if (a.weather && a.weather.adj) bits.push(`(total: wind ${sgn(a.weather.adj)})`);
      out.push(I('🧮', `Model math (${H.abbr} view): ${bits.join(', ')} = ${sgn(a.modelMargin)}${a.pace ? `, at ${f1(a.pace.poss)} projected possessions` : ''}.`));
    }
    // 3. fair price
    const fairFav = M.probToAm(Math.min(0.99, pFav));
    const mktFavML = a.books.length ? bestMl(a.books, fav === H ? 1 : 0) : fav === H ? g.odds?.homeML : g.odds?.awayML;
    out.push(I('💲', `Fair moneyline: ${fav.abbr} ${M.fmtAm(fairFav)} / ${dog.abbr} ${M.fmtAm(-fairFav)}` +
      (mktFavML != null ? `. Best available on ${fav.abbr}: ${M.fmtAm(mktFavML)} (${M.amToDec(mktFavML) > M.amToDec(fairFav) ? 'value' : 'no value'})` : '')));

    if (rh && ra && rh.ou && ra.ou && rh.last5 && ra.last5) {
      // 4. matchup
      const pairs = [[H, rh, A, ra], [A, ra, H, rh]].map(([o, ot, d, dt]) => ({ o, d, or: ot.offRank, dr: dt.defRank, gap: dt.defRank - ot.offRank }));
      const big = pairs.sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap))[0];
      if (big.or && big.dr) {
        const n = rh.of || 30, strong = Math.abs(big.gap) >= n / 3;
        out.push(I('⚔️', `${big.o.abbr} offense (${ord(big.or)} of ${n}) vs ${big.d.abbr} defense (${ord(big.dr)})` +
          (strong ? `: a clear mismatch favoring ${(big.gap > 0 ? big.o : big.d).abbr}.` : '. No major mismatch on either side of the ball.'), strong ? 'up' : ''));
      }
      // 4b. efficiency (the stats the ratings are built from)
      const eh = rh.eff, ea = ra.eff, kh = rh.effRank || {}, ka = ra.effRank || {}, n = rh.of || 30;
      if (eh && ea && eh.epa != null && ea.epa != null) {
        const pair = [[H, eh, kh, A, ea, ka], [A, ea, ka, H, eh, kh]].map(([o, oe, ok, d, de, dk]) => ({ o, d,
          txt: `${o.abbr} offense ${oe.epa >= 0 ? '+' : ''}${oe.epa.toFixed(3)} EPA/play (${ord(ok.epa)}) vs ${d.abbr} defense allowing ${de.epaAllowed >= 0 ? '+' : ''}${de.epaAllowed.toFixed(3)} (${ord(dk.epaAllowed)})`, gap: (dk.epaAllowed || 0) - (ok.epa || 0) }));
        const best = pair.sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap))[0];
        out.push(I('📏', `Expected points added per play (nflverse play-by-play): ${best.txt}. Success rate ${H.abbr} ${(eh.sr * 100).toFixed(0)}% vs ${A.abbr} ${(ea.sr * 100).toFixed(0)}%.`, Math.abs(best.gap) >= n / 3 ? 'up' : ''));
      }
      if (eh && ea && eh.ypp != null && eh.epa == null) {
        const pair = [[H, eh, kh, A, ea, ka], [A, ea, ka, H, eh, kh]].map(([o, oe, ok, d, de, dk]) => ({ o, d, txt: `${o.abbr} gains ${oe.ypp} yds/play (${ord(ok.ypp)}) vs ${d.abbr} allowing ${de.yppAllowed} (${ord(dk.yppAllowed)})`, gap: (dk.yppAllowed || 0) - (ok.ypp || 0) }));
        const best = pair.sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap))[0];
        out.push(I('📏', `Efficiency: ${best.txt}.`, Math.abs(best.gap) >= n / 3 ? 'up' : ''));
        const to = [[H, eh], [A, ea]].sort((x, y) => Math.abs(y[1].toMargin) - Math.abs(x[1].toMargin))[0];
        if (Math.abs(to[1].toMargin) >= 0.7) out.push(I('🎲', `${to[0].abbr} is ${sgn(to[1].toMargin)} in turnovers per game. Turnover luck tends to even out, so the model counts turnovers at half weight${to[1].toMargin > 0 ? ' and rates them a bit below their record' : ' and rates them a bit above their record'}.`, 'gold'));
      } else if (eh && ea && eh.ortg != null) {
        const net = (e) => e.ortg - e.drtg;
        out.push(I('📏', `Per 100 possessions: ${H.abbr} ${sgn(net(eh))} net (off ${eh.ortg}, ${ord(kh.ortg)}; def ${eh.drtg}, ${ord(kh.drtg)}). ${A.abbr} ${sgn(net(ea))} net (off ${ea.ortg}, ${ord(ka.ortg)}; def ${ea.drtg}, ${ord(ka.drtg)}).`));
        if (a.pace) out.push(I('⏩', `Pace: ${f1(a.pace.poss)} possessions projected vs ${f1(a.pace.avg)} average (${H.abbr} ${eh.pace}, ${ord(kh.pace)} fastest; ${A.abbr} ${ea.pace}, ${ord(ka.pace)}).` +
          (a.pace.poss - a.pace.avg >= 2 ? ' A fast game means more points.' : a.pace.avg - a.pace.poss >= 2 ? ' A slow game means fewer points.' : '')));
        const lg3 = a.league3 || 0.355;
        const luck = [[H, eh], [A, ea]].map(([t, e]) => ({ t, d: e.opp3 - lg3, o: e.threePct - lg3, e })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d))[0];
        if (luck && Math.abs(luck.d) >= 0.025) out.push(I('🎲', `${luck.t.abbr}'s opponents are shooting ${(luck.e.opp3 * 100).toFixed(1)}% from three (league ${(lg3 * 100).toFixed(1)}%), mostly ${luck.d > 0 ? 'bad' : 'good'} luck that tends to even out, so ${luck.t.abbr} is ${luck.d > 0 ? 'better' : 'worse'} than its scoring margin suggests.`, 'gold'));
      }
      // 5. form
      const forms = [[H, rh], [A, ra]].filter(([, t]) => t.form3 != null).sort((x, y) => Math.abs(y[1].form3) - Math.abs(x[1].form3));
      const thr = (a.sigma || 10) * 0.35;
      if (forms[0] && Math.abs(forms[0][1].form3) >= thr) {
        const [t, s] = forms[0];
        out.push(I(s.form3 > 0 ? '🔥' : '🧊', `${t.abbr} is ${s.form3 > 0 ? 'hot' : 'cold'}: ${f1(Math.abs(s.form3))} ${u}/game ${s.form3 > 0 ? 'better' : 'worse'} than its rating over the last 3 (${s.last5.slice(-3).map((x) => x.r).join('')})`, s.form3 > 0 ? 'up' : 'down'));
      } else if (forms.length) {
        out.push(I('📈', `Both teams are playing close to their ratings lately (${H.abbr} ${rh.last5.slice(-3).map((x) => x.r).join('')}, ${A.abbr} ${ra.last5.slice(-3).map((x) => x.r).join('')}).`));
      }
      // 6. streaks
      [[H, rh], [A, ra]].forEach(([t, s]) => {
        const n = parseInt(String(s.streak).slice(1), 10);
        if (n >= 3) out.push(I(s.streak[0] === 'W' ? '🏃' : '🥶', `${t.abbr} has ${s.streak[0] === 'W' ? 'won' : 'lost'} ${n} straight.`));
      });
      // 7. ATS / totals trends
      const atsN = (s) => s.ats.w + s.ats.l;
      const ats = [[H, rh], [A, ra]].filter(([, s]) => atsN(s) >= 5).sort((x, y) => Math.abs(y[1].ats.w / atsN(y[1]) - 0.5) - Math.abs(x[1].ats.w / atsN(x[1]) - 0.5))[0];
      if (ats) {
        const [t, s] = ats, pctW = s.ats.w / atsN(s);
        out.push(I('📊', `${t.abbr} is ${rec(s.ats)} against the spread this season${pctW >= 0.62 ? ', beating the market regularly' : pctW <= 0.38 ? ', overvalued by the market' : ''}.`));
      }
      const o = rh.ou.o + ra.ou.o, un = rh.ou.u + ra.ou.u;
      if (o + un >= 8) {
        const r = o / (o + un);
        out.push(I(r >= 0.6 ? '⬆️' : r <= 0.4 ? '⬇️' : '↕️', `Overs are ${o}-${un} in these two teams' games${r >= 0.6 ? ', which leans toward high-scoring games' : r <= 0.4 ? ', which leans toward low-scoring games' : ''}.` +
          (a.modelTotal != null && a.mktTotal != null ? ` Model total ${f1(a.modelTotal)} vs line ${half(a.mktTotal)}.` : '')));
      } else if (a.modelTotal != null && a.mktTotal != null) {
        out.push(I('↕️', `Model total ${f1(a.modelTotal)} vs line ${half(a.mktTotal)} (${sgn(a.modelTotal - a.mktTotal)}).`));
      }
      // 8. venue splits
      if (!g.neutral && rh.home.m != null && ra.away.m != null) {
        out.push(I('🏟️', `${H.abbr} is ${rh.home.rec} at home (${sgn(rh.home.m)}/game). ${A.abbr} is ${ra.away.rec} on the road (${sgn(ra.away.m)}/game).`));
      } else if (g.neutral) out.push(I('🏟️', 'Neutral site: no home-field edge applied.'));
      // 9. schedule strength
      if (Math.abs(rh.sos - ra.sos) >= (a.sigma || 10) * 0.2) {
        const tough = rh.sos > ra.sos ? [H, rh, ra] : [A, ra, rh];
        out.push(I('🧗', `${tough[0].abbr} has faced the tougher schedule (avg opponent ${sgn(tough[1].sos)} vs ${sgn(tough[2].sos)}), so its record undersells it.`));
      }
    } else {
      // record-only fallback
      const r = (t) => t.recordText || '—';
      out.push(I('📋', `Records: ${A.abbr} ${r(A)}${A.awayRec ? ` (${A.awayRec} away)` : ''} · ${H.abbr} ${r(H)}${H.homeRec ? ` (${H.homeRec} home)` : ''}`));
      if (a.mktTotal != null) out.push(I('↕️', `Total set at ${half(a.mktTotal)}.`));
    }
    // 9b. injuries
    if (a.injuries) {
      for (const [t, side] of [[H, a.injuries.home], [A, a.injuries.away]]) {
        if (!side.feed) continue;
        const key = side.list.filter((x) => x.pts > 0 || x.note);
        if (!side.list.length) { out.push(I('🩺', `${t.abbr}: no injuries reported.`)); continue; }
        const shown = (key.length ? key : side.list).slice(0, 3).map((x) => `${x.n}${x.pos ? ` (${x.pos})` : ''} ${x.st}${x.reason ? ` [${x.reason}]` : ''}${x.pts > 0 ? `: ${sgn(-x.pts)} pts` : x.note ? `, ${x.note}` : ''}`);
        const more = side.list.length - shown.length;
        const official = side.list.some((x) => x.src === 'nba') && a.officialReport ? ` (NBA official report, ${a.officialReport})` : '';
        out.push(I('🚑', `${t.abbr} injuries${official}: ${shown.join('; ')}${more > 0 ? `; +${more} more ${g.league === 'nfl' || g.league === 'ncaaf' ? 'depth/IR players' : 'outside the rotation'}` : ''}.` + (side.lost >= 0.5 ? ` Model docks ${t.abbr} ${f1(side.lost)} pts.` : ''), side.lost >= 1 ? 'down' : ''));
        if (a.notSubmitted && a.notSubmitted.includes(t.id)) out.push(I('⏳', `${t.abbr} hasn't submitted its official NBA injury report yet. Check back closer to tip-off.`, 'gold'));
      }
      if (!a.injuries.home.feed && (g.league === 'ncaaf' || g.league === 'ncaab')) out.push(I('🩺', 'No college injury feed is available. Check team news before betting.'));
    }
    // 9c. starting QB change (nflverse projected starters)
    for (const [t, side] of [[H, a.injuries?.home], [A, a.injuries?.away]]) {
      if (side && side.qbChange) out.push(I('🔁', `QB change: ${side.qbChange.listed} is listed to start for ${t.abbr} instead of ${side.qbChange.usual}. ` +
        (side.qbChange.pts >= 0.3 ? `The model docks ${t.abbr} ${f1(side.qbChange.pts)} pts (${side.qbChange.usual}'s EPA value over a replacement QB).`
          : `${side.qbChange.usual}'s EPA per dropback this season is near replacement level, so the model expects little drop-off.`), side.qbChange.pts >= 0.3 ? 'down' : 'gold'));
    }
    // 9d. weather
    if (a.weather) {
      const w = a.weather;
      if (w.indoor) out.push(I('🏟️', `Indoors${w.venue ? ` (${w.venue})` : ''}: weather isn't a factor.`));
      else if (w.wind != null) {
        const bits = [`${Math.round(w.wind)} mph wind${w.gust ? ` (gusts ${Math.round(w.gust)})` : ''}`, w.temp != null ? `${w.temp}°F` : null, w.precip ? `${w.precip} in. of rain` : null].filter(Boolean);
        const adj = w.adj ? ` Wind takes ${f1(Math.abs(w.adj))} pts off the model total (learned: ${w.beta} pts per mph over 10)` +
          (a.weightT < 0.05 ? '. The market already prices wind well here, so the projection stays with the market total.' : '.') : w.wind <= 10 ? ' Calm enough not to affect scoring.' : '';
        out.push(I(w.wind >= 15 ? '🌬️' : w.precip >= 0.1 ? '🌧️' : '🌤️', `Kickoff forecast${w.city ? ` (${w.city})` : ''}: ${bits.join(', ')}.${adj}`, w.wind >= 15 ? 'gold' : ''));
      }
    }
    // 9e. head-to-head history (context only)
    if (a.h2h) {
      const s2 = h2hSummary(g, a.h2h);
      if (s2) out.push(I('🤝', s2.text, ''));
    }
    // 10. rest
    (a.rest?.notes || []).forEach((n) => out.push(I('🛌', `${n.team} ${n.note}: ${n.pts > 0 ? '+' : ''}${n.pts} ${u} in the model.`, n.pts < 0 ? 'down' : 'up')));
    // 11. line movement
    if (g.move?.spread) out.push(I('📉', `Spread has moved ${g.move.spread > 0 ? '+' : ''}${g.move.spread} since we first saw it${Math.abs(g.move.spread) >= 1 ? ', suggesting sharp money' : ''}.`, 'gold'));
    if (g.move?.total) out.push(I('📉', `Total has moved ${g.move.total > 0 ? 'up' : 'down'} ${Math.abs(g.move.total)} since open.`, 'gold'));
    // 12. upset watch
    if (a.pHomeMarket != null) {
      const dogMkt = a.pHomeMarket >= 0.5 ? 1 - a.pHomeMarket : a.pHomeMarket;
      const dogT = a.pHomeMarket >= 0.5 ? A : H, dogModel = dogT === H ? a.pHome : 1 - a.pHome;
      if (dogModel >= 0.4 && dogModel - dogMkt >= 0.03) out.push(I('🚨', `Upset watch: ${dogT.abbr} wins ${M.pct(dogModel)} of the time in our model vs ${M.pct(dogMkt)} implied by the market.`, 'gold'));
    }
    return out;
  }

  /** Past meetings from the upcoming home team's point of view. */
  function h2hSummary(g, h) {
    const H = g.home, A = g.away, ms = h.m || [];
    const yrs = { nba: 4, nhl: 4, ncaab: 3, ncaaf: 4, epl: 3, nfl: 5 }[g.league] || 4;
    if (!ms.length) return { text: `Head-to-head: no meetings in the last ${yrs} seasons.` };
    let w = 0, l = 0, t = 0, marg = 0, atsW = 0, atsL = 0, ov = 0, un = 0;
    for (const m of ms) {
      const hHome = m.h === H.abbr, me = hHome ? m.hs : m.as, op = hHome ? m.as : m.hs, d = me - op;
      d > 0 ? w++ : d < 0 ? l++ : t++; marg += d;
      if (m.sp != null) { const c = d + (hHome ? m.sp : -m.sp); c > 0 ? atsW++ : c < 0 && atsL++; }
      if (m.tot != null) { const x = m.hs + m.as - m.tot; x > 0 ? ov++ : x < 0 && un++; }
    }
    const last = ms[0], lastDate = new Date(last.d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    const lead = w > l ? `${H.abbr} leads ${w}-${l}${t ? '-' + t : ''}` : l > w ? `${A.abbr} leads ${l}-${w}${t ? '-' + t : ''}` : `Series split ${w}-${l}${t ? '-' + t : ''}`;
    const avgM = marg / ms.length;
    const bits = [`Head-to-head (last ${ms.length} meeting${ms.length > 1 ? 's' : ''}): ${lead}, average margin ${(avgM >= 0 ? H : A).abbr} ${sgn(Math.abs(avgM))}.`,
      `Last meeting ${lastDate}: ${last.a} ${last.as}, ${last.h} ${last.hs}${last.po ? ' (playoffs)' : ''}.`];
    if (atsW + atsL >= 3) bits.push(`${H.abbr} is ${atsW}-${atsL} against the spread in these games; overs ${ov}-${un}.`);
    bits.push('Shown for context: past meetings add little once current team strength is known, so they aren\'t in the model.');
    return { text: bits.join(' ') };
  }

  function bestMl(books, i) {
    const v = books.map((b) => b.ml && b.ml[i]).filter((x) => x != null);
    return v.length ? v.reduce((p, c) => (M.amToDec(c) > M.amToDec(p) ? c : p)) : null;
  }

  function live(g, a) {
    const out = [], L = a.live || {}, H = g.home, A = g.away;
    if (L.winProb != null) {
      const lead = L.winProb >= 0.5 ? H : A;
      out.push(I('📡', `Live win probability: ${lead.abbr} ${M.pct(Math.max(L.winProb, 1 - L.winProb))} (pregame ${M.pct(lead === H ? a.pHome : 1 - a.pHome)})`,
        Math.abs(L.winProb - a.pHome) > 0.2 ? 'gold' : ''));
    }
    if (L.projFinal != null) {
      const fm = L.projFinal;
      out.push(I('🎯', `On pace to finish ${(fm >= 0 ? H : A).abbr} by ${f1(Math.abs(fm))}` + (a.mktSpread != null ? ` vs spread ${(a.mktSpread <= 0 ? H : A).abbr} ${M.fmtLine(-Math.abs(half(a.mktSpread)))}: ${fm + a.mktSpread > 0 ? H.abbr : A.abbr} covering` : '') + '.'));
    }
    if (L.pace) out.push(I('⏱️', `Scoring pace ${f1(L.pace)}${a.mktTotal != null ? ` vs total ${half(a.mktTotal)}` : ''}${L.lean ? `: live lean ${L.lean}` : ''}.`, L.lean ? 'up' : ''));
    if (L.favTrailing) out.push(I('🔄', `Pregame favorite ${L.favTrailing.team.abbr} trails by ${L.favTrailing.by}. Its live price is likely better than pregame.`, 'gold'));
    if (!out.length) out.push(I('📡', 'Game underway. Live projections start once enough of the game has been played.'));
    return out;
  }

  function final(g, a) {
    const out = [], H = g.home, A = g.away, m = H.score - A.score, tot = H.score + A.score;
    const modelFav = a.projMargin >= 0 ? H : A;
    const right = m !== 0 && Math.sign(m) === Math.sign(a.projMargin);
    const who = g.postRatings ? 'Current ratings (which include this game) make it' : 'Model had';
    out.push(I(right ? '✅' : '❌', `${who} ${modelFav.abbr} by ${f1(Math.abs(a.projMargin))}. Final: ${(m >= 0 ? H : A).abbr} by ${Math.abs(m)}. ${right ? 'Called the winner' : m === 0 ? 'Tie' : 'Missed the winner'}.`, right ? 'up' : 'down'));
    if (a.mktSpread != null) {
      const cover = m + a.mktSpread, lean = a.projMargin + a.mktSpread;
      const coverTeam = cover > 0 ? H : A;
      out.push(I(cover === 0 ? '➖' : Math.sign(cover) === Math.sign(lean) ? '✅' : '❌', cover === 0 ? 'Spread pushed.' :
        `${coverTeam.abbr} covered the spread (${(a.mktSpread <= 0 ? H : A).abbr} ${M.fmtLine(-Math.abs(half(a.mktSpread)))}). Model leaned ${(lean > 0 ? H : A).abbr}.`));
    }
    if (a.mktTotal != null) {
      const d = tot - a.mktTotal;
      out.push(I('↕️', `Total ${tot} vs ${half(a.mktTotal)}: ${d > 0 ? 'Over' : d < 0 ? 'Under' : 'Push'}` + (a.projTotal != null ? ` (model projected ${f1(a.projTotal)})` : '') + '.'));
    }
    return out;
  }

  /** Lean for games with no bet-worthy edge. */
  function lean(g, a) {
    const bits = [];
    if (a.mktSpread != null) {
      const x = a.projMargin + a.mktSpread, side = x > 0 ? g.home : g.away;
      const line = side === g.home ? half(a.mktSpread) : -half(a.mktSpread);
      bits.push(Math.abs(x) < 0.5 ? 'Spread: coin flip' : `${side.abbr} ${M.fmtLine(line)} (${sgn(Math.abs(x))})`);
    } else {
      bits.push(`${(a.pHome >= 0.5 ? g.home : g.away).abbr} to win (${M.pct(Math.max(a.pHome, 1 - a.pHome))})`);
    }
    if (a.modelTotal != null && a.mktTotal != null && a.weightT < 0.05) bits.push('Total: no model edge in this league');
    else if (a.modelTotal != null && a.mktTotal != null) {
      const d = a.projTotal - a.mktTotal;
      bits.push(Math.abs(d) < 1 ? 'Total: coin flip' : `${d > 0 ? 'Over' : 'Under'} ${half(a.mktTotal)} (${sgn(Math.abs(d))})`);
    }
    return bits.join(' · ');
  }

  function build(g, a) {
    const list = g.state === 'pre' ? pregame(g, a) : g.state === 'in' ? live(g, a) : final(g, a);
    return list;
  }

  global.EdgeInsights = { build, lean };
})(window);
