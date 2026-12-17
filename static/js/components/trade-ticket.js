import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, toneClass } from "../utils.js";
import { useAsync } from "../hooks.js";
import { useLive } from "../stream.js";
import { closeTrade, notify, refreshTrading, useStore } from "../store.js";
import { Icon } from "../icons.js";
import { Modal, Logo } from "../ui.js";

const ORDER_TYPES = [
  { value: "market", label: "Market order · fills immediately at the market price" },
  { value: "limit", label: "Limit order · fills at the price you set" },
  { value: "stop", label: "Stop market order · becomes a market order once triggered" },
  { value: "stop_limit", label: "Stop-limit order · places a limit order once triggered" },
  { value: "trailing_stop", label: "Trailing stop order · a protective order that follows the price" },
];

const TIF_OPTIONS = [
  ["day", "DAY · valid for the day"],
  ["gtc", "GTC · good until canceled"],
  ["opg", "OPG · fills at the open"],
  ["cls", "CLS · fills at the close"],
  ["ioc", "IOC · fill immediately or cancel"],
  ["fok", "FOK · fill completely or cancel"],
];

export function TradeTicketOverlay() {
  const store = useStore();
  if (!store.tradeModal) return null;
  const { symbol, side } = store.tradeModal;
  return html`<${TradeTicket} key=${`${symbol}-${side}`} symbol=${symbol} initialSide=${side} />`;
}

function TradeTicket({ symbol, initialSide }) {
  const store = useStore();
  const [side, setSide] = useState(initialSide || "buy");
  const [orderType, setOrderType] = useState("market");
  const [qtyMode, setQtyMode] = useState("shares");
  const [qty, setQty] = useState("");
  const [notional, setNotional] = useState("");
  const [limitPrice, setLimitPrice] = useState("");
  const [stopPrice, setStopPrice] = useState("");
  const [trailMode, setTrailMode] = useState("percent");
  const [trailValue, setTrailValue] = useState("5");
  const [tif, setTif] = useState("day");
  const [extendedHours, setExtendedHours] = useState(false);
  const [orderClass, setOrderClass] = useState("simple");
  const [takeProfit, setTakeProfit] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [clientOrderId, setClientOrderId] = useState("");
  const [allowShort, setAllowShort] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const { data: snapshot } = useAsync(() => api(`/api/stocks/${encodeURIComponent(symbol)}/snapshot`), [symbol]);
  const { ticks } = useLive([symbol]);
  const tick = ticks[symbol] || {};
  const marketPrice = tick.price ?? snapshot?.price ?? null;
  const previousClose = snapshot?.previous_close ?? null;
  const change = marketPrice != null && previousClose ? marketPrice - previousClose : snapshot?.change;
  const changePct = change != null && previousClose ? change / previousClose : snapshot?.change_pct;
  const position = store.positions.find((item) => item.symbol === symbol);
  const held = Number(position?.qty_available ?? position?.qty ?? 0);
  const buyingPower = Number(store.account?.buying_power ?? 0);
  const accountType = store.account?.multiplier ? `Margin ${store.account.multiplier}x` : "Cash account";

  useEffect(() => {
    if (!marketPrice) return;
    setLimitPrice((current) => (current === "" ? Number(marketPrice).toFixed(2) : current));
    setStopPrice((current) => (current === "" ? (Number(marketPrice) * 0.95).toFixed(2) : current));
    setTakeProfit((current) => (current === "" ? (Number(marketPrice) * 1.1).toFixed(2) : current));
    setStopLoss((current) => (current === "" ? (Number(marketPrice) * 0.95).toFixed(2) : current));
  }, [marketPrice]);

  useEffect(() => {
    if (position && initialSide === "sell") setQty((current) => (current === "" ? String(Math.min(Number(position.qty_available ?? position.qty), 1000000)) : current));
  }, [position, initialSide]);

  useEffect(() => {
    if (side === "sell") {
      setOrderClass((value) => (value === "bracket" ? "simple" : value));
      setQtyMode("shares");
    }
    if (orderType !== "market" && qtyMode === "notional") setQtyMode("shares");
  }, [side, orderType, qtyMode]);

  const needsLimit = orderType === "limit" || orderType === "stop_limit";
  const needsStop = orderType === "stop" || orderType === "stop_limit";
  const isTrailing = orderType === "trailing_stop";
  const isFractional = qtyMode === "shares" && qty !== "" && !Number.isInteger(Number(qty));
  const estimatedQty = qtyMode === "notional"
    ? (marketPrice ? Number(notional || 0) / Number(marketPrice) : 0)
    : Number(qty || 0);
  const estimatedValue = qtyMode === "notional" ? Number(notional || 0) : estimatedQty * Number(marketPrice || limitPrice || 0);

  const disabledReason = useMemo(() => {
    if (!symbol) return "Please choose a stock.";
    if (side === "sell" && qtyMode === "notional") return "Use a share quantity for sell orders.";
    if (orderClass !== "simple" && (orderType === "stop" || orderType === "stop_limit" || isTrailing)) return "Bracket / OCO / OTO orders only support a market or limit parent order.";
    if (orderClass === "bracket" && side === "sell") return "Bracket orders only support the buy side for now.";
    return "";
  }, [symbol, side, qtyMode, orderClass, orderType, isTrailing]);

  function buildPayload() {
    const payload = {
      symbol,
      side,
      order_type: orderType,
      time_in_force: tif,
      extended_hours: extendedHours,
      allow_short: allowShort,
    };
    if (qtyMode === "notional") payload.notional = Number(notional);
    else payload.qty = Number(qty);
    if (needsLimit) payload.limit_price = Number(limitPrice);
    if (needsStop) payload.stop_price = Number(stopPrice);
    if (isTrailing) {
      if (trailMode === "percent") payload.trail_percent = Number(trailValue);
      else payload.trail_price = Number(trailValue);
    }
    if (orderClass !== "simple") {
      payload.order_class = orderClass;
      if (takeProfit) payload.take_profit = Number(takeProfit);
      if (stopLoss) payload.stop_loss = Number(stopLoss);
    }
    if (clientOrderId.trim()) payload.client_order_id = clientOrderId.trim();
    return payload;
  }

  function validate() {
    if (!qtyMode || (qtyMode === "shares" && (!qty || Number(qty) <= 0))) return "Please enter a valid share quantity.";
    if (qtyMode === "notional" && (!notional || Number(notional) <= 0)) return "Please enter a valid amount.";
    if (needsLimit && (!limitPrice || Number(limitPrice) <= 0)) return "Please enter a valid limit price.";
    if (needsStop && (!stopPrice || Number(stopPrice) <= 0)) return "Please enter a valid stop price.";
    if (isTrailing && (!trailValue || Number(trailValue) <= 0)) return "Please enter a valid trail value.";
    if (side === "sell" && qtyMode === "shares" && Number(qty) > held && !allowShort) {
      return `You can sell ${held} shares. To go short, check "Allow short selling" in Advanced options.`;
    }
    if (orderClass === "bracket" && (!takeProfit || !stopLoss)) return "A bracket order needs both a take-profit price and a stop-loss price.";
    if (orderClass === "oco" && (!takeProfit || !stopLoss)) return "An OCO order needs both a take-profit price and a stop-loss price.";
    if (orderClass === "oto" && !takeProfit && !stopLoss) return "An OTO order needs at least one take-profit or stop-loss exit.";
    if (clientOrderId.trim().length > 48) return "client order id can be at most 48 characters.";
    if (extendedHours && (orderType !== "limit" || tif !== "day")) return "Extended hours only support limit orders with DAY time in force.";
    if (extendedHours && isFractional) return "Extended-hours orders require whole shares.";
    if (isFractional && (orderType !== "market" || tif !== "day" || extendedHours)) return "Fractional shares only support market orders with DAY time in force outside extended hours.";
    return "";
  }

  async function submit(event) {
    event.preventDefault();
    const message = validate() || disabledReason;
    if (message) {
      setError(message);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await api("/api/orders", { method: "POST", body: buildPayload() });
      closeTrade();
      notify(`Paper ${side === "buy" ? "buy" : "sell"} order for ${symbol} submitted`, "success");
      await refreshTrading({ silent: true });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSubmitting(false);
    }
  }

  return html`<div class="modal-backdrop" onMouseDown=${(event) => { if (event.target === event.currentTarget) closeTrade(); }}>
    <form class="modal" onSubmit=${submit}>
      <div class="modal-head">
        <div class="row" style="gap:11px">
          <${Logo} symbol=${symbol} />
          <div>
            <h2 style="font-size:16px">${symbol} paper trade</h2>
            <div class="card-sub">Alpaca paper account · ${accountType}</div>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" onClick=${closeTrade} aria-label="Close"><${Icon} name="x" size=${16} /></button>
      </div>

      <div class="modal-body">
        <div class="ticket-side">
          <button type="button" class=${cls("buy", side === "buy" && "active")} onClick=${() => setSide("buy")}>Buy</button>
          <button type="button" class=${cls("sell", side === "sell" && "active")} onClick=${() => setSide("sell")}>Sell</button>
        </div>

        <div class="row-between" style="background:var(--surface-2);border-radius:9px;padding:9px 11px">
          <div>
            <div class="text-xs text-muted">Last price</div>
            <div style="font-size:17px;font-weight:800" class="tabular">${marketPrice != null ? fmt.price(marketPrice) : "—"}</div>
          </div>
          <div class="text-right">
            <div class=${cls("text-sm", toneClass(changePct))} style="font-weight:700">${change != null ? fmt.moneySigned(change) : "—"} ${changePct != null ? fmt.pct(changePct) : ""}</div>
            <div class="text-xs text-muted">${position ? `Holding ${fmt.num(position.qty, 4)} shares · ${fmt.num(held, 4)} sellable` : "No position"}</div>
          </div>
        </div>

        <div class="field">
          <label>Order type</label>
          <select class="select" value=${orderType} onChange=${(event) => setOrderType(event.currentTarget.value)}>
            ${ORDER_TYPES.map((item) => html`<option value=${item.value}>${item.label}</option>`)}
          </select>
        </div>

        ${orderType === "market" && side === "buy" && html`<div class="seg">
          <button type="button" class=${cls(qtyMode === "shares" && "active")} onClick=${() => setQtyMode("shares")}>Shares</button>
          <button type="button" class=${cls(qtyMode === "notional" && "active")} onClick=${() => setQtyMode("notional")}>Amount</button>
        </div>`}

        <div class="grid-2" style="gap:9px">
          ${qtyMode === "notional" ? html`<div class="field">
            <label>Amount (USD)</label>
            <div class="input-wrap"><input class="input" type="number" min="1" step="1" value=${notional} onInput=${(event) => setNotional(event.currentTarget.value)} placeholder="e.g. 500" /><span class="input-suffix">USD</span></div>
          </div>` : html`<div class="field">
            <label>Quantity (shares)</label>
            <div class="input-wrap"><input class="input" type="number" min="0.0001" step="0.0001" value=${qty} onInput=${(event) => setQty(event.currentTarget.value)} placeholder="e.g. 10" /><span class="input-suffix">shares</span></div>
          </div>`}
          ${needsLimit ? html`<div class="field">
            <label>Limit price</label>
            <div class="input-wrap"><input class="input" type="number" min="0.01" step="0.01" value=${limitPrice} onInput=${(event) => setLimitPrice(event.currentTarget.value)} /><span class="input-suffix">USD</span></div>
          </div>` : needsStop ? html`<div class="field">
            <label>Stop price</label>
            <div class="input-wrap"><input class="input" type="number" min="0.01" step="0.01" value=${stopPrice} onInput=${(event) => setStopPrice(event.currentTarget.value)} /><span class="input-suffix">USD</span></div>
          </div>` : isTrailing ? html`<div class="field">
            <label>Trail method</label>
            <select class="select" value=${trailMode} onChange=${(event) => setTrailMode(event.currentTarget.value)}>
              <option value="percent">Percent</option>
              <option value="price">Fixed amount</option>
            </select>
          </div>` : html`<div class="field">
            <label>Estimated price</label>
            <div class="input-wrap"><input class="input" value=${marketPrice != null ? marketPrice.toFixed(2) : ""} disabled /><span class="input-suffix">Market</span></div>
          </div>`}
        </div>

        ${orderType === "stop_limit" && html`<div class="field">
          <label>Limit price</label>
          <div class="input-wrap"><input class="input" type="number" min="0.01" step="0.01" value=${limitPrice} onInput=${(event) => setLimitPrice(event.currentTarget.value)} /><span class="input-suffix">USD</span></div>
        </div>`}

        ${isTrailing && html`<div class="field">
          <label>${trailMode === "percent" ? "Trail percent" : "Trail amount"}</label>
          <div class="input-wrap"><input class="input" type="number" min="0.01" step="0.01" value=${trailValue} onInput=${(event) => setTrailValue(event.currentTarget.value)} /><span class="input-suffix">${trailMode === "percent" ? "%" : "USD"}</span></div>
        </div>`}

        <div class="ticket-summary">
          <div class="row"><span>Estimated ${qtyMode === "notional" ? "shares" : "amount"}</span><b>${qtyMode === "notional" ? `${fmt.num(estimatedQty, 4)} shares` : fmt.money(estimatedValue)}</b></div>
          <div class="row"><span>Available buying power</span><b>${fmt.money(buyingPower)}</b></div>
          ${side === "sell" && html`<div class="row"><span>Sellable shares</span><b>${fmt.num(held, 4)} shares</b></div>`}
        </div>

        <button type="button" class="btn btn-ghost btn-sm" style="justify-self:start;padding:0" onClick=${() => setAdvanced((value) => !value)}>
          <${Icon} name=${advanced ? "chevronDown" : "chevronRight"} size=${13} />Advanced options (time in force, order class, client id)
        </button>

        ${advanced && html`<div class="ticket-advanced">
          <div class="field">
            <label>Time in force</label>
            <select class="select" value=${tif} onChange=${(event) => setTif(event.currentTarget.value)}>
              ${TIF_OPTIONS.map(([value, label]) => html`<option value=${value}>${label}</option>`)}
            </select>
          </div>
          <label class="ticket-toggle">
            <span>Allow fills during extended hours ${extendedHours ? html`<span class="badge badge-amber">Pre / after</span>` : null}</span>
            <input type="checkbox" checked=${extendedHours} onChange=${(event) => setExtendedHours(event.currentTarget.checked)} />
          </label>
          <div class="field">
            <label>Order class</label>
            <select class="select" value=${orderClass} onChange=${(event) => setOrderClass(event.currentTarget.value)}>
              <option value="simple">Simple order</option>
              <option value="bracket" disabled=${side === "sell"}>Bracket (buy only)</option>
              <option value="oco">OCO · take-profit and stop-loss are mutually exclusive</option>
              <option value="oto">OTO · the parent order triggers an attached order</option>
            </select>
          </div>
          ${orderClass !== "simple" && html`<div class="grid-2" style="gap:9px">
            <div class="field"><label>Take-profit price${orderClass === "oto" ? " (optional)" : ""}</label><input class="input input-sm" type="number" min="0.01" step="0.01" value=${takeProfit} onInput=${(event) => setTakeProfit(event.currentTarget.value)} /></div>
            <div class="field"><label>Stop-loss price${orderClass === "oto" ? " (optional)" : ""}</label><input class="input input-sm" type="number" min="0.01" step="0.01" value=${stopLoss} onInput=${(event) => setStopLoss(event.currentTarget.value)} /></div>
          </div>`}
          <div class="field">
            <label>Client order ID (optional, max 48 characters)</label>
            <div class="row" style="gap:6px">
              <input class="input input-sm grow" maxlength="48" value=${clientOrderId} onInput=${(event) => setClientOrderId(event.currentTarget.value)} placeholder="Leave empty to let Alpaca generate one" />
              <button type="button" class="btn btn-sm" onClick=${() => setClientOrderId(`mt-${symbol.toLowerCase()}-${Date.now().toString(36)}`)}>Generate</button>
            </div>
          </div>
          <label class="ticket-toggle">
            <span>Allow short selling (sell more than you hold)</span>
            <input type="checkbox" checked=${allowShort} onChange=${(event) => setAllowShort(event.currentTarget.checked)} />
          </label>
          <p class="text-xs text-muted">Extended hours only support limit orders with DAY time in force and whole shares; fractional shares only support market orders with DAY. Bracket orders are buy-only; OCO needs both take-profit and stop-loss; OTO needs at least one exit.</p>
        </div>`}

        ${error && html`<div class="error-banner">${error}</div>`}
        ${disabledReason && !error && html`<div class="error-banner">${disabledReason}</div>`}

        <div class="modal-note">This order is only sent to your Alpaca paper account and involves no real money. Confirm the side, quantity and price before submitting.</div>

        <div class="modal-actions">
          <button type="button" class="btn" onClick=${closeTrade}>Cancel</button>
          <button type="submit" class=${cls("btn", side === "buy" ? "btn-buy" : "btn-sell")} disabled=${submitting}>
            ${submitting ? html`<span class="spinner" />Submitting…` : `Confirm ${side === "buy" ? "buy" : "sell"}`}
          </button>
        </div>
      </div>
    </form>
  </div>`;
}

export function ModifyOrderOverlay({ order, onClose, onDone }) {
  const [qty, setQty] = useState(order.qty != null ? String(order.qty) : "");
  const [limitPrice, setLimitPrice] = useState(order.limit_price != null ? String(order.limit_price) : "");
  const [stopPrice, setStopPrice] = useState(order.stop_price != null ? String(order.stop_price) : "");
  const [trail, setTrail] = useState(order.trail_price != null ? String(order.trail_price) : "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const body = {};
      if (qty) body.qty = Number(qty);
      if (limitPrice) body.limit_price = Number(limitPrice);
      if (stopPrice) body.stop_price = Number(stopPrice);
      if (trail) body.trail = Number(trail);
      const updated = await api(`/api/orders/${order.id}`, { method: "PATCH", body });
      notify(`Order modified, new order id ${String(updated.id).slice(0, 8)}…`, "success");
      onClose?.();
      await onDone?.(updated);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSubmitting(false);
    }
  }

  return html`<${Modal} title=${`Modify order · ${order.symbol}`} subtitle="Alpaca replaces the old order with a new one, so the order id changes." onClose=${onClose}>
    <form class="stack" onSubmit=${submit}>
      <div class="field"><label>Quantity (shares)</label><input class="input" type="number" min="0.0001" step="0.0001" value=${qty} onInput=${(event) => setQty(event.currentTarget.value)} /></div>
      ${order.type === "limit" && html`<div class="field"><label>Limit price</label><input class="input" type="number" min="0.01" step="0.01" value=${limitPrice} onInput=${(event) => setLimitPrice(event.currentTarget.value)} /></div>`}
      ${["stop", "stop_limit"].includes(order.type) && html`<div class="field"><label>Stop price</label><input class="input" type="number" min="0.01" step="0.01" value=${stopPrice} onInput=${(event) => setStopPrice(event.currentTarget.value)} /></div>`}
      ${order.type === "trailing_stop" && html`<div class="field"><label>Trail amount</label><input class="input" type="number" min="0.01" step="0.01" value=${trail} onInput=${(event) => setTrail(event.currentTarget.value)} /></div>`}
      ${error && html`<div class="error-banner">${error}</div>`}
      <div class="modal-note">The old order is replaced after the change. Refresh the order list to confirm the new order status.</div>
      <div class="modal-actions">
        <button type="button" class="btn" onClick=${onClose}>Cancel</button>
        <button class="btn btn-primary" disabled=${submitting}>${submitting ? "Submitting…" : "Save changes"}</button>
      </div>
    </form>
  <//>`;
}
