/* Sample data used only when the live ESPN feed can't be reached. */
(function (global) {
  'use strict';
  const TEAMS = {
    nfl: [['KC', 'Kansas City Chiefs'], ['BUF', 'Buffalo Bills'], ['PHI', 'Philadelphia Eagles'], ['DET', 'Detroit Lions'], ['BAL', 'Baltimore Ravens'], ['SF', 'San Francisco 49ers'], ['GB', 'Green Bay Packers'], ['CIN', 'Cincinnati Bengals'], ['DAL', 'Dallas Cowboys'], ['MIA', 'Miami Dolphins'], ['HOU', 'Houston Texans'], ['LAR', 'Los Angeles Rams']],
    nba: [['BOS', 'Boston Celtics'], ['DEN', 'Denver Nuggets'], ['OKC', 'Oklahoma City Thunder'], ['NYK', 'New York Knicks'], ['MIL', 'Milwaukee Bucks'], ['LAL', 'Los Angeles Lakers'], ['MIN', 'Minnesota Timberwolves'], ['DAL', 'Dallas Mavericks'], ['PHX', 'Phoenix Suns'], ['CLE', 'Cleveland Cavaliers']],
    nhl: [['FLA', 'Florida Panthers'], ['EDM', 'Edmonton Oilers'], ['NYR', 'New York Rangers'], ['DAL', 'Dallas Stars'], ['COL', 'Colorado Avalanche'], ['TOR', 'Toronto Maple Leafs'], ['VGK', 'Vegas Golden Knights'], ['BOS', 'Boston Bruins']],
    ncaab: [['DUKE', 'Duke Blue Devils'], ['UK', 'Kentucky Wildcats'], ['UNC', 'North Carolina Tar Heels'], ['KU', 'Kansas Jayhawks'], ['GONZ', 'Gonzaga Bulldogs'], ['HOU', 'Houston Cougars']],
  };

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  function makeGames() {
    const games = [];
    const now = Date.now();
    Object.entries(TEAMS).forEach(([league, teams]) => {
      const L = EdgeModel.LEAGUES[league];
      const gp = { nfl: 12, nba: 19, nhl: 24, ncaab: 7 }[league];
      const pool = teams.slice().sort(() => rnd() - 0.5);
      for (let i = 0; i + 1 < pool.length; i += 2) {
        const mk = ([abbr, name]) => {
          const w = Math.round(gp * (0.25 + rnd() * 0.55));
          return { abbr, name, logo: null, score: 0, record: { w, l: gp - w, t: 0 }, recordText: `${w}-${gp - w}` };
        };
        const away = mk(pool[i]), home = mk(pool[i + 1]);
        // market roughly agrees with records, plus noise
        const ph = EdgeModel.normCdf((L.sigma * 0.9 * ((home.record.w - away.record.w) / gp) * 2 + L.hfa) / L.sigma + (rnd() - 0.5) * 0.5);
        const p = Math.min(0.88, Math.max(0.12, ph));
        const vig = 0.022;
        const homeML = EdgeModel.probToAm(p + vig), awayML = EdgeModel.probToAm(1 - p + vig);
        let spread = -Math.round(L.sigma * inv(p) * 2) / 2;
        if (league === 'nhl') spread = homeML < awayML ? -1.5 : 1.5;
        const total = { nfl: 45.5, nba: 226.5, nhl: 6, ncaab: 146.5 }[league] + Math.round((rnd() - 0.5) * 8) / 2 * (league === 'nhl' ? 0.25 : 1);
        const idx = i / 2;
        const state = idx === 0 ? 'in' : idx === 1 && league !== 'nfl' ? 'post' : 'pre';
        const g = {
          id: `demo-${league}-${idx}`, league, state, neutral: false,
          date: new Date(now + (idx + 1) * 3600e3).toISOString(),
          home, away, period: 0, clock: 0,
          odds: { homeML, awayML, spread, total, provider: 'Sample',
            spreadPrice: league === 'nhl' ? (spread < 0 ? { home: 170, away: -200 } : { home: -200, away: 170 }) : undefined },
        };
        if (state === 'in') {
          g.period = Math.min(L.periods, 2 + Math.floor(rnd() * 2));
          g.clock = Math.floor(rnd() * L.periodMin * 60);
          const frac = ((g.period - 1) * L.periodMin + (L.periodMin - g.clock / 60)) / (L.periods * L.periodMin);
          const t = total * frac * (0.85 + rnd() * 0.35);
          home.score = Math.round(t * (0.45 + rnd() * 0.12));
          away.score = Math.round(t) - home.score;
          g.detail = `${clockStr(g.clock)} - ${ordinal(g.period)}`;
        } else if (state === 'post') {
          home.score = Math.round(total / 2 + (rnd() - 0.4) * L.sigma);
          away.score = Math.round(total / 2 + (rnd() - 0.5) * L.sigma);
          if (home.score === away.score) home.score += 1;
          g.detail = 'Final';
          g.date = new Date(now - 4 * 3600e3).toISOString();
        } else {
          g.detail = new Date(g.date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }
        games.push(g);
      }
    });
    return games;
  }
  function inv(p) { // tiny inverse-normal for demo spreads
    let lo = -4, hi = 4;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; EdgeModel.normCdf(m) < p ? (lo = m) : (hi = m); }
    return (lo + hi) / 2;
  }
  const clockStr = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][n] || 'th');

  const NEWS = [
    { league: 'nfl', headline: 'Sample headline: Star QB listed questionable with ankle injury', description: 'Live news appears here when the feed is reachable.' },
    { league: 'nba', headline: 'Sample headline: All-Star guard to rest on second night of back-to-back', description: 'Rest and back-to-backs are some of the biggest line movers in the NBA.' },
    { league: 'nhl', headline: 'Sample headline: Starting goalie confirmed for tonight', description: 'Goalie confirmations often move NHL moneylines 10–20 cents.' },
    { league: 'ncaab', headline: 'Sample headline: Top-10 program loses leading scorer for 2 weeks', description: 'College lines are slower to adjust to injury news.' },
  ];

  global.EdgeDemo = { makeGames, NEWS };
})(window);
