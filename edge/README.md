# EdgeBoard

Sports betting research site: live scores and line tickers, model-based picks, live pace projections, news, a pick tracker and betting calculators. It takes no bets.

Live at `https://kwill93.github.io/Kwill94.github.io/edge/` once merged to the Pages branch.

- **Data:** ESPN's public site API (`site.api.espn.com`), fetched in the browser every 60s. If it can't be reached, the page shows clearly labeled sample data.
- **Model:** power ratings fit to final scores or to efficiency stats (football: yards per play + turnovers; basketball: points per possession, pace, 3-point luck), whichever predicts better in a blind weekly backtest. Player absences (basketball player value from box scores; football starting QB) are learned from the season and applied to ESPN's live NFL/NBA injury reports. The result is blended with the market consensus using a weight learned from the backtest. See the Model Record tab.
- **Line movement:** the first line each browser sees is stored in localStorage. Moves of 1+ point or 4%+ in win probability get a "Steam" tag.
- **Tracker:** picks are saved in localStorage and graded automatically from final scores.

No build step: plain HTML/CSS/JS.

## Data workflow (`.github/workflows/refresh-edge-data.yml`)

Every 2 hours, `edge/scripts/update-data.mjs`:

1. Pulls this season's final scores from ESPN for NFL, NBA and college football and fits power ratings (weighted ridge regression on capped margins, ~10-week half-life for football and ~6 weeks for NBA), plus offense/defense ratings for totals. Writes `edge/data/ratings.json`. Free.
2. If the `ODDS_API_KEY` repo secret is set, pulls spreads, moneylines and totals from every US book on The Odds API and writes `edge/data/odds.json`. Each fetch costs 3 credits per sport with games in the next 36h (max 9). A budget guard reads your remaining credits and spaces fetches so they last until the end of the calendar month, keeping 25 in reserve. Run the workflow manually with **force_odds** to fetch immediately.

The key stays in GitHub Secrets. The browser only ever sees the JSON output.
