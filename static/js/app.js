import { Component, render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { html, cls, fmt, toneClass, SESSION_LABEL } from "./utils.js";
import { useLive, useOrderUpdates } from "./stream.js";
import { usePriceAlerts } from "./alerts.js";
import { clearToast, loadOverview, loadWatchlists, notify, openSearch, preload, refreshTrading, useStore } from "./store.js";
import { parseRoute, navigate } from "./router.js";
import { useTheme } from "./theme.js";
import { Icon } from "./icons.js";
import { SearchButton, SearchOverlay } from "./components/search.js";
import { TradeTicketOverlay } from "./components/trade-ticket.js";
import { Toast, StatusDot } from "./ui.js";
import { MarketPage } from "./pages/market.js";
import { StockPage } from "./pages/stock.js";
import { WatchlistPage } from "./pages/watchlist.js";
import { PortfolioPage } from "./pages/portfolio.js";
import { OrdersPage } from "./pages/orders.js";
import { AccountPage } from "./pages/account.js";
import { CryptoPage } from "./pages/crypto.js";
import { DataPage } from "./pages/data.js";

const NAV = [
  { key: "market", label: "Market", icon: "market" },
  { key: "watchlist", label: "Watchlist", icon: "star" },
  { key: "crypto", label: "Crypto", icon: "crypto" },
  { key: "portfolio", label: "Portfolio", icon: "portfolio" },
  { key: "orders", label: "Orders", icon: "orders" },
  { key: "account", label: "Account", icon: "account" },
  { key: "data", label: "Data", icon: "layers" },
];

const TITLES = { market: "Market overview", watchlist: "Watchlist", crypto: "Crypto market", portfolio: "Portfolio", orders: "Orders", account: "Account", data: "Data & API" };

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error("MiniTrade render error", error);
  }
  render() {
    if (this.state.error) {
      return html`<div class="card card-pad" style="margin:20px">
        <div class="card-title">The page failed to render</div>
        <p class="text-sm text-muted" style="margin:8px 0 14px">${this.state.error.message || "Unknown error"}</p>
        <button class="btn btn-primary btn-sm" onClick=${() => { this.setState({ error: null }); location.reload(); }}>Reload</button>
      </div>`;
    }
    return this.props.children;
  }
}

function useHashRoute() {
  const [route, setRoute] = useState(parseRoute);
  const routeRef = useRef(route);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  useEffect(() => {
    const handler = () => {
      const decoded = parseRoute();
      const previous = routeRef.current;
      const changedPage = previous.page !== decoded.page || previous.symbol !== decoded.symbol;
      routeRef.current = decoded;
      setRoute(decoded);
      if (changedPage) window.scrollTo({ top: 0, behavior: "instant" });
    };
    window.addEventListener("hashchange", handler);
    if (!location.hash) location.hash = "#/market";
    return () => window.removeEventListener("hashchange", handler);
  }, []);
  return route;
}

function TickerTape({ overview, ticks, status }) {
  const indices = overview?.indices || [];
  const crypto = overview?.crypto || [];
  return html`<div class="tape">
    <div class="tape-label"><span class="dot live" />MARKET</div>
    <div class="tape-track">
      ${indices.map((item) => {
        const tick = ticks[item.symbol] || {};
        const price = tick.price ?? item.price;
        const pct = tick.price != null && item.previous_close ? tick.price / item.previous_close - 1 : item.change_pct;
        return html`<button class="tape-item" onClick=${() => navigate(`/stock/${item.symbol}`)}>
          <b>${item.symbol}</b>
          <span>${price != null ? fmt.price(price) : "—"}</span>
          <em class=${toneClass(pct)}>${pct != null ? fmt.pct(pct) : "—"}</em>
        </button>`;
      })}
      ${crypto.slice(0, 3).map((item) => html`<button class="tape-item" onClick=${() => navigate(`/crypto/${encodeURIComponent(item.symbol)}`)}>
        <b>${item.symbol}</b>
        <span>${fmt.money(item.price)}</span>
        <em class=${toneClass(item.change_pct)}>${fmt.pct(item.change_pct)}</em>
      </button>`)}
      ${!indices.length && [1, 2, 3, 4].map(() => html`<div class="tape-item"><span class="skeleton sk-line" style="width:80px;background:rgba(255,255,255,.12)" /></div>`)}
    </div>
    <div class="tape-spacer" />
    <div class="tape-status"><${StatusDot} status=${status} />DELAYED 15M</div>
  </div>`;
}

function Sidebar({ route, store }) {
  const openOrders = store.orders.filter((order) => order.is_open).length;
  const watchCount = store.watchlists[0]?.symbols?.length || 0;
  return html`<aside class="sidebar">
    <button class="brand" onClick=${() => navigate("/market")} style="border:0;background:none">
      <span class="brand-mark">↗</span>
      <span>MiniTrade<small>PAPER TERMINAL</small></span>
    </button>
    <div class="nav-group">
      <div class="nav-label">Workspace</div>
      <nav class="nav">
        ${NAV.map((item) => html`<button class=${cls("nav-item", route.page === item.key && "active")} onClick=${() => navigate(`/${item.key}`)}>
          <${Icon} name=${item.icon} size=${18} />
          <span>${item.label}</span>
          ${item.key === "orders" && openOrders > 0 ? html`<span class="nav-badge">${openOrders}</span>` : null}
          ${item.key === "watchlist" && watchCount > 0 ? html`<span class="nav-badge">${watchCount}</span>` : null}
        </button>`)}
      </nav>
    </div>
    <div class="nav-group shortcuts">
      <div class="nav-label">Quick access</div>
      <nav class="nav">
        <button class="nav-item" onClick=${openSearch}><${Icon} name="search" size=${18} /><span>Stock search</span></button>
        <button class="nav-item" onClick=${() => window.open("/api/docs", "_blank", "noopener")}><${Icon} name="external" size=${18} /><span>API docs</span></button>
      </nav>
    </div>
    <div class="sidebar-foot">
      <span class="feed-pill" title=${store.streamStatus?.message || ""}><span class=${cls("dot", store.streamStatus?.state === "connected" ? "live" : store.streamStatus?.state === "error" ? "bad" : "warn")} /><span>${route.page === "crypto" ? "Crypto quotes · Alpaca Crypto" : store.streamStatus?.state === "connected" ? "Delayed stream connected" : store.streamStatus?.state === "error" ? "Quotes limited" : "Connecting quotes"}</span></span>
      <p class="sidebar-note">Alpaca Paper Trading<br />${route.page === "crypto" ? "Crypto · 24/7 · For learning only" : "Delayed SIP · For learning only"}<br />Not investment advice</p>
    </div>
  </aside>`;
}

function Topbar({ route, store, status }) {
  const [theme, toggleTheme] = useTheme();
  const title = route.page === "stock" ? route.symbol : TITLES[route.page] || "Market";
  const dayPct = store.account?.day_pl_pct;
  const isCrypto = route.page === "crypto";
  const marketLabel = isCrypto ? "24/7" : store.overview?.clock?.is_open ? "Market open" : SESSION_LABEL[store.overview?.clock?.session] || "Closed";
  const marketOpen = isCrypto || Boolean(store.overview?.clock?.is_open);
  return html`<header class="topbar">
    <div class="topbar-title">${title} <span>/ ${route.page === "stock" ? "Stock detail" : "MiniTrade"}</span></div>
    <${SearchButton} />
    <div class="topbar-right">
      <button
        class="btn btn-sm theme-toggle"
        onClick=${toggleTheme}
        title=${theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"}
        aria-label=${theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"}
        aria-pressed=${theme === "dark"}
      >
        <${Icon} name=${theme === "dark" ? "sun" : "moon"} size=${15} />
        <span>${theme === "dark" ? "Light" : "Dark"}</span>
      </button>
      <span class="market-state"><span class=${cls("dot", marketOpen ? "live" : "")} />${marketLabel}<small>${isCrypto ? "CRYPTO" : marketOpen ? "OPEN" : "CLOSED"}</small></span>
      <div class="equity-mini">
        <strong>${fmt.money(store.account?.portfolio_value ?? store.account?.equity)}</strong>
        <span class=${toneClass(dayPct)}>${dayPct != null ? fmt.pct(dayPct) : "—"}</span>
      </div>
      <span class="avatar" title="Paper account">M</span>
    </div>
  </header>`;
}

function Page({ route }) {
  if (route.page === "stock") {
    return html`<${StockPage} key=${route.symbol} symbol=${route.symbol} tab=${route.tab || "overview"} />`;
  }
  if (route.page === "watchlist") return html`<${WatchlistPage} />`;
  if (route.page === "crypto") return html`<${CryptoPage} key=${route.symbol} symbol=${route.symbol} />`;
  if (route.page === "portfolio") return html`<${PortfolioPage} />`;
  if (route.page === "orders") return html`<${OrdersPage} />`;
  if (route.page === "account") return html`<${AccountPage} />`;
  if (route.page === "data") return html`<${DataPage} />`;
  return html`<${MarketPage} />`;
}

function App() {
  const route = useHashRoute();
  const store = useStore();
  const indexSymbols = useMemo(() => (store.overview?.indices || []).map((item) => item.symbol), [store.overview]);
  const { ticks, status } = useLive(indexSymbols);

  useEffect(() => {
    preload();
    const tradingTimer = setInterval(() => {
      if (document.visibilityState === "visible") refreshTrading({ silent: true });
    }, 30000);
    const overviewTimer = setInterval(() => {
      if (document.visibilityState === "visible") loadOverview(true);
    }, 60000);
    return () => {
      clearInterval(tradingTimer);
      clearInterval(overviewTimer);
    };
  }, []);

  useEffect(() => {
    if (!store.overview) loadOverview();
    if (!store.watchlists.length) loadWatchlists();
  }, []);

  // Price alerts are evaluated app-wide, so a rule fires whichever page is open.
  usePriceAlerts();

  useOrderUpdates((event) => {
    const order = event.order || {};
    const labels = {
      fill: "Filled",
      partial_fill: "Partially filled",
      canceled: "Canceled",
      rejected: "Rejected",
      expired: "Expired",
      new: "Accepted",
      accepted: "Accepted",
      pending_new: "Pending",
      replaced: "Replaced",
    };
    const label = labels[event.event] || event.event || "Status update";
    if (["fill", "partial_fill", "canceled", "rejected"].includes(event.event)) {
      const labelSymbol = order.symbol || order.legs?.[0]?.symbol || "Multi-leg combo";
      const qtyText = order.filled_qty ? ` ${fmt.num(order.filled_qty)}` : "";
      notify(`${labelSymbol} ${order.side === "sell" ? "sell" : "buy"}${qtyText} ${label}`, event.event === "rejected" ? "error" : "success");
    }
    refreshTrading({ silent: true });
  });

  useEffect(() => {
    const handler = (event) => {
      const tag = document.activeElement?.tagName;
      const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag) || document.activeElement?.isContentEditable;
      if ((event.key === "/" && !editing) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return html`<div class="app">
    <${Sidebar} route=${route} store=${store} />
    <div class="main">
      <${Topbar} route=${route} store=${store} status=${status} />
      <${TickerTape} overview=${store.overview} ticks=${ticks} status=${status} />
      <main class="content">
        <${ErrorBoundary} key=${route.page === "stock" ? route.symbol : route.page}>
          <${Page} route=${route} />
        <//>
      </main>
    </div>
    <${SearchOverlay} />
    <${TradeTicketOverlay} />
    <${Toast} toast=${store.toast} onClose=${clearToast} />
  </div>`;
}

render(html`<${App} />`, document.getElementById("app"));
