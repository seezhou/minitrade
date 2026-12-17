import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, toneClass } from "../utils.js";
import { useAsync, useDocumentTitle } from "../hooks.js";
import { useLive } from "../stream.js";
import { loadWatchlists, notify, openSearch, openTrade, refreshTrading, useStore } from "../store.js";
import { navigate, stockPath } from "../router.js";
import { Icon } from "../icons.js";
import { PageHead, Card, Badge, Empty, ErrorBanner, Skeleton, LoadingRow, Logo, RangeBar, Tabs } from "../ui.js";
import { PriceChart, CompareChart, IVSmileChart, OptionTermChart, OptionHistoryChart } from "../charts.js";
import { OptionsStrategy, OptionPositions } from "../options-strategy.js";
import { WatchStar } from "../components/watch-star.js";
import { PriceAlertButton } from "../components/price-alerts.js";
import { useNewsWatch } from "../news.js";

const RANGES = ["1D", "5D", "1M", "3M", "6M", "1Y", "5Y"];
const RANGE_SESSIONS = { "1M": 21, "3M": 63, "6M": 126, "1Y": 252 };
const TABS = [
  { key: "overview", label: "Overview" },
  { key: "analysis", label: "Analysis" },
  { key: "news", label: "News" },
  { key: "actions", label: "Dividends & splits" },
  { key: "options", label: "Option chain", options: true },
  { key: "orders", label: "Orders" },
];

function liveValue(snapshot, tick, key, fallback) {
  const value = tick?.[key];
  if (value != null) return value;
  if (snapshot?.[key] != null) return snapshot[key];
  return fallback;
}

function livePrice(snapshot, tick) {
  return tick?.price ?? snapshot?.price ?? null;
}

export function StockPage({ symbol, tab = "overview" }) {
  const store = useStore();
  const activeTab = TABS.some((item) => item.key === tab) ? tab : "overview";
  const [range, setRange] = useState("1D");
  const [chartType, setChartType] = useState("candle");
  const [indicators, setIndicators] = useState({ ma: true, boll: false, rsi: false, macd: false });
  const [chartBars, setChartBars] = useState([]);
  const lastBarTime = useRef(null);
  const [chartLive, setChartLive] = useState({ price: null, ts: null });
  const lastChartLiveAt = useRef(0);

  const summaryQuery = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/summary`), [symbol]);
  const barsQuery = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/bars?range=${range}`), [symbol, range]);
  const newsQuery = useAsync(
    () => api(`/api/news?symbols=${encodeURIComponent(symbol)}&limit=16&content=true`),
    [symbol],
  );
  const { ticks, trades, status } = useLive([symbol], { focus: true });
  // Alpaca's news websocket accepts auth/subscribe but pushes nothing on this account,
  // so "new news" is an incremental poll. It only raises a prompt, never auto-refreshes.
  const newsLive = useNewsWatch([symbol], { filter: symbol });

  const summary = summaryQuery.data;
  const asset = summary?.asset;
  const snapshot = summary?.snapshot;
  const analysis = summary?.analysis;
  const tick = ticks[symbol] || {};
  const price = livePrice(snapshot, tick);
  const previousClose = snapshot?.previous_close;
  const session = snapshot?.session;
  const hasSession = Boolean(session);
  const change = price != null && previousClose ? price - previousClose : snapshot?.change;
  const changePct = change != null && previousClose ? change / previousClose : snapshot?.change_pct;
  const tradesAscending = trades.slice().sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  useDocumentTitle(asset ? `${symbol} ${asset.name || ""}` : symbol);

  useEffect(() => {
    loadWatchlists();
  }, []);

  useEffect(() => {
    if (activeTab !== "options") return undefined;
    const timer = setTimeout(() => {
      document.getElementById("options-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 160);
    return () => clearTimeout(timer);
  }, [activeTab, symbol, summary]);

  useEffect(() => {
    if (barsQuery.data?.bars) {
      setChartBars(barsQuery.data.bars);
      lastBarTime.current = barsQuery.data.bars.at(-1)?.time || null;
    }
  }, [barsQuery.data]);

  useEffect(() => {
    setChartBars([]);
    lastBarTime.current = null;
    setChartLive({ price: null, ts: null });
    lastChartLiveAt.current = 0;
  }, [range, symbol]);

  useEffect(() => {
    const nextPrice = Number(tick.price);
    const nextTs = tick.ts;
    if (!Number.isFinite(nextPrice) || !nextTs) return undefined;
    const apply = () => {
      lastChartLiveAt.current = Date.now();
      setChartLive((previous) => (previous.price === nextPrice ? previous : { price: nextPrice, ts: nextTs }));
    };
    const elapsed = Date.now() - lastChartLiveAt.current;
    if (elapsed >= 900) {
      apply();
      return undefined;
    }
    const timer = setTimeout(apply, 900 - elapsed);
    return () => clearTimeout(timer);
  }, [tick.price, tick.ts]);

  const liveBar = tick.bar;
  useEffect(() => {
    if (!liveBar?.time || !["1D", "5D"].includes(range)) return;
    if (liveBar.time === lastBarTime.current) return;
    lastBarTime.current = liveBar.time;
    setChartBars((previous) => {
      if (!previous.length) return previous;
      const next = previous.slice();
      const index = next.findIndex((bar) => bar.time === liveBar.time);
      if (index >= 0) next[index] = liveBar;
      else if (liveBar.time > next[next.length - 1].time) next.push(liveBar);
      return next;
    });
  }, [liveBar?.time, range]);

  const availableTabs = useMemo(() => {
    if (!asset) return TABS.filter((item) => !item.options);
    return asset.has_options ? TABS : TABS.filter((item) => !item.options);
  }, [asset]);

  useEffect(() => {
    if (tab === "options" && asset && !asset.has_options) navigate(stockPath(symbol, "overview"));
  }, [tab, asset, symbol]);

  if (summaryQuery.loading && !summary) return html`<${StockSkeleton} symbol=${symbol} />`;
  if (summaryQuery.error) {
    return html`<div>
      <${PageHead} eyebrow=${symbol} title="Could not load this stock" />
      <div class="stack">
        <${ErrorBanner} message=${summaryQuery.error} onRetry=${summaryQuery.reload} />
        <${Card}><${Empty} icon="search" title="Try another stock" description="Search by ticker or company name, for example AAPL, NVDA or SPY." action=${html`<button class="btn btn-primary btn-sm" onClick=${openSearch}>Open search</button>`} /><//>
      </div>
    </div>`;
  }
  if (!summary) return null;

  const barData = barsQuery.data;
  return html`<div>
    <div class="stock-head">
      <div class="stock-id">
        <${Logo} symbol=${symbol} size="xl" name=${asset.name} />
        <div>
          <div class="row" style="gap:9px">
            <h1>${symbol}</h1>
            <${Badge} tone=${asset.tradable ? "green" : "neutral"}>${asset.tradable ? "Tradable" : "Quotes only"}<//>
            ${asset.has_options ? html`<${Badge} tone="blue">Options<//>` : null}
          </div>
          <div class="name">${asset.name} · ${asset.exchange || "—"}</div>
          <div class="stock-tags">
            ${asset.fractionable ? html`<span class="chip">Fractional shares</span>` : null}
            ${asset.shortable ? html`<span class="chip">Shortable</span>` : null}
            ${asset.marginable ? html`<span class="chip">Marginable</span>` : null}
            ${asset.easy_to_borrow ? html`<span class="chip">Easy to borrow</span>` : null}
          </div>
        </div>
      </div>
      <div>
        <div class="stock-price">
          <span class="big">${price != null ? fmt.price(price) : "—"}</span>
          <span class="delta ${toneClass(changePct)}">${change != null ? fmt.moneySigned(change) : "—"} ${changePct != null ? fmt.pct(changePct) : ""}</span>
          <span class="asof">${tick.ts ? `Updated ${fmt.time(tick.ts)} ET` : snapshot?.feed_label || "Delayed quotes"}</span>
        </div>
        <div class="stock-head-actions" style="margin-top:9px">
          <${WatchStar} symbol=${symbol} size=${17} />
          <button class="btn btn-sm" onClick=${openSearch}><${Icon} name="search" size=${13} />Switch stock</button>
          <${PriceAlertButton} symbol=${symbol} price=${price} />
          ${asset.has_options ? html`<button class="btn btn-sm" onClick=${() => {
            if (activeTab === "options") document.getElementById("option-strategy")?.scrollIntoView({ behavior: "smooth", block: "start" });
            else navigate(stockPath(symbol, "options"));
          }}><${Icon} name="layers" size=${13} />Trade options</button>` : null}
          <button class="btn btn-buy btn-sm" onClick=${() => openTrade(symbol, "buy")}>Buy</button>
          <button class="btn btn-sell btn-sm" onClick=${() => openTrade(symbol, "sell")}>Sell</button>
        </div>
      </div>
    </div>

    <div class="fact-strip" title=${hasSession ? `Intraday stats as of ${fmt.time(session.to)} ET (delayed quotes)` : ""}>
      <div><span>${hasSession ? "Open" : "Prev open"}</span><strong>${fmt.price(hasSession ? session.open : liveValue(snapshot, tick, "open"))}</strong></div>
      <div><span>${hasSession ? "Day high" : "Prev high"}</span><strong>${fmt.price(hasSession ? session.high : liveValue(snapshot, tick, "high"))}</strong></div>
      <div><span>${hasSession ? "Day low" : "Prev low"}</span><strong>${fmt.price(hasSession ? session.low : liveValue(snapshot, tick, "low"))}</strong></div>
      <div><span>${hasSession ? "Day volume" : "Prev volume"}</span><strong>${(hasSession ? session.volume : snapshot?.volume) != null ? fmt.compact(hasSession ? session.volume : snapshot?.volume) : "—"}</strong></div>
      <div><span>Bid</span><strong>${fmt.price(tick.bid ?? snapshot?.bid)} <small class="muted">${tick.bid_size ?? snapshot?.bid_size ?? ""}</small></strong></div>
      <div><span>Ask</span><strong>${fmt.price(tick.ask ?? snapshot?.ask)} <small class="muted">${tick.ask_size ?? snapshot?.ask_size ?? ""}</small></strong></div>
      <div><span>Spread</span><strong>${snapshot?.spread != null ? fmt.price(snapshot.spread) : "—"}</strong></div>
      <div><span>${hasSession ? "Day VWAP" : "Prev VWAP"}</span><strong>${fmt.price(hasSession ? session.vwap : snapshot?.vwap)}</strong></div>
    </div>
    ${hasSession && html`<div class="text-xs text-muted" style="margin:-6px 0 10px;text-align:right">Intraday stats as of ${fmt.time(session.to)} ET · delayed quotes</div>`}

    <div class="stock-layout">
      <div class="stack">
        <${Card} className="chart-card">
          <div class="chart-toolbar">
            <div class="row wrap">
              <div class="range-tabs">
                ${RANGES.map((item) => html`<button class=${cls(range === item && "active")} onClick=${() => setRange(item)}>${item}</button>`)}
              </div>
              <div class="seg">
                <button class=${cls(chartType === "candle" && "active")} onClick=${() => setChartType("candle")}>Candles</button>
                <button class=${cls(chartType === "area" && "active")} onClick=${() => setChartType("area")}>Area</button>
              </div>
            </div>
            <div class="chart-actions">
              <${IndicatorMenu} value=${indicators} onChange=${setIndicators} />
              <button class="btn btn-ghost btn-icon btn-sm" onClick=${barsQuery.reload} title="Refresh chart"><${Icon} name="refresh" size=${14} /></button>
            </div>
          </div>
          ${barsQuery.error ? html`<${ErrorBanner} message=${barsQuery.error} onRetry=${barsQuery.reload} />` : null}
          ${barsQuery.loading && chartBars.length === 0 ? html`<div class="chart-empty"><span class="spinner" />Loading quotes…</div>` : html`<${PriceChart}
            bars=${chartBars}
            range=${range}
            displayFrom=${barData?.display_from}
            previousClose=${previousClose}
            indicators=${indicators}
            chartType=${chartType}
            livePrice=${chartLive.price}
            liveTs=${chartLive.ts}
          />`}
          <div class="chart-foot">
            <span>${barData?.range_label || range} · ${barData?.interval || "—"} · ${barData?.source_feed === "iex" ? "IEX quotes" : "SIP historical consolidated quotes"}</span>
            <span>About 15 minutes delayed · daily and longer are split/dividend adjusted · shaded areas are pre-market / after hours</span>
          </div>
        <//>

        <${Card}>
          <${Tabs} tabs=${availableTabs} value=${activeTab} onChange=${(key) => navigate(stockPath(symbol, key))} />
          <div class="card-body">
            ${activeTab === "overview" && html`<${OverviewTab} summary=${summary} news=${newsQuery.data || []} symbol=${symbol} tick=${tick} trades=${tradesAscending} />`}
            ${activeTab === "analysis" && html`<${AnalysisTab} summary=${summary} symbol=${symbol} />`}
            ${activeTab === "news" && html`<${NewsTab}
              news=${newsQuery.data || []}
              loading=${newsQuery.loading}
              error=${newsQuery.error}
              reload=${newsQuery.reload}
              fresh=${newsLive.pending}
              onRefresh=${() => { newsLive.take(); newsQuery.reload(); }}
            />`}
            ${activeTab === "actions" && html`<${ActionsTab} symbol=${symbol} />`}
            ${activeTab === "options" && html`<${OptionsTab} symbol=${symbol} spot=${price} />`}
            ${activeTab === "orders" && html`<${OrdersTab} symbol=${symbol} />`}
          </div>
        <//>
      </div>

      <div class="stock-rail stack">
        <${Card} className="rail-card">
          <div class="rail-title">Quick trade <span class="badge badge-green">Paper</span></div>
          <div class="quick-trade">
            <div class="price-hint"><span>Last</span><b class="tabular">${fmt.price(price)}</b></div>
            <div class="row2">
              <button class="btn btn-buy" onClick=${() => openTrade(symbol, "buy")}>Buy</button>
              <button class="btn btn-sell" onClick=${() => openTrade(symbol, "sell")}>Sell</button>
            </div>
            <div class="price-hint"><span>Bid / Ask</span><b class="tabular">${fmt.price(tick.bid ?? snapshot?.bid)} / ${fmt.price(tick.ask ?? snapshot?.ask)}</b></div>
            <button class="btn btn-sm btn-block" onClick=${openSearch}>Find another stock</button>
          </div>
        <//>

        <${Card} className="rail-card">
          <div class="rail-title">Key stats <span class="text-xs text-muted">${snapshot?.feed_label || ""}</span></div>
          <div class="key-stats">
            <div><span>Prev close</span><strong>${fmt.price(previousClose)}</strong></div>
            <div><span>${hasSession ? "Day open" : "Prev open"}</span><strong>${fmt.price(hasSession ? session.open : snapshot?.open)}</strong></div>
            <div><span>${hasSession ? "Day high" : "Prev high"}</span><strong>${fmt.price(hasSession ? session.high : snapshot?.high)}</strong></div>
            <div><span>${hasSession ? "Day low" : "Prev low"}</span><strong>${fmt.price(hasSession ? session.low : snapshot?.low)}</strong></div>
            <div><span>${hasSession ? "Day volume" : "Prev volume"}</span><strong>${fmt.compact(hasSession ? session.volume : snapshot?.volume)}</strong></div>
            <div><span>20-day avg volume</span><strong>${fmt.compact(analysis?.avg_volume_20)}</strong></div>
            <div><span>RSI(14)</span><strong>${analysis?.rsi14 != null ? analysis.rsi14.toFixed(1) : "—"}</strong></div>
            <div><span>Beta (1Y)</span><strong>${analysis?.beta != null ? analysis.beta.toFixed(2) : "—"}</strong></div>
          </div>
          <${RangeBar} low=${hasSession ? session.low : snapshot?.low} high=${hasSession ? session.high : snapshot?.high} value=${price} left="Day low" right="Day high" />
          ${analysis?.ready ? html`<${RangeBar} low=${analysis.low_52w} high=${analysis.high_52w} value=${price} left="52-week low" right="52-week high" />` : null}
        <//>

        <${Card} className="rail-card">
          <div class="rail-title">Live trades <span class=${cls("dot", status.state === "connected" ? "live" : "warn")} /></div>
          ${tradesAscending.length ? html`<div class="tape-list">
            ${tradesAscending.slice(-18).reverse().map((trade, index, reversed) => {
              const comparable = reversed[index + 1]?.price;
              return html`<div class="tape-row">
                <span class=${cls(toneClass(comparable == null ? 0 : trade.price - comparable))}>${fmt.price(trade.price)}</span>
                <span class="size">${fmt.num(trade.size)}</span>
                <span class="time">${fmt.time(trade.ts)}</span>
              </div>`;
            })}
          </div>` : html`<div class="text-sm text-muted" style="padding:8px 0">Waiting for trade prints… (delayed SIP stream)</div>`}
        <//>

        <${Card} className="rail-card">
          <div class="rail-title">Company profile</div>
          <div class="key-stats">
            <div><span>Exchange</span><strong>${asset.exchange}</strong></div>
            <div><span>Asset class</span><strong>US equities</strong></div>
            <div><span>Tradable</span><strong>${asset.tradable ? "Yes" : "No"}</strong></div>
            <div><span>Fractional shares</span><strong>${asset.fractionable ? "Yes" : "No"}</strong></div>
            <div><span>Shortable</span><strong>${asset.shortable ? "Yes" : "No"}</strong></div>
            <div><span>Options</span><strong>${asset.has_options ? "Yes" : "No"}</strong></div>
          </div>
          <p class="text-xs text-muted" style="margin-top:10px;line-height:1.55">Alpaca only provides trading attributes, not company profiles, market cap or financials. Every valuation-related blank on this page is left empty on purpose.</p>
        <//>
      </div>
    </div>
  </div>`;
}

function IndicatorMenu({ value, onChange }) {
  function toggle(key) {
    onChange({ ...value, [key]: !value[key] });
  }
  return html`<details class="indicator-menu">
    <summary><${Icon} name="layers" size=${13} />Indicators<${Icon} name="chevronDown" size=${12} /></summary>
    <div class="indicator-pop">
      <label><input type="checkbox" checked=${value.ma} onChange=${() => toggle("ma")} />Moving averages MA5/10/20/50/200</label>
      <label><input type="checkbox" checked=${value.boll} onChange=${() => toggle("boll")} />Bollinger Bands BOLL(20,2)</label>
      <label><input type="checkbox" checked=${value.rsi} onChange=${() => toggle("rsi")} />RSI(14)</label>
      <label><input type="checkbox" checked=${value.macd} onChange=${() => toggle("macd")} />MACD(12,26,9)</label>
    </div>
  </details>`;
}

function StockSkeleton({ symbol }) {
  return html`<div>
    <div class="stock-head"><div class="stock-id"><div class="skeleton" style="width:56px;height:56px;border-radius:14px" /><div><div class="skeleton sk-line" style="width:90px;height:18px" /><div class="skeleton sk-line" style="width:220px;margin-top:8px" /></div></div></div>
    <div class="fact-strip">${Array.from({ length: 8 }).map(() => html`<div><div class="skeleton sk-line" style="width:40px" /><div class="skeleton sk-line" style="width:62px;margin-top:7px" /></div>`)}</div>
    <div class="grid" style="grid-template-columns:minmax(0,1fr) 310px">
      <${Card}><div class="card-pad"><div class="skeleton" style="height:400px" /></div><//>
      <div class="stack"><${Card}><div class="card-pad"><${Skeleton} lines=${5} /></div><//></div>
    </div>
    <div class="text-sm text-muted" style="margin-top:10px">Loading quotes and analysis for ${symbol}…</div>
  </div>`;
}

function OverviewTab({ summary, news, symbol, tick, trades }) {
  const analysis = summary.analysis || {};
  return html`<div class="stack">
    <div>
      <div class="card-title" style="margin-bottom:9px">Range performance</div>
      ${analysis.ready ? html`<div class="perf-grid">
        ${[["1W", "1 week"], ["1M", "1 month"], ["3M", "3 months"], ["6M", "6 months"], ["1Y", "1 year"], ["YTD", "Year to date"]].map(([key, label]) => html`<div class="perf"><span>${label}</span><strong class=${toneClass(analysis.returns?.[key])}>${analysis.returns?.[key] != null ? fmt.pct(analysis.returns[key]) : "—"}</strong></div>`)}
      </div>` : html`<div class="text-sm text-muted">Not enough historical data.</div>`}
    </div>

    <div class="grid-2" style="gap:14px">
      <div>
        <div class="card-title" style="margin-bottom:8px">Multi-factor signals</div>
        ${analysis.ready ? analysis.signals.map((signal) => html`<div class="signal-row">
          <span class=${cls("signal-dot", signal.tone)} />
          <div class="signal-main"><b>${signal.label}</b><span>${signal.note}</span></div>
          ${signal.value && html`<span class="signal-value">${signal.value}</span>`}
        </div>`) : html`<div class="text-sm text-muted">No signals yet.</div>`}
      </div>
      <div>
        <div class="card-title" style="margin-bottom:8px">Key statistics</div>
        <div class="key-stats">
          <div><span>52-week high</span><strong>${fmt.price(analysis.high_52w)}</strong></div>
          <div><span>52-week low</span><strong>${fmt.price(analysis.low_52w)}</strong></div>
          <div><span>Annualized volatility</span><strong>${analysis.volatility != null ? fmt.pctPlain(analysis.volatility) : "—"}</strong></div>
          <div><span>Max drawdown</span><strong class="negative">${analysis.max_drawdown != null ? fmt.pctPlain(analysis.max_drawdown) : "—"}</strong></div>
          <div><span>50-day SMA</span><strong>${fmt.price(analysis.sma50)}</strong></div>
          <div><span>200-day SMA</span><strong>${fmt.price(analysis.sma200)}</strong></div>
        </div>
        ${analysis.ready ? html`<div class="text-xs text-muted" style="margin-top:10px;line-height:1.55">Computed from ${analysis.sessions} sessions of adjusted daily bars, for learning only.</div>` : null}
      </div>
    </div>

    <div>
      <div class="row-between" style="margin-bottom:6px"><div class="card-title">Related news</div><button class="card-link" onClick=${() => navigate(stockPath(symbol, "news"))}>View all →</button></div>
      ${news.length ? news.slice(0, 3).map((item) => html`<article class="news-item">
        ${item.image ? html`<img class="news-thumb" src=${item.image} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${(event) => { event.currentTarget.style.visibility = "hidden"; }} />` : html`<span class="news-thumb placeholder"><${Icon} name="news" size=${18} /></span>`}
        <div class="news-body"><div class="news-source">${item.source} · ${fmt.ago(item.created_at)}</div><a class="news-title" href=${item.url} target="_blank" rel="noreferrer">${item.headline}</a></div>
      </article>`) : html`<div class="text-sm text-muted">No related news right now.</div>`}
    </div>

    <div class="modal-note">Prices come from Alpaca delayed SIP quotes; the analysis metrics are computed from historical daily bars and are not investment advice.</div>
  </div>`;
}

function AnalysisTab({ summary, symbol }) {
  const analysis = summary.analysis || {};
  const [compareRange, setCompareRange] = useState("1Y");
  const { data: optionOverview } = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/options/overview`), [symbol]);
  if (!analysis.ready) {
    return html`<${Empty} icon="activity" title="Not enough analysis data" description="This stock has fewer than 30 sessions of daily history, so risk and momentum metrics cannot be computed yet." />`;
  }
  return html`<div class="stack">
    <div>
      <div class="row-between" style="margin-bottom:9px"><div class="card-title">Risk & momentum</div><span class="text-xs text-muted">Based on ${analysis.sessions} sessions</span></div>
      <div class="metric-grid">
        <div class="metric"><span>Annualized volatility</span><strong>${analysis.volatility != null ? fmt.pctPlain(analysis.volatility) : "—"}</strong><small>Daily return std dev × √252</small></div>
        <div class="metric"><span>Beta vs SPY</span><strong>${analysis.beta != null ? analysis.beta.toFixed(2) : "—"}</strong><small>Co-movement with the S&P 500 ETF</small></div>
        <div class="metric"><span>Sharpe</span><strong>${analysis.sharpe != null ? analysis.sharpe.toFixed(2) : "—"}</strong><small>Risk-free rate simplified to 0</small></div>
        <div class="metric"><span>Max drawdown</span><strong class="negative">${analysis.max_drawdown != null ? fmt.pctPlain(analysis.max_drawdown) : "—"}</strong><small>Peak-to-trough over the past year</small></div>
        <div class="metric"><span>Correlation</span><strong>${analysis.correlation_spy != null ? analysis.correlation_spy.toFixed(2) : "—"}</strong><small>Daily return correlation with SPY</small></div>
        <div class="metric"><span>ATR(14)</span><strong>${analysis.atr14 != null ? fmt.price(analysis.atr14) : "—"}</strong><small>Average true range</small></div>
      </div>
    </div>

    <div>
      <div class="row-between" style="margin-bottom:8px">
        <div><div class="card-title">Relative performance</div><div class="card-sub">Normalized to 100 at the start of the range, against SPY and QQQ</div></div>
        <div class="seg">
          ${["1M", "3M", "6M", "1Y"].map((key) => html`<button class=${cls(compareRange === key && "active")} onClick=${() => setCompareRange(key)}>${key}</button>`)}
        </div>
      </div>
      <${CompareChart} compare=${analysis.compare} sessions=${RANGE_SESSIONS[compareRange] || 252} />
    </div>

    <div>
      <div class="card-title" style="margin-bottom:8px">Factor details</div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Factor</th><th>Value</th><th>Reading</th></tr></thead>
        <tbody>
          <tr><td>Momentum · RSI(14)</td><td><b>${analysis.rsi14 != null ? analysis.rsi14.toFixed(1) : "—"}</b></td><td class="text-muted">${analysis.rsi14 > 70 ? "Overbought, watch for a pullback" : analysis.rsi14 < 30 ? "Oversold, watch for a rebound" : "Neutral range"}</td></tr>
          <tr><td>Trend · 50/200 day</td><td><b>${fmt.price(analysis.sma50)} / ${fmt.price(analysis.sma200)}</b></td><td class="text-muted">${analysis.sma50 > analysis.sma200 ? "Bullish alignment (golden cross structure)" : "Bearish alignment (death cross structure)"}</td></tr>
          <tr><td>Liquidity · 20-day avg volume</td><td><b>${fmt.compact(analysis.avg_volume_20)}</b></td><td class="text-muted">Average shares traded over 20 days, about $${fmt.compact(analysis.dollar_volume)} in daily dollar volume</td></tr>
          <tr><td>Range · 52-week position</td><td><b>${analysis.range_position != null ? `${(analysis.range_position * 100).toFixed(0)}%` : "—"}</b></td><td class="text-muted">${fmt.price(analysis.low_52w)} – ${fmt.price(analysis.high_52w)}</td></tr>
          <tr><td>Volatility · ATR</td><td><b>${fmt.price(analysis.atr14)}</b></td><td class="text-muted">About ${analysis.atr14 && analysis.price ? fmt.pctPlain(analysis.atr14 / analysis.price) : "—"} of the current price in average daily range</td></tr>
          <tr><td>Options · ATM IV</td><td><b>${optionOverview?.available ? fmt.pctPlain(optionOverview.atm_call_iv) : "—"}</b></td><td class="text-muted">${optionOverview?.available ? `Nearest expiry ${optionOverview.expiration}, put/call volume ratio ${optionOverview.put_call_ratio != null ? optionOverview.put_call_ratio.toFixed(2) : "—"}` : "No option data is available for this account or symbol"}</td></tr>
        </tbody>
      </table></div>
    </div>

    <div class="grid-2" style="gap:14px">
      <div>
        <div class="card-title" style="margin-bottom:8px">How to read the signals</div>
        ${analysis.signals.map((signal) => html`<div class="signal-row"><span class=${cls("signal-dot", signal.tone)} /><div class="signal-main"><b>${signal.label} ${signal.value ? `· ${signal.value}` : ""}</b><span>${signal.note}</span></div></div>`)}
      </div>
      <div class="modal-note" style="align-self:start">
        These metrics only describe past price behavior and cannot predict the future. Beta, volatility and drawdown all depend on the window you pick; change the window and the conclusion changes. Real trading also has to consider position size, costs and liquidity.
      </div>
    </div>
  </div>`;
}

function NewsTab({ news, loading, error, reload, fresh = [], onRefresh }) {
  const [expanded, setExpanded] = useState(null);
  if (error) return html`<${ErrorBanner} message=${error} onRetry=${reload} />`;
  if (loading && !news.length) return html`<${LoadingRow} label="Reading related news…" />`;
  const banner = fresh.length ? html`<div class="text-sm" style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 11px;border-radius:9px;border:1px solid var(--brand-line);background:var(--brand-soft);margin-bottom:10px">
    <span><${Badge} tone="blue">${fresh.length} new articles<//> <span class="text-muted">${fresh[0]?.headline || ""}</span></span>
    <button class="card-link" onClick=${onRefresh}>Refresh list</button>
  </div>` : null;
  if (!news.length) return html`<div class="stack">${banner}<${Empty} icon="news" title="No news right now" description="The Alpaca news feed returned no recent articles for this stock." /></div>`;
  return html`<div class="stack">
    ${banner}
    ${news.map((item) => html`<article class="news-item" style="grid-template-columns:96px minmax(0,1fr)">
      ${item.image ? html`<img class="news-thumb" style="width:96px;height:70px" src=${item.image} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${(event) => { event.currentTarget.style.visibility = "hidden"; }} />` : html`<span class="news-thumb placeholder" style="width:96px;height:70px"><${Icon} name="news" size=${20} /></span>`}
      <div class="news-body">
        <div class="news-source">${item.source} · ${fmt.ago(item.created_at)} ${item.author ? `· ${item.author}` : ""}</div>
        <a class="news-title" style="font-size:13px;-webkit-line-clamp:3" href=${item.url} target="_blank" rel="noreferrer">${item.headline}</a>
        ${item.summary && html`<p class="text-sm text-muted" style="margin-top:5px;line-height:1.55">${item.summary}</p>`}
        ${item.content && html`<div class="mt-8">
          <button class="card-link" onClick=${() => setExpanded(expanded === item.id ? null : item.id)}>${expanded === item.id ? "Collapse" : "Read full article"}</button>
          ${expanded === item.id && html`<div class="text-sm" style="margin-top:8px;line-height:1.7;color:var(--ink-2)">
            ${item.content.split(/\n{2,}/).slice(0, 12).map((paragraph) => html`<p style="margin:0 0 8px">${paragraph}</p>`)}
          </div>`}
        </div>`}
        <div class="news-symbols">${(item.symbols || []).slice(0, 5).map((symbol) => html`<span>${symbol}</span>`)}</div>
      </div>
    </article>`)}
  </div>`;
}

function ActionsTab({ symbol }) {
  const { data, loading, error, reload } = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/actions`), [symbol]);
  if (error) return html`<${ErrorBanner} message=${error} onRetry=${reload} />`;
  if (loading) return html`<${LoadingRow} label="Reading corporate actions…" />`;
  if (!data?.groups?.length) return html`<${Empty} icon="calendar" title="No recent corporate actions" description="The Alpaca corporate actions endpoint returned no dividend or split records for this stock in the past three years." />`;
  return html`<div class="stack">
    ${data.groups.map((group) => html`<div>
      <div class="row-between" style="margin-bottom:8px"><div class="card-title">${group.title} <span class="badge">${group.items.length}</span></div></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Date</th>${group.kind === "split" ? html`<th>Ratio</th>` : html`<th>Amount per share</th>`}<th>Record date</th><th>Pay date</th><th>Note</th></tr></thead>
        <tbody>${group.items.map((item) => html`<tr>
          <td><b>${item.date || "—"}</b></td>
          <td>${group.kind === "split" ? `${item.old_rate ?? "—"} → ${item.new_rate ?? "—"}` : item.rate != null ? fmt.money(item.rate, "USD", 4) : "—"}</td>
          <td class="text-muted">${item.record_date || "—"}</td>
          <td class="text-muted">${item.payable_date || "—"}</td>
          <td>${item.special ? html`<${Badge} tone="amber">Special<//>` : item.foreign ? html`<${Badge} tone="neutral">Foreign<//>` : "—"}</td>
        </tr>`)}</tbody>
      </table></div>
    </div>`)}
    <div class="modal-note">Dividend and split data come from the Alpaca corporate actions endpoint, and the historical price chart uses adjusted data. Tax rates and withholding are whatever your broker actually applies.</div>
  </div>`;
}

function OptionsTab({ symbol, spot }) {
  const [expiry, setExpiry] = useState(null);
  const [chainView, setChainView] = useState("atm");
  const [historyRange, setHistoryRange] = useState("1M");
  const expirationsQuery = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/options/expirations`), [symbol]);
  const expirations = expirationsQuery.data?.expirations || [];
  const todayEt = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  useEffect(() => {
    if (!expiry && expirations.length) {
      const preferred = expirations.find((item) => item.expiration > todayEt) || expirations[0];
      setExpiry(preferred.expiration);
    }
  }, [expirations, expiry, todayEt]);
  const chainQuery = useAsync(
    () => (expiry ? api(`/api/stocks/${encodeURIComponent(symbol)}/options/chain?expiration=${expiry}&width=12${chainView === "full" ? "&full=true" : ""}`) : Promise.resolve(null)),
    [symbol, expiry, chainView],
    { enabled: Boolean(expiry) },
  );
  const chain = chainQuery.data;
  const hasGreeks = Boolean([...(chain?.calls || []), ...(chain?.puts || [])].some((item) => item.iv != null || item.delta != null));
  const termKey = expirations.slice(0, 6).map((item) => item.expiration).join(",");
  const ivTermQuery = useAsync(
    () => (termKey ? api(`/api/stocks/${encodeURIComponent(symbol)}/options/iv-term?expirations=${termKey}`) : Promise.resolve(null)),
    [symbol, termKey],
    { enabled: Boolean(termKey) },
  );
  const termPoints = ivTermQuery.data?.symbol === symbol ? (ivTermQuery.data?.points || []) : [];
  const historySources = useMemo(() => {
    const atm = chain?.atm_strike;
    if (atm == null) return [];
    const nearest = (rows) => (rows || []).filter((item) => item.symbol).reduce((best, item) => (best == null || Math.abs(item.strike - atm) < Math.abs(best.strike - atm) ? item : best), null);
    return [["call", nearest(chain.calls)], ["put", nearest(chain.puts)]]
      .filter(([, row]) => row)
      .map(([kind, row]) => ({
        symbol: row.symbol,
        label: `${kind === "call" ? "C" : "P"} ${fmt.num(row.strike, row.strike % 1 ? 2 : 0)}`,
      }));
  }, [chain]);
  const historyKey = historySources.map((item) => item.symbol).join(",");
  const historyQuery = useAsync(
    () => (historyKey ? api(`/api/stocks/${encodeURIComponent(symbol)}/options/history?contracts=${historyKey}&range=${historyRange}`) : Promise.resolve(null)),
    [symbol, historyKey, historyRange],
    { enabled: Boolean(historyKey) },
  );
  const historyContracts = useMemo(() => {
    if (historyQuery.data?.symbol !== symbol) return [];
    const labelBySymbol = new Map(historySources.map((item) => [item.symbol, item.label]));
    return (historyQuery.data?.contracts || [])
      .filter((item) => labelBySymbol.has(item.symbol))
      .map((item) => ({ ...item, label: labelBySymbol.get(item.symbol) }));
  }, [historyQuery.data, symbol, historySources]);

  if (expirationsQuery.loading) return html`<${LoadingRow} label="Reading option expirations…" />`;
  if (expirationsQuery.error) return html`<${ErrorBanner} message=${expirationsQuery.error} onRetry=${expirationsQuery.reload} />`;
  if (!expirations.length) {
    return html`<${Empty} icon="layers" title="No option data available" description="The current Alpaca account or this symbol returned no option chain. Option data requires the matching OPRA permission." />`;
  }

  return html`<div class="stack" id="options-section">
    <div class="row-between">
      <div><div class="card-title">Option chain</div><div class="card-sub">Alpaca option snapshots · with Greeks and implied volatility · spot ${fmt.price(spot || chain?.spot)}</div></div>
      <div class="row" style="gap:8px">
        <div class="seg">
          <button class=${cls(chainView === "atm" && "active")} onClick=${() => setChainView("atm")}>ATM ±12</button>
          <button class=${cls(chainView === "full" && "active")} onClick=${() => setChainView("full")}>Full chain</button>
        </div>
        <${Badge} tone="blue">OPRA<//>
      </div>
    </div>
    <div class="option-expiries">
      ${expirations.map((item) => html`<button class=${cls("expiry-btn", expiry === item.expiration && "active")} onClick=${() => setExpiry(item.expiration)}>
        <b>${item.expiration}</b><span>${item.expiration === todayEt ? "Expires today · " : ""}${item.contracts} contracts</span>
      </button>`)}
    </div>

    ${chainQuery.error && html`<${ErrorBanner} message=${chainQuery.error} onRetry=${chainQuery.reload} />`}
    ${chain?.available ? html`<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px">
      <div class="metric"><span>Spot</span><strong>${fmt.price(chain.spot)}</strong></div>
      <div class="metric"><span>ATM strike</span><strong>${fmt.price(chain.atm_strike)}</strong></div>
      <div class="metric"><span>Call volume shown</span><strong>${fmt.compact((chain.calls || []).reduce((sum, item) => sum + (item.volume || 0), 0))}</strong></div>
      <div class="metric"><span>Put volume shown</span><strong>${fmt.compact((chain.puts || []).reduce((sum, item) => sum + (item.volume || 0), 0))}</strong></div>
    </div>` : null}
    ${chain?.available ? html`<div class="text-xs text-muted">Showing ${(chain.calls || []).length + (chain.puts || []).length} contracts · ${chain.full ? "full chain (every active strike for this expiration)" : "ATM ±12 strikes"}</div>` : null}

    ${chain?.available && !hasGreeks ? html`<div class="error-banner" style="border-color:var(--badge-amber-ink);background:var(--badge-amber-bg);color:var(--badge-amber-ink)">
      This expiration returned no IV / Greeks (common for same-day expiries). Switch to another expiration to see the full Greeks and the volatility smile.
    </div>` : null}

    ${chain?.available ? html`<${OptionsStrategy} symbol=${symbol} chain=${chain} expiry=${expiry} spot=${spot || chain?.spot} />` : null}
    <${OptionPositions} symbol=${symbol} />

    ${chain?.available ? html`<div class="options-tables">
      <${OptionTable} title="CALLS" rows=${chain.calls} atm=${chain.atm_strike} spot=${chain.spot} side="calls" autoCenter=${Boolean(chain.full)} />
      <${OptionTable} title="PUTS" rows=${chain.puts} atm=${chain.atm_strike} spot=${chain.spot} side="puts" autoCenter=${Boolean(chain.full)} />
    </div>` : chainQuery.loading ? html`<${LoadingRow} label="Reading the option chain…" />` : html`<div class="text-sm text-muted">This expiration returned no contracts.</div>`}

    ${chain?.available && hasGreeks ? html`<div>
      <div class="card-title" style="margin-bottom:2px">Implied volatility smile</div>
      <div class="card-sub">Strike on the x-axis, IV on the y-axis. The steeper the curve, the more the market is pricing tail risk.</div>
      <${IVSmileChart} calls=${chain.calls} puts=${chain.puts} spot=${chain.spot} />
    </div>` : null}

    <div>
      <div class="card-title" style="margin-bottom:2px">IV Term Structure</div>
      <div class="card-sub">ATM IV by expiration (average of calls and puts); a steeper curve means more uncertainty is priced in at the far end.</div>
      ${ivTermQuery.loading && !termPoints.length
        ? html`<${LoadingRow} label="Computing the term structure…" />`
        : ivTermQuery.error
          ? html`<${ErrorBanner} message=${ivTermQuery.error} onRetry=${ivTermQuery.reload} />`
          : termPoints.length
            ? html`<${OptionTermChart} points=${termPoints} />`
            : html`<${Empty} icon="activity" title="No IV term structure yet" description="The selected expirations returned no usable ATM implied volatility (common for 0DTE)." />`}
    </div>

    ${historyKey ? html`<div>
      <div class="row-between" style="margin-bottom:6px">
        <div>
          <div class="card-title">ATM contract daily bars</div>
          <div class="card-sub">Closing prices of the call and put closest to ATM (OPRA daily bars)</div>
        </div>
        <div class="seg">
          ${["1M", "3M", "6M"].map((item) => html`<button class=${cls(historyRange === item && "active")} onClick=${() => setHistoryRange(item)}>${item}</button>`)}
        </div>
      </div>
      ${historyQuery.loading && !historyContracts.length
        ? html`<${LoadingRow} label="Reading contract daily bars…" />`
        : historyQuery.error
          ? html`<${ErrorBanner} message=${historyQuery.error} onRetry=${historyQuery.reload} />`
          : historyContracts.length
            ? html`<${OptionHistoryChart} contracts=${historyContracts} />`
            : html`<${Empty} icon="activity" title="No contract daily bars" description="The ATM contracts for this expiration returned no daily data. Try another expiration or time range." />`}
    </div>` : null}

    <div class="option-note">Option snapshots may be delayed, and Greeks and IV are computed by Alpaca. Deep ITM/OTM contracts may have no Greeks. Options trading is risky; this page is for paper-account learning only and is not investment advice.</div>
  </div>`;
}

function OptionTable({ title, rows = [], atm, spot, side, autoCenter = false }) {
  const scrollRef = useRef(null);
  const showOpenInterest = rows.some((item) => item.open_interest != null);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !autoCenter) return;
    const target = node.querySelector("tr.atm");
    if (!target) return;
    const rowTop = target.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
    node.scrollTop = Math.max(0, rowTop - node.clientHeight / 2 + target.offsetHeight / 2);
  }, [autoCenter, atm, rows]);

  return html`<div class=${cls("option-table", side)}>
    <div class="option-table-head"><span>${title}</span><span>Volume</span></div>
    <div class="option-scroll" ref=${scrollRef}><table>
      <thead><tr><th>Strike</th><th>Last</th><th>Bid/Ask</th><th>IV</th><th>Delta</th>${showOpenInterest ? html`<th>Open interest</th>` : null}<th>Vol</th></tr></thead>
      <tbody>${rows.map((item) => html`<tr class=${cls(item.strike === atm && "atm", item.in_the_money && "itm")}>
        <td><b>${fmt.num(item.strike, item.strike % 1 ? 2 : 0)}</b></td>
        <td>${fmt.price(item.last)}</td>
        <td class="text-muted">${fmt.price(item.bid)} / ${fmt.price(item.ask)}</td>
        <td>${item.iv != null ? fmt.pctPlain(item.iv, 1) : "—"}</td>
        <td>${item.delta != null ? item.delta.toFixed(3) : "—"}</td>
        ${showOpenInterest ? html`<td>${item.open_interest != null ? fmt.compact(item.open_interest) : "—"}</td>` : null}
        <td>${fmt.compact(item.volume)}</td>
      </tr>`)}</tbody>
    </table></div>
  </div>`;
}

function OrdersTab({ symbol }) {
  const store = useStore();
  const orders = store.orders.filter((order) => order.symbol === symbol);
  const open = orders.filter((order) => order.is_open);
  const closed = orders.filter((order) => !order.is_open).slice(0, 10);
  const position = store.positions.find((item) => item.symbol === symbol);
  async function closePosition() {
    if (!confirm(`Close the entire ${symbol} position?`)) return;
    try {
      await api(`/api/positions/${encodeURIComponent(symbol)}`, { method: "DELETE" });
      notify(`Close submitted for ${symbol}`, "success");
      await refreshTrading({ silent: true });
    } catch (error) {
      notify(error.message, "error");
    }
  }
  return html`<div class="stack">
    <div class="row-between">
      <div><div class="card-title">Current position</div><div class="card-sub">Your ${symbol} position in the paper account</div></div>
      <button class="btn btn-sm btn-primary" onClick=${() => openTrade(symbol, "buy")}>New order</button>
    </div>
    ${position ? html`<div class="metric-grid">
      <div class="metric"><span>Quantity held</span><strong>${fmt.num(position.qty, 4)}</strong></div>
      <div class="metric"><span>Average cost</span><strong>${fmt.price(position.avg_entry_price)}</strong></div>
      <div class="metric"><span>Current price</span><strong>${fmt.price(position.current_price)}</strong></div>
      <div class="metric"><span>Market value</span><strong>${fmt.money(position.market_value)}</strong></div>
      <div class="metric"><span>Unrealized P&L</span><strong class=${toneClass(position.unrealized_pl)}>${fmt.moneySigned(position.unrealized_pl)}</strong></div>
      <div class="metric"><span>Today's change</span><strong class=${toneClass(position.change_today)}>${fmt.pct(position.change_today)}</strong></div>
    </div>
    <div><button class="btn btn-sm btn-danger" onClick=${closePosition}>Close entire position</button></div>` : html`<div class="text-sm text-muted">No ${symbol} position right now.</div>`}

    <div>
      <div class="card-title" style="margin-bottom:8px">Open orders <span class="badge">${open.length}</span></div>
      ${open.length ? html`<div class="table-wrap"><table class="table">
        <thead><tr><th>Side</th><th>Type</th><th class="r">Quantity</th><th class="r">Price</th><th>Status</th><th class="r">Action</th></tr></thead>
        <tbody>${open.map((order) => html`<tr>
          <td><${Badge} tone=${order.side === "buy" ? "green" : "red"}>${order.side === "buy" ? "Buy" : "Sell"}<//></td>
          <td>${order.type}${order.extended_hours ? " · Ext" : ""}</td>
          <td class="r">${fmt.num(order.qty, 4)}</td>
          <td class="r">${order.limit_price ? fmt.price(order.limit_price) : order.stop_price ? fmt.price(order.stop_price) : "Market"}</td>
          <td>${order.status}</td>
          <td class="r"><button class="btn btn-sm" onClick=${async () => { try { await api(`/api/orders/${order.id}`, { method: "DELETE" }); notify("Order canceled"); await refreshTrading({ silent: true }); } catch (error) { notify(error.message, "error"); } }}>Cancel</button></td>
        </tr>`)}</tbody>
      </table></div>` : html`<div class="text-sm text-muted">No open orders.</div>`}
    </div>

    <div>
      <div class="card-title" style="margin-bottom:8px">Recent orders</div>
      ${closed.length ? html`<div class="table-wrap"><table class="table">
        <thead><tr><th>Time</th><th>Side</th><th class="r">Quantity</th><th class="r">Avg fill price</th><th>Status</th></tr></thead>
        <tbody>${closed.map((order) => html`<tr>
          <td class="text-muted">${fmt.dateTime(order.submitted_at || order.created_at)}</td>
          <td>${order.side === "buy" ? "Buy" : "Sell"}</td>
          <td class="r">${fmt.num(order.filled_qty || order.qty, 4)}</td>
          <td class="r">${fmt.price(order.filled_avg_price)}</td>
          <td>${order.status}</td>
        </tr>`)}</tbody>
      </table></div>` : html`<div class="text-sm text-muted">No order history.</div>`}
    </div>

    <${IEXHistory} symbol=${symbol} />
  </div>`;
}

function IEXHistory({ symbol }) {
  const [view, setView] = useState("trades");
  const tradesQuery = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/trades?limit=100`), [symbol]);
  const quotesQuery = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/quotes?limit=100`), [symbol]);
  const trades = tradesQuery.data?.symbol === symbol ? (tradesQuery.data?.trades || []) : [];
  const quotes = quotesQuery.data?.symbol === symbol ? (quotesQuery.data?.quotes || []) : [];
  const isTrades = view === "trades";
  const active = isTrades ? tradesQuery : quotesQuery;
  const rows = isTrades ? trades : quotes;

  return html`<div>
    <div class="row-between" style="margin-bottom:8px">
      <div>
        <div class="card-title">Recent trades / quotes <${Badge} tone="amber">IEX<//></div>
        <div class="card-sub">Trades and quotes from the IEX exchange, not consolidated SIP market-wide data, so counts and prices may differ from the consolidated feed.</div>
      </div>
      <div class="seg">
        <button class=${cls(isTrades && "active")} onClick=${() => setView("trades")}>Trades ${trades.length}</button>
        <button class=${cls(!isTrades && "active")} onClick=${() => setView("quotes")}>Quotes ${quotes.length}</button>
      </div>
    </div>
    ${active.error
      ? html`<${ErrorBanner} message=${active.error} onRetry=${active.reload} />`
      : active.loading && !rows.length
        ? html`<${LoadingRow} label="Reading IEX data…" />`
        : !rows.length
          ? html`<div class="text-sm text-muted">IEX returned no recent ${isTrades ? "trades" : "quotes"}.</div>`
          : html`<div class="table-wrap" style="max-height:320px;overflow:auto"><table class="table">
            ${isTrades ? html`<thead><tr><th>Time</th><th class="r">Price</th><th class="r">Size</th><th>Exchange</th><th>Conditions</th></tr></thead>
            <tbody>${rows.map((item) => html`<tr>
              <td class="text-muted">${fmt.time(item.time)}</td>
              <td class="r"><b>${fmt.price(item.price)}</b></td>
              <td class="r">${fmt.num(item.size)}</td>
              <td>${item.exchange || "—"}</td>
              <td class="text-muted">${(item.conditions || []).join(" ") || "—"}</td>
            </tr>`)}</tbody>` : html`<thead><tr><th>Time</th><th class="r">Bid</th><th class="r">Bid size</th><th class="r">Ask</th><th class="r">Ask size</th><th>Exchange</th></tr></thead>
            <tbody>${rows.map((item) => html`<tr>
              <td class="text-muted">${fmt.time(item.time)}</td>
              <td class="r">${fmt.price(item.bid)}</td>
              <td class="r">${fmt.num(item.bid_size)}</td>
              <td class="r">${fmt.price(item.ask)}</td>
              <td class="r">${fmt.num(item.ask_size)}</td>
              <td>${item.exchange || "—"}${item.ask_exchange && item.ask_exchange !== item.exchange ? ` / ${item.ask_exchange}` : ""}</td>
            </tr>`)}</tbody>`}
          </table></div>`}
  </div>`;
}
