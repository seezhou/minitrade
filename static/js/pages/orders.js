import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, toneClass } from "../utils.js";
import { useAsync, useDocumentTitle } from "../hooks.js";
import { notify, openSearch, refreshTrading, useStore } from "../store.js";
import { navigate, stockPath } from "../router.js";
import { Icon } from "../icons.js";
import { PageHead, Card, Badge, Empty, ErrorBanner, LoadingRow, Logo } from "../ui.js";
import { ModifyOrderOverlay } from "../components/trade-ticket.js";

const STATUS_LABEL = {
  new: "New",
  accepted: "Accepted",
  pending_new: "Pending",
  partially_filled: "Partially filled",
  filled: "Filled",
  canceled: "Canceled",
  rejected: "Rejected",
  expired: "Expired",
  replaced: "Replaced",
  pending_cancel: "Canceling",
  pending_replace: "Replacing",
  accepted_for_bidding: "Accepted for bidding",
  held: "Held",
};

const TYPE_LABEL = {
  market: "Market",
  limit: "Limit",
  stop: "Stop",
  stop_limit: "Stop-limit",
  trailing_stop: "Trailing stop",
};

const TIF_LABEL = { day: "DAY", gtc: "GTC", opg: "OPG", cls: "CLS", ioc: "IOC", fok: "FOK" };

function statusTone(status) {
  if (["new", "accepted", "pending_new", "partially_filled", "accepted_for_bidding"].includes(status)) return status === "partially_filled" ? "amber" : "blue";
  if (status === "filled") return "green";
  if (status === "rejected") return "red";
  return "neutral";
}

function statusLabel(status) {
  return STATUS_LABEL[status] || status || "—";
}

function optionRoot(symbol) {
  const match = /^([A-Z]+)\d{6}[CP]\d{8}$/.exec(symbol || "");
  return match ? match[1] : null;
}

function orderSymbol(order) {
  return order.symbol || order.legs?.[0]?.symbol || "";
}

function orderRoot(order) {
  const symbol = orderSymbol(order);
  return optionRoot(symbol) || symbol;
}

function orderRoute(order) {
  const symbol = orderSymbol(order);
  if (symbol.includes("/")) return `/crypto/${encodeURIComponent(symbol)}`;
  if (optionRoot(symbol)) return stockPath(optionRoot(symbol), "options");
  return stockPath(symbol);
}

export function OrdersPage() {
  const store = useStore();
  const [tab, setTab] = useState("open");
  const [filter, setFilter] = useState("");
  const [modify, setModify] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [activityType, setActivityType] = useState("FILL");
  const [activityAfter, setActivityAfter] = useState("");
  const [activityUntil, setActivityUntil] = useState("");
  useDocumentTitle("Orders");

  const activityTypes = activityType === "all" ? "FILL,DIV,INT" : activityType;
  const activitiesQuery = useAsync(
    () => api(`/api/activities?types=${encodeURIComponent(activityTypes)}&limit=100${activityAfter ? `&after=${encodeURIComponent(activityAfter)}` : ""}${activityUntil ? `&until=${encodeURIComponent(activityUntil)}` : ""}`),
    [activityTypes, activityAfter, activityUntil],
  );

  useEffect(() => {
    refreshTrading({ silent: true });
  }, []);

  const orders = store.orders;
  const openOrders = orders.filter((order) => order.is_open);
  const closedOrders = orders.filter((order) => !order.is_open);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const filledToday = orders.filter((order) => {
    const stamp = order.filled_at || order.submitted_at;
    if (!stamp) return false;
    const date = new Date(stamp).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    return date === today && order.status === "filled";
  });
  const tradedNotional = filledToday.reduce((sum, order) => sum + Number(order.filled_qty || 0) * Number(order.filled_avg_price || 0), 0);

  const filteredHistory = useMemo(() => {
    const needle = filter.trim().toUpperCase();
    return closedOrders.filter((order) => !needle || orderSymbol(order).includes(needle));
  }, [closedOrders, filter]);

  async function cancelOrder(order) {
    setBusyId(order.id);
    try {
      await api(`/api/orders/${order.id}`, { method: "DELETE" });
      notify(`${orderSymbol(order)} order canceled`, "success");
      await refreshTrading({ silent: true });
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusyId(null);
    }
  }

  const openContent = openOrders.length
    ? html`<div class="order-grid">${openOrders.map((order) => html`<${OrderCard} order=${order} busy=${busyId === order.id} onCancel=${() => cancelOrder(order)} onModify=${() => setModify(order)} />`)}</div>`
    : html`<${Card}><${Empty} icon="orders" title="No open orders" description="Filled or canceled orders move to the order history. Search for a stock and place a paper trade to get started." action=${html`<button class="btn btn-primary btn-sm" onClick=${openSearch}>Search stocks</button>`} /><//>`;

  return html`<div>
    <${PageHead}
      eyebrow="Paper trading · Paper account"
      title="Orders"
      sub="Market, limit, stop, stop-limit, trailing stop, bracket orders and extended hours are all supported. Every order is sent to Alpaca Paper Trading."
      actions=${html`<button class="btn btn-sm" onClick=${() => refreshTrading()}><${Icon} name="refresh" size=${14} />Refresh</button><button class="btn btn-primary btn-sm" onClick=${openSearch}><${Icon} name="search" size=${14} />Search and trade</button>`}
    />
    ${store.tradingError && html`<${ErrorBanner} message=${store.tradingError} onRetry=${() => refreshTrading()} />`}

    <div class="grid grid-4 mb-12">
      <div class="card card-pad"><div class="eyebrow">Open orders</div><div style="font-size:22px;font-weight:800">${openOrders.length}</div><div class="text-xs text-muted">Waiting to fill or cancel</div></div>
      <div class="card card-pad"><div class="eyebrow">Fills today</div><div style="font-size:22px;font-weight:800">${filledToday.length}</div><div class="text-xs text-muted">Today in US Eastern time</div></div>
      <div class="card card-pad"><div class="eyebrow">Notional traded today</div><div style="font-size:22px;font-weight:800">${fmt.money(tradedNotional)}</div><div class="text-xs text-muted">Estimated from average fill prices</div></div>
      <div class="card card-pad"><div class="eyebrow">Order history</div><div style="font-size:22px;font-weight:800">${closedOrders.length}</div><div class="text-xs text-muted">Filled / canceled</div></div>
    </div>

    <div class="seg mb-12">
      <button class=${cls(tab === "open" && "active")} onClick=${() => setTab("open")}>Open ${openOrders.length}</button>
      <button class=${cls(tab === "history" && "active")} onClick=${() => setTab("history")}>History ${closedOrders.length}</button>
      <button class=${cls(tab === "fills" && "active")} onClick=${() => setTab("fills")}>Fills</button>
    </div>

    ${tab === "open" && openContent}
    ${tab === "history" && html`<${Card}>
      <div class="watch-toolbar">
        <div class="input-wrap" style="max-width:240px"><input class="input input-sm" value=${filter} onInput=${(event) => setFilter(event.currentTarget.value)} placeholder="Filter by symbol" /><span class="input-suffix">FILTER</span></div>
        <div class="grow" />
        <span class="text-xs text-muted">${filteredHistory.length} total</span>
      </div>
      ${filteredHistory.length ? html`<div class="table-wrap"><table class="table">
        <thead><tr><th>Submitted</th><th>Asset</th><th>Side</th><th>Type</th><th class="r">Quantity</th><th class="r">Filled</th><th class="r">Avg price</th><th class="r">Limit / stop</th><th>Status</th><th class="r">Action</th></tr></thead>
        <tbody>${filteredHistory.slice(0, 100).map((order) => html`<tr>
          <td class="text-muted">${fmt.dateTime(order.submitted_at || order.created_at)}</td>
          <td><b style="cursor:pointer" onClick=${() => navigate(orderRoute(order))}>${orderSymbol(order) || "Multi-leg combo"}</b>${order.extended_hours ? html`<span class="badge" style="margin-left:5px">Ext</span>` : null}</td>
          <td><${Badge} tone=${order.side === "buy" ? "green" : "red"}>${order.side === "buy" ? "Buy" : "Sell"}<//></td>
          <td>${TYPE_LABEL[order.type] || order.type}${order.order_class !== "simple" ? html`<span class="badge" style="margin-left:5px">${order.order_class}</span>` : null}</td>
          <td class="r">${fmt.num(order.qty, 4)}${order.notional ? html`<div class="text-xs text-muted">${fmt.money(order.notional)}</div>` : null}</td>
          <td class="r">${fmt.num(order.filled_qty, 4)}</td>
          <td class="r">${fmt.price(order.filled_avg_price)}</td>
          <td class="r text-muted">${order.limit_price != null ? fmt.price(order.limit_price) : order.stop_price != null ? fmt.price(order.stop_price) : "—"}</td>
          <td><${Badge} tone=${statusTone(order.status)}>${statusLabel(order.status)}<//></td>
          <td class="r">${order.is_open ? html`<button class="btn btn-sm" onClick=${() => cancelOrder(order)}>Cancel</button>` : "—"}</td>
        </tr>`)}</tbody>
      </table></div>` : html`<${Empty} icon="orders" title="No order history" description="Filled or canceled orders will appear here." />`}
    <//>`}
    ${tab === "fills" && html`<${Card}>
      <div class="card-head"><div><div class="card-title">Fill details</div><div class="card-sub">Alpaca activity records: fills FILL / dividends DIV / interest INT</div></div><button class="card-link" onClick=${activitiesQuery.reload}>Refresh</button></div>
      <div class="card-body">
        <div class="watch-toolbar" style="flex-wrap:wrap">
          <div class="seg">
            <button class=${cls(activityType === "FILL" && "active")} onClick=${() => setActivityType("FILL")}>Fills</button>
            <button class=${cls(activityType === "DIV" && "active")} onClick=${() => setActivityType("DIV")}>Dividends</button>
            <button class=${cls(activityType === "INT" && "active")} onClick=${() => setActivityType("INT")}>Interest</button>
            <button class=${cls(activityType === "all" && "active")} onClick=${() => setActivityType("all")}>All</button>
          </div>
          <label class="row text-xs text-muted" style="gap:6px;white-space:nowrap;flex-shrink:0">From<input class="input input-sm" style="width:136px" type="date" value=${activityAfter} onInput=${(event) => setActivityAfter(event.currentTarget.value)} /></label>
          <label class="row text-xs text-muted" style="gap:6px;white-space:nowrap;flex-shrink:0">To<input class="input input-sm" style="width:136px" type="date" value=${activityUntil} onInput=${(event) => setActivityUntil(event.currentTarget.value)} /></label>
          ${activityAfter || activityUntil ? html`<button class="btn btn-sm" onClick=${() => { setActivityAfter(""); setActivityUntil(""); }}>Clear dates</button>` : null}
          <div class="grow" />
          <span class="text-xs text-muted">${activitiesQuery.data?.length || 0} records</span>
        </div>
        ${activitiesQuery.error && html`<${ErrorBanner} message=${activitiesQuery.error} onRetry=${activitiesQuery.reload} />`}
        ${activitiesQuery.data?.length ? html`<div class="table-wrap"><table class="table">
          <thead><tr><th>Time</th><th>Type</th><th>Asset</th><th>Side</th><th class="r">Quantity</th><th class="r">Price</th><th class="r">Amount</th><th>Order id</th></tr></thead>
          <tbody>${activitiesQuery.data.map((item) => {
            const kind = (item.activity_type || "").toUpperCase();
            const kindLabel = { FILL: "Fill", DIV: "Dividend", INT: "Interest" }[kind] || kind || "—";
            const kindTone = kind === "FILL" ? "blue" : kind === "DIV" ? "green" : "neutral";
            return html`<tr>
              <td class="text-muted">${fmt.dateTime(item.transaction_time)}</td>
              <td><${Badge} tone=${kindTone}>${kindLabel}<//></td>
              <td><b>${item.symbol || "—"}</b></td>
              <td>${item.side === "buy" ? "Buy" : item.side === "sell" ? "Sell" : item.side || "—"}</td>
              <td class="r">${item.quantity != null ? fmt.num(item.quantity, 4) : "—"}</td>
              <td class="r">${item.price != null ? fmt.price(item.price) : "—"}</td>
              <td class="r">${fmt.moneySigned(item.amount)}</td>
              <td class="text-xs text-muted">${item.order_id ? `${String(item.order_id).slice(0, 8)}…` : "—"}</td>
            </tr>`;
          })}</tbody>
        </table></div>` : html`<${Empty} icon="activity" title="No matching records" description="Fills, dividends and interest will appear here once posted; you can also clear the date range to see everything." />`}
      </div>
    <//>`}

    ${modify && html`<${ModifyOrderOverlay} order=${modify} onClose=${() => setModify(null)} onDone=${async () => { await refreshTrading({ silent: true }); activitiesQuery.reload(); }} />`}
  </div>`;
}

function OrderCard({ order, busy, onCancel, onModify }) {
  const filled = Number(order.filled_qty || 0);
  const total = Number(order.qty || 0);
  const progress = total ? Math.min(100, (filled / total) * 100) : 0;
  const priceText = order.limit_price != null ? fmt.price(order.limit_price) : order.stop_price != null ? fmt.price(order.stop_price) : order.trail_percent != null ? `${order.trail_percent}%` : "Market";
  const symbol = orderSymbol(order);
  const option = optionRoot(symbol);
  const crypto = symbol.includes("/");
  const canModify = order.order_class === "simple" && !option && !crypto;
  return html`<div class="order-card">
    <div class="order-top">
      <div class="order-sym">
        ${crypto ? html`<span class="crypto-mark small">${symbol.slice(0, 1)}</span>` : html`<${Logo} symbol=${option || symbol} />`}
        <div><b>${symbol || "Multi-leg combo"}</b><span>${order.side === "buy" ? "Buy" : "Sell"} · ${TYPE_LABEL[order.type] || order.type}${order.order_class !== "simple" ? ` · ${order.order_class}` : ""}</span></div>
      </div>
      <div class="row"><${Badge} tone=${order.side === "buy" ? "green" : "red"}>${order.side === "buy" ? "Buy" : "Sell"}<//><${Badge} tone=${statusTone(order.status)}>${statusLabel(order.status)}<//></div>
    </div>
    <div class="order-meta">
      <span>Quantity <b>${fmt.num(filled, 4)} / ${fmt.num(total, 4)}</b></span>
      <span>Price <b>${priceText}</b></span>
      <span>Time in force <b>${TIF_LABEL[order.time_in_force] || order.time_in_force}</b></span>
      <span>Submitted <b>${fmt.time(order.submitted_at || order.created_at)}</b></span>
      ${order.extended_hours ? html`<span class="badge badge-amber">Extended hours</span>` : null}
    </div>
    <div class="order-progress"><i style=${`width:${progress}%`} /></div>
    <div class="order-actions">
      ${canModify ? html`<button class="btn btn-sm" onClick=${onModify}><${Icon} name="edit" size=${12} />Modify</button>` : null}
      <button class="btn btn-sm btn-danger" onClick=${onCancel} disabled=${busy}>${busy ? "Canceling…" : "Cancel order"}</button>
    </div>
  </div>`;
}
