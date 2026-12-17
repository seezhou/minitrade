import { useMemo, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, SESSION_LABEL } from "../utils.js";
import { useAsync, useDocumentTitle } from "../hooks.js";
import { useStore } from "../store.js";
import { navigate } from "../router.js";
import { Icon } from "../icons.js";
import { PageHead, Card, Badge, ErrorBanner, StatusDot } from "../ui.js";

const DATA_GROUPS = [
  {
    title: "Market data",
    icon: "market",
    subtitle: "Prices, candles, news and market screeners",
    items: [
      { name: "Stock snapshots", status: "Available", tone: "green", note: "Last trade, bid/ask, intraday OHLC, volume and VWAP." },
      { name: "Historical candles", status: "Available", tone: "green", note: "From 1-minute to weekly bars; daily and longer are adjusted for splits and dividends, up to 5 years." },
      { name: "Live quote stream", status: "Delayed", tone: "amber", note: "A shared delayed SIP WebSocket, about 15 minutes; one connection serves every page." },
      { name: "Real-time SIP", status: "Limited", tone: "amber", note: "The current subscription cannot query the most recent SIP data; a higher Alpaca data plan is required." },
      { name: "News", status: "Available", tone: "green", note: "Alpaca News API, with summaries, full text, images and related symbols." },
      { name: "Screener", status: "Available", tone: "green", note: "Most active, top gainers and top losers from the Alpaca Screener." },
      { name: "Corporate actions", status: "Available", tone: "green", note: "Cash dividends, splits, mergers and more, covering the last 1–10 years." },
      { name: "Crypto", status: "Available", tone: "green", note: "Snapshots, historical candles and paper orders for 10 pairs." },
      { name: "Forex", status: "Unavailable", tone: "neutral", note: "The current account lacks permission (403); the UI shows no fake data." },
    ],
  },
  {
    title: "Options analytics",
    icon: "layers",
    subtitle: "OPRA snapshots, Greeks and implied volatility",
    items: [
      { name: "Option expirations", status: "Available", tone: "green", note: "Nearest expirations parsed from option snapshots, cached for 15 minutes." },
      { name: "Option chain", status: "Available", tone: "green", note: "Fetched by expiration and by strikes near the spot price, to keep the chain light." },
      { name: "Greeks / IV", status: "Available", tone: "green", note: "Delta, Gamma, Theta, Vega, Rho and implied volatility." },
      { name: "0DTE Greeks", status: "Partial", tone: "amber", note: "Same-day contracts often have no Greeks/IV; the page says so and skips them." },
      { name: "Option orders", status: "Available", tone: "green", note: "Level 3 single-leg and multi-leg mleg orders; limit or market, paper account." },
    ],
  },
  {
    title: "Trading & account",
    icon: "briefcase",
    subtitle: "Trading, orders and history for the paper account",
    items: [
      { name: "Account & balances", status: "Available", tone: "green", note: "Cash, equity, buying power, margin, PDT and options level." },
      { name: "Positions / closing", status: "Available", tone: "green", note: "Reads positions, and supports closing one symbol or everything." },
      { name: "Full order lifecycle", status: "Available", tone: "green", note: "Stock, option and crypto orders; replace, cancel and cancel-all." },
      { name: "Order update stream", status: "Available", tone: "green", note: "Alpaca trade_updates WebSocket, pushing fills, cancels and rejects." },
      { name: "Portfolio history", status: "Available", tone: "green", note: "Equity curve from 1D to ALL, including extended-hours valuations." },
      { name: "Account activities", status: "Available", tone: "green", note: "Fills, dividends, interest and other activity records." },
    ],
  },
  {
    title: "Tools & search",
    icon: "search",
    subtitle: "Watchlists, asset directory, calendar and infrastructure",
    items: [
      { name: "Watchlists", status: "Available", tone: "green", note: "Saved in your Alpaca account, with full CRUD across multiple lists." },
      { name: "Asset search", status: "Available", tone: "green", note: "About 14,000 active US stocks, sorted by symbol or name, with snapshots." },
      { name: "Market clock", status: "Available", tone: "green", note: "Open/closed status and the next open/close." },
      { name: "Trading calendar", status: "Available", tone: "green", note: "Trading days, open/close times and early-close flags." },
      { name: "Logo proxy", status: "Available", tone: "green", note: "Prefers Alpaca logos, falls back to a public CDN when the subscription does not allow it, and to a themed letter card on failure." },
    ],
  },
];

function MarketMetaCard() {
  const [tape, setTape] = useState("C");
  const tradeQuery = useAsync(() => api(`/api/market/meta/conditions?ticktype=trade&tape=${tape}`), [tape]);
  const quoteQuery = useAsync(() => api(`/api/market/meta/conditions?ticktype=quote&tape=${tape}`), [tape]);
  const exchangesQuery = useAsync(() => api("/api/market/meta/exchanges"), []);
  const tradeItems = tradeQuery.data?.items || [];
  const quoteItems = quoteQuery.data?.items || [];
  const exchanges = exchangesQuery.data?.items || [];
  const error = tradeQuery.error || quoteQuery.error || exchangesQuery.error;

  const conditionsTable = (items) => html`<div class="table-wrap" style="max-height:200px;overflow:auto"><table class="table">
    <thead><tr><th>Code</th><th>Meaning</th></tr></thead>
    <tbody>${items.map((item) => html`<tr>
      <td><b>${item.code === " " ? "blank" : item.code}</b></td>
      <td class="text-muted">${item.name}</td>
    </tr>`)}</tbody>
  </table></div>`;

  return html`<${Card}>
    <div class="card-head" style="flex-wrap:wrap">
      <div class="row" style="gap:9px">
        <span class="empty-icon" style="width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2);color:var(--muted-2)"><${Icon} name="filter" size=${16} /></span>
        <div><div class="card-title">Condition codes / exchange metadata</div><div class="card-sub">Meanings of the condition codes and exchange codes in trades and quotes, from Alpaca reference data · Tape A=NYSE / B=Nasdaq / C=CTA</div></div>
      </div>
      <div class="row" style="gap:6px">
        <span class="text-xs text-muted">Tape</span>
        <div class="seg">
          ${["A", "B", "C"].map((item) => html`<button class=${cls(tape === item && "active")} onClick=${() => setTape(item)} title=${`Tape ${item}`}>${item}</button>`)}
        </div>
      </div>
    </div>
    <div class="card-body">
      ${error && html`<${ErrorBanner} message=${error} onRetry=${() => { tradeQuery.reload(); quoteQuery.reload(); exchangesQuery.reload(); }} />`}
      <div class="grid grid-2" style="gap:14px">
        <div>
          <div class="card-title" style="margin-bottom:6px">Trade condition codes <${Badge}>${tradeItems.length}<//></div>
          ${tradeItems.length ? conditionsTable(tradeItems) : html`<div class="text-sm text-muted">No condition codes were returned.</div>`}
        </div>
        <div>
          <div class="card-title" style="margin-bottom:6px">Quote condition codes <${Badge}>${quoteItems.length}<//></div>
          ${quoteItems.length ? conditionsTable(quoteItems) : html`<div class="text-sm text-muted">No condition codes were returned.</div>`}
        </div>
      </div>
      <div class="divider" />
      <div class="row-between">
        <div><div class="card-title">Exchange codes</div><div class="card-sub">Used to read the x field on trades and the bx / ax fields on quotes</div></div>
        <${Badge} tone="neutral">${exchanges.length} total<//>
      </div>
      ${exchanges.length ? html`<div class="table-wrap" style="max-height:220px;overflow:auto;margin-top:8px"><table class="table">
        <thead><tr><th>Code</th><th>Exchange</th></tr></thead>
        <tbody>${exchanges.map((item) => html`<tr><td><b>${item.code}</b></td><td class="text-muted">${item.name}</td></tr>`)}</tbody>
      </table></div>` : html`<div class="text-sm text-muted" style="margin-top:8px">No exchange list was returned.</div>`}
      <div class="text-xs text-muted" style="margin-top:8px;line-height:1.6">Condition codes are grouped by tape: A is the NYSE group, B is the Nasdaq group and C is the consolidated CTA tape. This project uses IEX for trades and quotes, not consolidated SIP.</div>
    </div>
  <//>`;
}

export function DataPage() {
  const store = useStore();
  const healthQuery = useAsync(() => api("/api/health"), []);
  useDocumentTitle("Data & API");

  const status = store.streamStatus || {};
  const orderStatus = store.orderStatus || {};
  const clock = store.overview?.clock;
  const session = clock?.is_open ? "Market open" : SESSION_LABEL[clock?.session] || "Closed";
  const optionsLevel = store.account?.options_trading_level ?? store.account?.options_approved_level;
  const counts = useMemo(() => {
    const all = DATA_GROUPS.flatMap((group) => group.items);
    return {
      total: all.length,
      available: all.filter((item) => item.status === "Available").length,
      limited: all.filter((item) => ["Delayed", "Limited", "Partial", "Not wired", "Unavailable"].includes(item.status)).length,
    };
  }, []);

  return html`<div>
    <${PageHead}
      eyebrow="Data sources · Alpaca API"
      title="Data & API capabilities"
      sub="The Alpaca capabilities this terminal actually calls, the current account permissions, and the delay and limits of each data source."
      actions=${html`<a class="btn btn-sm" href="/api/docs" target="_blank" rel="noreferrer"><${Icon} name="external" size=${13} />API docs</a><button class="btn btn-primary btn-sm" onClick=${() => healthQuery.reload()}><${Icon} name="refresh" size=${14} />Refresh status</button>`}
    />

    ${healthQuery.error && html`<${ErrorBanner} message=${healthQuery.error} onRetry=${healthQuery.reload} />`}

    <div class="grid grid-4 mb-12">
      <div class="card card-pad">
        <div class="eyebrow">Quote stream</div>
        <div class="row" style="margin-top:6px;gap:8px"><${StatusDot} status=${status} /><b style="font-size:15px">${status.state === "connected" ? "Connected" : status.state === "error" ? "Limited" : status.state === "reconnecting" ? "Reconnecting" : "Connecting"}</b></div>
        <div class="text-xs text-muted" style="margin-top:5px">${status.message || "Waiting for the quote stream status"}</div>
      </div>
      <div class="card card-pad">
        <div class="eyebrow">Order stream</div>
        <div class="row" style="margin-top:6px;gap:8px"><${StatusDot} status=${orderStatus} /><b style="font-size:15px">${orderStatus.state === "connected" ? "Connected" : "Connecting"}</b></div>
        <div class="text-xs text-muted" style="margin-top:5px">${orderStatus.message || "Waiting for the order stream status"}</div>
      </div>
      <div class="card card-pad">
        <div class="eyebrow">Current market</div>
        <div style="font-size:15px;font-weight:800;margin-top:6px">${session}</div>
        <div class="text-xs text-muted" style="margin-top:5px">${clock?.is_open ? `Next close ${fmt.time(clock?.next_close)} ET` : `Next open ${fmt.time(clock?.next_open)} ET`}</div>
      </div>
      <div class="card card-pad">
        <div class="eyebrow">Account permissions</div>
        <div style="font-size:15px;font-weight:800;margin-top:6px">Options Level ${optionsLevel ?? "—"}</div>
        <div class="text-xs text-muted" style="margin-top:5px">${store.account?.crypto_status ? `Crypto ${store.account.crypto_status}` : "Waiting for account data"} · ${store.account?.status || "—"}</div>
      </div>
    </div>

    <div class="data-layout">
      <div class="stack">
        ${DATA_GROUPS.map((group) => html`<${Card}>
          <div class="card-head">
            <div class="row" style="gap:9px">
              <span class="empty-icon" style="width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2);color:var(--muted-2)"><${Icon} name=${group.icon} size=${16} /></span>
              <div><div class="card-title">${group.title}</div><div class="card-sub">${group.subtitle}</div></div>
            </div>
            <${Badge} tone="neutral">${group.items.length} items<//>
          </div>
          <div class="card-body">
            <div class="api-matrix">
              ${group.items.map((item) => html`<div class="api-row">
                <b>${item.name}</b>
                <span><${Badge} tone=${item.tone}>${item.status}<//></span>
                <p>${item.note}</p>
              </div>`)}
            </div>
          </div>
        <//>`)}
        <${MarketMetaCard} />
      </div>

      <div class="stack">
        <${Card} className="card-pad">
          <div class="row-between"><div><div class="card-title">Data sources</div><div class="card-sub">Official Alpaca endpoints</div></div><${Icon} name="activity" size=${17} className="muted" /></div>
          <div class="key-stats" style="margin-top:12px">
            <div><span>Quotes</span><strong>Market Data API</strong></div>
            <div><span>Trading</span><strong>Paper Trading API</strong></div>
            <div><span>Real-time</span><strong>Delayed SIP</strong></div>
            <div><span>Delay</span><strong>About 15 minutes</strong></div>
            <div><span>Options</span><strong>OPRA Snapshots</strong></div>
            <div><span>News</span><strong>Alpaca News</strong></div>
          </div>
          <div class="divider" />
          <div class="text-sm text-muted" style="line-height:1.65">
            The browser never talks to Alpaca directly and never sees the API keys. Every request goes through the local FastAPI proxy, and the quote and order streams are shared backend connections that are fanned out to the browser.
          </div>
        <//>

        <${Card} className="card-pad">
          <div class="row-between"><div><div class="card-title">Capability stats</div><div class="card-sub">Covered by the current UI</div></div><${Badge} tone="green">${counts.available} available<//></div>
          <div class="metric-grid" style="grid-template-columns:1fr 1fr;margin-top:12px">
            <div class="metric"><span>Wired up</span><strong>${counts.total}</strong><small>data / trading capability entries</small></div>
            <div class="metric"><span>Available</span><strong class="positive">${counts.available}</strong><small>usable with the current permissions</small></div>
            <div class="metric"><span>Limited / partial</span><strong class="negative">${counts.limited}</strong><small>delayed, restricted or analysis-only</small></div>
            <div class="metric"><span>Data delay</span><strong>~15m</strong><small>delayed SIP consolidated quotes</small></div>
          </div>
        <//>

        <${Card} className="card-pad">
          <div class="card-title">Permission notes</div>
          <div class="stack-sm" style="margin-top:10px">
            <div class="modal-note">Real-time SIP needs a higher data subscription; this terminal uses delayed SIP, so every "live" update is about 15 minutes behind.</div>
            <div class="modal-note">Same-day expiring options may have no Greeks/IV, and deep ITM/OTM contracts may be missing them too.</div>
            <div class="modal-note">Alpaca does not provide market cap, P/E, earnings or company profiles; this terminal does not invent fundamentals.</div>
            <div class="modal-note">The forex endpoint currently returns 403; the UI keeps the status note and shows no fake data.</div>
          </div>
        <//>

        <${Card} className="card-pad">
          <div class="card-title">System & environment</div>
          <div class="key-stats" style="margin-top:10px">
            <div><span>Trading mode</span><strong>Paper</strong></div>
            <div><span>Service version</span><strong>${healthQuery.data?.version || "—"}</strong></div>
            <div><span>Quote feed</span><strong>Delayed SIP</strong></div>
            <div><span>Price adjustment</span><strong>Split / dividend adjusted</strong></div>
            <div><span>Run mode</span><strong>Single Uvicorn worker</strong></div>
            <div><span>API docs</span><strong><a href="/api/docs" target="_blank" rel="noreferrer">Open</a></strong></div>
          </div>
          <div class="divider" />
          <div class="text-xs text-muted" style="line-height:1.6">Quotes, news, options and corporate actions can be missing because of account permissions or timing; the UI says so explicitly instead of filling the gaps with fake data.</div>
        <//>

        <${Card} className="card-pad">
          <div class="card-title">Learning note</div>
          <p class="text-sm text-muted" style="line-height:1.7;margin-top:8px">These capabilities are here to show how market data is organized and how orders flow. They are not investment advice. Delayed quotes are fine for learning market structure, not for second-by-second trading decisions.</p>
          <button class="btn btn-sm btn-block" style="margin-top:10px" onClick=${() => navigate("/account")}>Back to account <${Icon} name="chevronRight" size=${12} /></button>
        <//>
      </div>
    </div>
  </div>`;
}
