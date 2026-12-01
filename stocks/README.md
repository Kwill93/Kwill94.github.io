# TickerBoard — live stock tracker

Static page served by GitHub Pages at `/stocks/`. No build step, no server.

## Features
- Watchlist (up to 40 symbols) with live price, change, % change, day-range bar and an intraday sparkline
- Real-time prices over the Finnhub WebSocket; quotes (open / high / low / prev close) refreshed every 60 s
- Symbol search with autocomplete
- Detail panel: intraday chart with previous-close line, hover crosshair, OHLC stats
- Portfolio: shares + average cost per symbol → position value, day P/L and total gain/loss
- Price alerts (above / below) with on-page toasts and optional browser notifications
- Scrolling ticker tape, market-session indicator (pre-market / open / after hours / closed, ET)

## Data
Open **⚙ Feed** and paste a free API key from <https://finnhub.io/register>. The key is kept in the
browser's localStorage and sent only to finnhub.io — it is never committed to this repo.
Without a key the page runs in **demo mode** with clearly labelled simulated prices.

Free-tier notes: 60 REST calls/min (the app queues requests ~1/s), and no intraday candle history, so
today's chart builds from the open plus live trades and is cached locally so a reload keeps it.
Exchange holidays are not reflected in the market-status pill.
