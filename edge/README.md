# EdgeBoard

Sports betting research site: live scores and line tickers, model-based picks, live pace projections, news, a pick tracker and betting calculators. It takes no bets.

Live at `https://kwill94.github.io/edge/` once merged to the Pages branch.

- **Data:** ESPN's public site API (`site.api.espn.com`), fetched in the browser every 60s. If it can't be reached, the page shows clearly labeled sample data.
- **Model (`model.js`):** de-vigged market probability blended 65/35 with a record-based log5 model plus home edge. Picks appear only at +2% EV or better. Units are quarter-Kelly, capped at 3.
- **Line movement:** the first line each browser sees is stored in localStorage. Moves of 1+ point or 4%+ in win probability get a "Steam" tag.
- **Tracker:** picks are saved in localStorage and graded automatically from final scores.

No build step: plain HTML/CSS/JS.
