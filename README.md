# MiniTrade 2.0

A US stock paper-trading terminal built on **Alpaca Paper Trading**: read quotes, news and multi-factor analysis like you would on Yahoo Finance, then place orders straight into your paper account. For learning and simulation only — no real money is involved.

![Market overview](docs/screenshot-market.png)

## Features

### Market overview
- Live cards and 30-day mini trends for the S&P 500 / Nasdaq 100 / Dow / Russell 2000 ETFs
- Alpaca Screener: most active, top gainers, top losers
- Market news (with images, sources and related symbols), crypto quotes, trading calendar, market open/closed status
- Account assets, today's P&L, buying power, position count and a watchlist snapshot
- Quote ticker at the top: indices and crypto assets
- **Light / dark theme toggle**, with the preference saved in the browser; charts, cards, navigation and modals switch together

![Dark theme](docs/screenshot-dark.png)

### Stock detail
- 1D / 5D / 1M / 3M / 6M / 1Y / 5Y candles, with candlestick and area chart types
- Moving averages MA5/10/20/50/200, Bollinger Bands, RSI(14), MACD, volume
- Shaded pre-market / after-hours regions, previous-close reference line, range zoom, crosshair OHLC tooltip
- The last candle keeps updating with the live trade price while preserving your current zoom/pan position
- Live trade prints, bid/ask and spread, today's open/high/low/volume (derived from minute bars)
- Recent trades / recent quotes detail (IEX, inside the Orders tab, not consolidated SIP)
- Range returns, 52-week high/low, annualized volatility, Beta, Sharpe, max drawdown, correlation, ATR, RSI
- Multi-factor signals (moving average structure, golden/death cross, momentum, volume, 52-week position)
- Relative performance chart against SPY/QQQ
- Full-text related news, corporate actions (dividends/splits), option chain
- Quick trade and advanced order entry

### Option chain and strategy desk
- Expiration list, ATM strike, call/put volume
- Option chain: last price, bid/ask, IV, Delta, volume; switch between "ATM ±12" and "full chain"
- The full chain uses Alpaca contract metadata to fetch every active strike for the expiration, then fills in quotes and Greeks from snapshots
- Implied volatility smile (calls/puts) and ATM IV term structure (ATM IV across expirations)
- ATM contract daily bars (closing prices of the call/put closest to ATM, 1M / 3M / 6M)
- The full chain shows open interest (`open_interest`) and auto-centers on the ATM row after switching
- **Options strategy desk**: 11 strategies — long call/put, bull call spread, bear put spread, long straddle/strangle, bear call spread, bull put spread, iron condor, covered call / protective put
- Bear call spread, bull put spread, iron condor and covered call are **credit strategies** (net premium received), and the payoff chart is computed in the credit direction; covered call / protective put need 100 shares of the underlying per contract, and the stock leg only appears in the payoff chart, not in the order
- Payoff at expiration, max profit/loss, breakevens, net premium
- Single-leg orders and Alpaca Level 3 `mleg` multi-leg combo orders, submitted to the paper account
- Option positions, closing, and order status sync
- When same-day expiries have no Greeks, the UI says so and prefers an expiration that does
- **Price alerts / new-news prompts**: alert rules live only in local `localStorage` (Alpaca has no alert API); while any page is open they are checked every 60 seconds against delayed quotes, fire a toast and can optionally raise a system notification. News is polled incrementally through `/api/news` and only shows a "new articles" prompt on the stock and watchlist pages — it never auto-refreshes the list

![Options strategy desk](docs/screenshot-options.png)

### Crypto
- Dedicated crypto page: BTC/ETH/SOL/AVAX/DOGE/LINK/LTC/BCH/UNI/AAVE
- 24/7 snapshots, change, bid/ask, 24h OHLC, volume
- 1D/1W/1M/3M/6M/1Y candles
- Market / limit / stop-limit orders, by quantity or amount, GTC/IOC
- Crypto positions, closing and order list; about $10 minimum per order
- 24/7 paper trading, no real money involved

![Crypto market](docs/screenshot-crypto.png)

### Watchlist
- Multiple lists saved in your Alpaca account (create, rename, delete)
- Search to add, remove, one-click add from popular stocks
- Live price, change, day range / previous close, volume, 30-day mini trend

### Portfolio
- Account equity curve (1D/1W/1M/3M/1Y/ALL)
- Allocation donut chart (positions + cash)
- Position detail: cost, current price, market value, unrealized P&L, today's change, weight
- Concentration, margin used, account activities (fills/dividends)

### Orders
- Stocks: market, limit, stop, stop-limit, trailing stop
- Options: single leg and Level 3 multi-leg combos, limit/market
- Crypto: market, limit, stop-limit, GTC/IOC
- Quantity or amount (stock market buys / crypto), DAY/GTC/OPG/CLS/IOC/FOK
- Extended hours, fractional-share limits, order classes (simple / bracket / OCO / OTO), client_order_id, allow short
- Modify/cancel open orders, order history, fill details (fills/dividends/interest, filterable by date range)
- Look up an order by client order id
- Order update WebSocket: fills, partial fills, cancels, rejects

### Account
- Account status, buying power breakdown, margin, PDT, options level, crypto status
- Account configuration switches (no shorting / fractional / overnight / suspend trading / max leverage), one field at a time with a confirmation prompt
- Realized P&L (estimated with average-cost accounting from activity records, including dividends and interest; 30 days / 90 days / 1 year / 2 years)
- Trading calendar
- One-click jump to the separate "Data & API" page

### Data & API
- A dedicated Alpaca capability matrix: market data, options, trading, tools
- The current status of every capability (Available / Delayed / Limited / Partial / Not wired)
- Live status cards for the quote stream, order stream, market status and account permissions
- Notes on data delay, price adjustment and missing fundamentals
- Condition code / exchange code metadata (trade and quote condition codes, Tape A/B/C)
- System environment and the API docs link

![Data & API](docs/screenshot-data.png)

## Architecture

```text
Browser (Preact + HTM + ECharts, local vendor files, no build step)
        │  REST /api/*            WebSocket /ws/market, /ws/orders
        ▼
FastAPI (single process)
  ├─ market.py    quotes, bars, analysis, news, corporate actions, screener, crypto
  ├─ options.py   expirations, option chain, Greeks/IV, option orders, option positions
  ├─ crypto.py    crypto quotes, bars, orders, positions
  ├─ trading.py   account, positions, orders, activities, watchlists, portfolio history
  ├─ streams.py   shared delayed SIP quote stream + order update stream
  ├─ analysis.py  returns, volatility, Beta, Sharpe, drawdown, signals
  ├─ alpaca_api.py REST client, caching, field normalization
  └─ cache.py     TTL cache
        │
        ▼
Alpaca Paper Trading + Market Data (REST / WebSocket)
```

### Live quote design

- Each service process keeps **one** upstream delayed SIP WebSocket that all browsers share.
- Upstream only pushes `trades` for every subscribed symbol; only the focused symbol additionally subscribes to `quotes` and `bars`, to stay under Alpaca's subscription limits (the code caps it at 28 symbols plus 2 extra subscriptions for the focused symbol).
- Quotes are coalesced server-side into batched `ticks` roughly every 400 ms before being sent down, so high-frequency quotes do not overwhelm the UI.
- The focused symbol also receives recent trade prints.
- The browser opens a single `/ws/market` connection and adds/removes subscriptions as pages change.
- The order update stream `/ws/orders` pushes Alpaca trade_updates events.
- The crypto page uses a separate `/ws/crypto`: again a single upstream connection per process, reference-counted per browser subscription, with exponential backoff on reconnect (1/2/4 → 30 s); 15-second snapshot and 30-second bar polling stay as a fallback.
- Subscription deltas, reconnect backoff, symbol sanitization and the trade window are pure functions in `app/stream_logic.py`, so those decisions can be changed without connecting upstream — `tests/test_stream_logic.py` covers them directly, and the hub thread only does I/O.
- The news stream (`wss://.../v1beta1/news`) authenticates and subscribes fine on this account but never pushes anything, so it was replaced with 60-second incremental polling of `/api/news`. Do not retry the WebSocket.

## Implementation decisions (read before changing)

These are not style preferences; they are decisions made after hitting real problems. Read the corresponding source before changing anything.

### Backend

- Quotes always go through `data_get` (`data.alpaca.markets`) and trading through `trading_get` / `trading_send` (`paper-api.alpaca.markets`); failures raise `UpstreamError`, which the route layer turns into an `HTTPException`.
- All external data goes through `cache.get_or_set(key, ttl, loader, stale_ttl=...)`; never call upstream directly from a route. The cache has a 2048-entry LRU cap (`app/cache.py`) and evicts the least recently used entry when full.
- Fields are normalized with `normalize_bar` / `normalize_order` / `normalize_position` / `normalize_snapshot` — do not invent a second naming scheme.
- Historical bar requests **do not send `end`**: the current subscription returns 403 for "most recent SIP data", and omitting `end` lets Alpaca cut the range at the allowed delay boundary.
- Bars are paginated with a token and `_paged_bars` follows at most 10 pages; without it, 30-minute/hourly bars only return the first page.
- Daily and longer use `adjustment=all` (split/dividend adjusted), intraday uses `raw`.
- 1D starts at 04:00 New York time on the current day (including pre-market and after hours), and the chart shades those regions with `markArea`.
- A snapshot's `dailyBar` can still be the previous trading day intraday, so the stock page derives today's open/high/low/volume/VWAP from the 1D minute bars (`_today_session_stats`) and labels them "as of … ET".
- Historical trades/quotes force `feed=iex` + `sort=desc`, because the current subscription has no real-time SIP; IEX is not consolidated SIP, and the UI must keep saying so.
- Exactly one Uvicorn worker: the quote hub and order stream hub are per-process singletons, and multiple workers would each open their own upstream connection.
- For `mleg`, `limit_price` is the **positive per-share net price** of the combo (absolute value): credit combos (iron condor, credit spreads) also send a positive number, and the direction comes from each leg's `side`. Verified on the paper account on 2026-11-06: a 4-leg credit iron condor sent with `99.00` came back `accepted`, while a negative value is rejected by `OptionOrderInput`'s `gt=0`. Do not send a negative sign the way some brokers expect.

### Frontend

- Templates use `` html`...` `` instead of JSX, and closing tags are written as `<//>`.
- Async data uses `useAsync(loader, deps, { pollMs, enabled })`; requests use `api(path, { method, body })`; global state uses `useStore()` + `refreshTrading()`.
- Base UI components come from `static/js/ui.js`: `PageHead` / `Card` / `Badge` / `Empty` / `ErrorBanner` / `LoadingRow` / `Modal`.
- Colors only use CSS variables (`var(--surface)` and friends); never hardcode light/dark values.
- A new ECharts chart must use `chartColors(theme)` from `charts.js` and include `theme` in its dependencies, otherwise it will not repaint when the theme changes.
- Single-column grid containers must declare `grid-template-columns: minmax(0, 1fr)`: with only `display: grid` the column width is `auto`, the inner ECharts canvas stretches it to its wide-screen initial width, the container width never changes so `ResizeObserver` never fires `chart.resize()`, and shrinking the window to mobile leaves a horizontal overflow that cannot heal itself.
- A new route must be registered in both `static/js/router.js` (`known` / `parseRoute`) and `static/js/app.js` (`Page` / `TITLES`).
- The router only scrolls to the top when the page/symbol changes; do not `scrollTo(0)` on every `hashchange`, or tab switches will jump to the top.
- Do not add top-level navigation items: mobile already has 7 nav entries, so new features belong in stock tabs, cards or secondary entry points.
- Multi-leg options use `order_class=mleg` + `legs[]` + a net combo limit price, where `qty` is the number of strategy units and each leg uses `ratio_qty`; single legs still go through the regular `/v2/orders`, where `qty` is the number of contracts.

## Alpaca API usage

| Capability | How it is used | Current account |
| --- | --- | --- |
| Account / configuration | `GET /v2/account`, `/v2/account/configurations` | Available |
| Positions / closing | `GET /v2/positions`, `DELETE /v2/positions/{symbol}` | Available |
| Orders | `GET/POST/PATCH/DELETE /v2/orders`, cancel-all | Available |
| Portfolio history | `GET /v2/account/portfolio/history` | Available |
| Account activities | `GET /v2/account/activities` | Available |
| Watchlists | `/v2/watchlists` CRUD | Available |
| Asset search | `GET /v2/assets` | Available (about 14,000 active US stocks) |
| Company logos | `GET /v1beta1/logos/{symbol}` | 403 on the current subscription; the UI falls back to a public CDN |
| Stock snapshots | `GET /v2/stocks/snapshots` (`delayed_sip`) | Available, about 15 minutes delayed |
| Historical bars | `GET /v2/stocks/bars` (1Min–1Week, SIP) | Available |
| Live quote stream | `wss://stream.data.alpaca.markets/v2/delayed_sip` | Available, delayed |
| Real-time SIP | real-time snapshots / stream | Not allowed on the current subscription (403) |
| News | `GET /v1beta1/news` (full text, images) | Available |
| Screener | `most-actives`, `movers` | Available |
| Corporate actions | `GET /v1beta1/corporate-actions` | Available |
| Option snapshots | `GET /v1beta1/options/snapshots/{symbol}` | Available (OPRA, with Greeks/IV) |
| Option contracts | `GET /v2/options/contracts` | Available (`status=active`; the full chain uses it to get every strike) |
| Historical option bars | `GET /v1beta1/options/bars` | Available (`1Day`, up to 4 contracts) |
| Historical stock trades / quotes | `GET /v2/stocks/trades`, `/v2/stocks/quotes` | Available, `feed=iex` only (real-time SIP is 403) |
| Condition / exchange metadata | `/v2/stocks/meta/conditions/{trade,quote}`, `/v2/stocks/meta/exchanges` | Available; condition codes require `tape` |
| Option orders | `POST /v2/orders` (single leg / `mleg` multi-leg) | Available, Level 3 |
| Crypto quotes | `/v1beta3/crypto/us/snapshots/bars` | Available (10 pairs) |
| Crypto orders | `POST /v2/orders` | Available, paper account; about $10 minimum per order |
| Market clock / calendar | `/v2/clock`, `/v2/calendar` | Available |
| Forex | `/v1beta1/forex/*` | Insufficient permissions (403) |

## Running locally

```powershell
cd D:\minitrade
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Then open <http://127.0.0.1:8000>. API docs: <http://127.0.0.1:8000/api/docs>.

Run **exactly one Uvicorn worker**, otherwise every process opens its own upstream quote connection.

### Restarting the service

```powershell
$pid = (Get-NetTCPConnection -LocalPort 8000 -State Listen).OwningProcess
Stop-Process -Id $pid -Force
Start-Sleep -Seconds 1

$out = Join-Path $env:TEMP 'minitrade-server.out.log'
$err = Join-Path $env:TEMP 'minitrade-server.err.log'
Start-Process -FilePath 'D:\minitrade\.venv\Scripts\python.exe' `
  -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' `
  -WorkingDirectory 'D:\minitrade' -WindowStyle Hidden `
  -RedirectStandardOutput $out -RedirectStandardError $err
```

### Connection check

```powershell
python test_alpaca_connection.py
```

The script only reads the paper account keys from `.env` and prints the account status and the market clock. It never prints the keys and never places an order.

## Configuration

`.env` in the project root:

```text
ALPACA_API_KEY=...
ALPACA_SECRET_KEY=...
```

- The trading client is hardwired to `https://paper-api.alpaca.markets`; there is no live switch in the code.
- Keys only exist in the server process and are never sent to the browser.
- `.env`, `.venv` and `__pycache__` are ignored by `.gitignore`.

## Project structure

```text
.
├── app/
│   ├── main.py          # FastAPI entry point, static assets, logo proxy, security headers
│   ├── config.py        # constants, credential loading, symbol validation
│   ├── cache.py         # TTL cache
│   ├── alpaca_api.py    # REST requests, normalization, assets/snapshots/search
│   ├── analysis.py      # technical indicators and risk metrics
│   ├── market.py        # quotes, bars, news, corporate actions, screener
│   ├── options.py       # option chain, Greeks, option orders
│   ├── crypto.py        # crypto quotes, bars, orders, positions
│   ├── trading.py       # account, orders, positions, watchlists, activities
│   ├── streams.py       # quote stream and order update stream
│   ├── stream_logic.py  # pure stream functions (delta subscription / backoff / symbol cleanup / trade window)
│   └── crypto_stream.py # crypto quote stream (single upstream connection + /ws/crypto)
├── static/
│   ├── index.html
│   ├── css/styles.css
│   ├── js/
│   │   ├── app.js          # router shell, sidebar, topbar, ticker, error boundary
│   │   ├── router.js       # hash router
│   │   ├── store.js        # global state and account/watchlist refresh
│   │   ├── api.js          # fetch wrapper
│   │   ├── hooks.js        # useAsync / useNow / useDebounced
│   │   ├── stream.js       # browser-side quote stream singleton
│   │   ├── charts.js       # ECharts charts and theme colors
│   │   ├── indicators.js   # SMA/EMA/BOLL/RSI/MACD/ATR
│   │   ├── payoff.js       # pure option payoff functions (shared by the browser and node tests)
│   │   ├── options-strategy.js # options strategy desk and option positions
│   │   ├── news.js         # incremental news watch (merged requests, counts only)
│   │   ├── alerts.js       # price alert localStorage and trigger checks
│   │   ├── alert-rules.js  # pure price alert rules
│   │   ├── ui.js / icons.js / theme.js / utils.js
│   │   ├── components/     # search / trade-ticket / watch-star / price-alerts
│   │   └── pages/          # market / crypto / stock / watchlist / portfolio / orders / account / data
│   └── vendor/          # local Preact / HTM / ECharts dependencies
├── tests/
│   ├── conftest.py      # blocks real network, fake upstream, TestClient
│   ├── test_*.py        # offline backend regression
│   └── js/*.test.mjs    # pure frontend logic (node --test)
├── docs/                # screenshots
├── requirements.txt
├── requirements-dev.txt # pytest + httpx
├── package.json         # only for "type": "module"; no build step
├── test_alpaca_connection.py
└── README.md
```

## Main API routes

```text
GET  /api/overview                 aggregated market overview
GET  /api/clock, /api/calendar     clock and calendar
GET  /api/quotes?symbols=&sparkline=
GET  /api/search?q=
GET  /api/stocks/{symbol}/summary
GET  /api/stocks/{symbol}/bars?range=
GET  /api/stocks/{symbol}/trades?limit=        IEX trades
GET  /api/stocks/{symbol}/quotes?limit=        IEX historical quotes (no limit returns the latest quote)
GET  /api/stocks/{symbol}/actions
GET  /api/stocks/{symbol}/options/expirations
GET  /api/stocks/{symbol}/options/contracts?expiration=
GET  /api/stocks/{symbol}/options/chain?expiration=&full=
GET  /api/stocks/{symbol}/options/history?contracts=&range=
GET  /api/stocks/{symbol}/options/iv-term?expirations=
POST /api/stocks/{symbol}/options/orders        single-leg / mleg option orders
GET  /api/stocks/{symbol}/options/positions
GET  /api/crypto/markets                       crypto market
GET  /api/crypto/bars?symbol=&range=
POST /api/crypto/orders                        paper crypto orders
GET  /api/news?symbols=&limit=&content=
GET  /api/market/movers, /api/market/actives, /api/market/crypto
GET  /api/market/meta/conditions, /api/market/meta/exchanges
GET  /api/account, /api/account/config, /api/account/history
PATCH /api/account/config          account configuration (whitelisted fields)
GET  /api/account/realized-pnl     realized P&L by symbol (derived)
GET  /api/positions, DELETE /api/positions/{symbol}
GET/POST/PATCH/DELETE /api/orders
GET  /api/orders/by-client-id/{client_order_id}
GET  /api/activities?types=&limit=&after=&until=&page_token=
GET/POST/PUT/DELETE /api/watchlists...
WS   /ws/market
WS   /ws/orders
```

## Tests

### Automated regression (offline, seconds)

```powershell
python -m pip install -r requirements-dev.txt   # test-only: pytest + httpx
.\.venv\Scripts\python.exe -m pytest            # 189 backend tests
node --test "tests/js/*.test.mjs"               # 35 frontend logic tests
```

Neither needs `.env`, a running service or network access. CI (`.github/workflows/tests.yml`) runs the same two commands on push and PR.

- `tests/conftest.py` intercepts every `requests.Session.request`, so an unmocked upstream call fails loudly instead of silently reaching the network and placing orders.
- Each test replaces `data_get` / `trading_get` / `trading_send` with a fake upstream and asserts only field shapes and business rules.
- Coverage: order validation and sellable quantity, option order payloads (single leg / mleg / OCC parsing), pure stream logic, realized P&L derivation, bar pagination and merging, field normalization, route status codes and parameter passthrough, option payoff curves, price alert rules.
- **Do not assert live prices, contract counts or article counts**: the fake upstream is built from Alpaca field names, so when you change a normalized field you must update `tests/test_normalize.py` too, otherwise the tests rot together with the real response.
- After changing `_validate_order` / `normalize_*` / `_paged_*` / `_derive_realized` or their routes, run pytest before starting the service.

### Browser checks

Playwright is available locally for page verification (it can also collect console errors, which makes it more reliable than screenshots):

```js
const { chromium } = require('D:/nodejs/node_modules/playwright');
// page.on('console' / 'pageerror') collects errors
// page.on('response', r => r.status() >= 400 && ...) catches failed requests
// page.screenshot({ path }) for screenshots; page.locator(...).count() asserts elements
```

Chromium is installed under `%LOCALAPPDATA%\ms-playwright`. Check at least desktop 1600×1200 and mobile 390×844 once each, assert `document.documentElement.scrollWidth - clientWidth === 0` (no horizontal overflow), and confirm it is still 0 after shrinking a wide window down to 390px.

### Smoke checks already performed

- All REST routes return 200 and the core pages raise no browser console errors
- The full path: search → stock → buy modal → submit a limit order → cancel
- Options strategy desk → single-leg / multi-leg mleg submission → cancel
- Iron condor (4-leg credit mleg) → submit → look up by client id → cancel → no leftover position (2026-11-06)
- Crypto page → submit a limit order → cancel; minimum amount validation
- 1D/5D/1M/3M/6M/1Y candles, MA/BOLL/RSI/MACD, option chain and IV smile
- Option contract metadata / full chain (open interest + ATM auto-centering) / historical option bars / ATM contract daily chart / ATM IV term structure
- IEX historical trades and quotes; condition code and exchange metadata
- Account configuration PATCH → GET to confirm → restore; invalid OCO/OTO combos return 422; lookup by client id + cancel
- Activities type/date filtering, realized P&L (including a unit test with 7 synthetic fills)
- Desktop 1600px and mobile 390px layouts
- Market, watchlist, portfolio, orders, account, analysis, news, dividends & splits, option chain and crypto pages
- All 13 routes (including the 6 stock tabs) show no console errors, failed requests or 404 text on desktop or mobile
- After shrinking from 1600px to 390px, `documentElement` horizontal overflow is 0 and the ECharts canvas follows

## Known limitations

1. **Delayed quotes**: the current Alpaca subscription is delayed SIP, about 15 minutes; real-time SIP needs higher data permissions.
2. **Snapshot daily bar**: Alpaca's `dailyBar` can still be the previous trading day intraday, so the stock page derives today's open/high/low/volume from minute bars in real time; before the minute bars arrive it shows the previous trading day and labels it "Prev".
3. **Options**: single-leg and multi-leg paper orders are supported; same-day expiries may have no Greeks/IV, and deep ITM/OTM contracts may be missing them too.
4. **Fundamentals**: Alpaca does not provide market cap, P/E, earnings or company profiles, and this terminal does not invent them.
5. **Forex**: the current account lacks permission.
6. **Fractional shares / extended hours**: Alpaca's rules apply (fractional = market + DAY; extended hours = limit + DAY + whole shares; bracket orders are buy-only).
7. **Single process**: the quote hub and order stream are per-process singletons, so a single worker is required.
8. **Company logos**: Alpaca's logo endpoint needs extra data permissions and returns 403 on the current subscription; the UI falls back to a public CDN, and white-on-white brand marks are inverted or replaced with a letter card.
9. **Crypto trading**: the paper account supports 10 pairs; Alpaca requires roughly $10 minimum per order, validated in both the frontend and the backend.
10. **Learning only**: indicators and signals only describe past price behavior and are not investment advice.
11. **IEX trades/quotes are incomplete**: without real-time SIP, historical trades/quotes can only come from IEX, which is not consolidated SIP market-wide data. The UI says so; do not treat it as authoritative tape.
12. **Condition codes need a tape**: Alpaca's `/v2/stocks/meta/conditions` returns 404, so you must use `/v2/stocks/meta/conditions/{trade|quote}` with `tape=A|B|C`; the local endpoint wraps this and defaults to `trade` + `C`.
13. **Realized P&L is an estimate**: activities carry no cost basis, so `/api/account/realized-pnl` derives it from FILL records with average-cost accounting, windowed by month and excluding fees/taxes; when an entry cost is missing inside the window it returns `null` with an explanation instead of guessing.
14. **OCO/OTO limits**: the parent order must be market/limit, OCO needs both take-profit and stop-loss, and OTO needs at least one exit. These are local validations that avoid sending ambiguous combos to Alpaca.
15. **Options on dotted symbols are rejected**: Alpaca's OCC root drops the dot (`BRKB261120C00200000`) while the URL symbol keeps it (`BRK.B`), so the root comparison returns 422. Fixing it needs a root→symbol mapping covering `BRK.B` / `BF-B`.
16. **Price alerts depend on delayed quotes**: `/api/quotes` is about 15 minutes behind and is only checked every 60 seconds while the page is open, so it is not a real-time stop-loss tool.
17. **News is not pushed in real time**: see the last item of "Live quote design"; it uses 60-second incremental polling, and the watchlist "new articles" prompt works the same way.
18. **The full chain is long**: `chain?full=true` can return 80–100 rows per side, which scrolls inside `.option-scroll` with `max-height: 440px` (with ATM auto-centering). Do not remove the `max-height`, or the page will blow up.
19. **The equity curve is sparse**: a paper account only has data points after it was created; when equity stays flat the curve is nearly a horizontal line, which is normal.
20. **Watchlists are eventually consistent**: the list endpoint does not return assets, so details are fetched one by one after loading, and adds/removals can take 1–2 seconds to show up.
21. **Mobile tables**: the watchlist page uses `.table-cards`, where each row becomes a two-column card at <=680px and the column name comes from `data-label`, so no information is lost; other tables (market snapshot, movers, positions, order history) still hide secondary columns or scroll horizontally. When you give a new table a card layout, remember to add both the `table-cards` class and a `data-label` on every `td`.

## Possible follow-ups

There are no pending development tasks. What remains needs an external dependency:

- **Fundamental data**: Alpaca does not provide market cap / P/E / earnings, so this would mean integrating Polygon or FMP, which adds an external dependency and key management.

## Development discipline

- **Never go live**: the trading endpoint is fixed to `paper-api.alpaca.markets` and there is no live switch in the code.
- **Never fill 403/404 capabilities with fake data** (forex, real-time SIP, OTC, auctions, news stream): if it cannot be fetched, show the limitation honestly.
- **Use limit orders far from the market for test orders**, cancel them right after submitting, and confirm no open order or position is left behind at the end of every test.
- **Do not batch-edit JS/CSS with PowerShell `Get-Content` / `Set-Content`**: the project is UTF-8 and that mangles non-ASCII characters. Edit with a real editor instead.
- **Do not modify `.env`**, and never let keys appear in logs, screenshots or docs.
- A change should touch only the 3–5 files it needs; no drive-by refactors or renames.

## Security

- Every Alpaca request is proxied by the local backend, so the browser never gets the API keys.
- The logo proxy only accepts valid stock symbols.
- News HTML is stripped of tags server-side and rendered as plain text.
- Responses include `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`.

## License

A learning project, provided without warranty. Alpaca accounts and data are governed by Alpaca's terms of service.
