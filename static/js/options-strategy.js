import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "./api.js";
import { payoffCurve, requiredShares } from "./payoff.js";
import { html, cls, fmt, toneClass } from "./utils.js";
import { notify, refreshTrading, useStore } from "./store.js";
import { Badge } from "./ui.js";
import { Icon } from "./icons.js";

const STRATEGIES = {
  long_call: {
    label: "Long call",
    desc: "Bullish, limited risk, unlimited reward",
    legs: [{ kind: "call", side: "buy", offset: 0 }],
  },
  long_put: {
    label: "Long put",
    desc: "Bearish, limited risk, limited reward",
    legs: [{ kind: "put", side: "buy", offset: 0 }],
  },
  bull_call_spread: {
    label: "Bull call spread",
    desc: "Buy a lower-strike call, sell a higher-strike call",
    legs: [{ kind: "call", side: "buy", offset: 0 }, { kind: "call", side: "sell", offset: 2 }],
  },
  bear_put_spread: {
    label: "Bear put spread",
    desc: "Buy a higher-strike put, sell a lower-strike put",
    legs: [{ kind: "put", side: "buy", offset: 0 }, { kind: "put", side: "sell", offset: -2 }],
  },
  long_straddle: {
    label: "Long straddle",
    desc: "Buy a call and a put at the same strike",
    legs: [{ kind: "call", side: "buy", offset: 0 }, { kind: "put", side: "buy", offset: 0 }],
  },
  long_strangle: {
    label: "Long strangle",
    desc: "Buy an OTM call and an OTM put, waiting for a big move",
    legs: [{ kind: "call", side: "buy", offset: 2 }, { kind: "put", side: "buy", offset: -2 }],
  },
  // Credit strategies: the combo receives premium. Alpaca quotes the net price as a
  // positive number (see the official iron condor example), so `limit_price` stays
  // unsigned; only the payoff direction flips.
  bear_call_spread: {
    label: "Bear call spread",
    desc: "Sell a lower-strike call, buy a higher-strike call, collect premium",
    credit: true,
    legs: [{ kind: "call", side: "sell", offset: 2 }, { kind: "call", side: "buy", offset: 4 }],
  },
  bull_put_spread: {
    label: "Bull put spread",
    desc: "Sell a higher-strike put, buy a lower-strike put, collect premium",
    credit: true,
    legs: [{ kind: "put", side: "sell", offset: -2 }, { kind: "put", side: "buy", offset: -4 }],
  },
  iron_condor: {
    label: "Iron condor",
    desc: "Sell an OTM put and an OTM call, and buy a further OTM contract on each side as protection",
    credit: true,
    legs: [
      { kind: "put", side: "buy", offset: -4 },
      { kind: "put", side: "sell", offset: -1 },
      { kind: "call", side: "sell", offset: 1 },
      { kind: "call", side: "buy", offset: 4 },
    ],
  },
  // The two `stock` strategies carry a share leg that is NOT part of the order:
  // you must already own 100 shares per contract, and only the option leg is sent.
  covered_call: {
    label: "Covered call",
    desc: "Hold 100 shares and sell a call, collecting premium and capping the upside",
    stock: "long",
    credit: true,
    legs: [{ kind: "call", side: "sell", offset: 2 }],
  },
  protective_put: {
    label: "Protective put",
    desc: "Hold 100 shares and buy a put as downside insurance",
    stock: "long",
    legs: [{ kind: "put", side: "buy", offset: -2 }],
  },
};

function optionRoot(symbol) {
  const match = /^([A-Z]+)\d{6}[CP]\d{8}$/.exec(symbol || "");
  return match ? match[1] : null;
}

function nearestIndex(rows, target) {
  if (!rows.length) return 0;
  let best = 0;
  let distance = Infinity;
  rows.forEach((row, index) => {
    const current = Math.abs(Number(row.strike) - target);
    if (current < distance) { distance = current; best = index; }
  });
  return best;
}

function contractPrice(item) {
  return Number(item?.mid ?? item?.last ?? 0);
}

function defaultStrikes(strategy, calls, puts, spot) {
  const def = STRATEGIES[strategy] || STRATEGIES.long_call;
  const center = Number(spot) || 0;
  return def.legs.map((leg) => {
    const rows = leg.kind === "call" ? calls : puts;
    const atm = nearestIndex(rows, center);
    const index = Math.max(0, Math.min(rows.length - 1, atm + leg.offset));
    return Number(rows[index]?.strike);
  });
}

export function OptionsStrategy({ symbol, chain, expiry, spot }) {
  const [strategy, setStrategy] = useState("long_call");
  const [strikes, setStrikes] = useState({});
  const [qty, setQty] = useState(1);
  const [orderType, setOrderType] = useState("limit");
  const [limitPrice, setLimitPrice] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const store = useStore();
  const calls = chain?.calls || [];
  const puts = chain?.puts || [];
  const def = STRATEGIES[strategy] || STRATEGIES.long_call;
  const canMarket = def.legs.length === 1;
  // Premium direction is declared per strategy. The leg-sum fallback keeps older
  // definitions working, but it reads 0 for a condor (two buys + two sells) and would
  // silently treat a credit as a debit.
  const isCredit = def.credit ?? def.legs.reduce((sum, leg) => sum + (leg.side === "buy" ? 1 : -1), 0) < 0;
  const unboundedProfit = ["long_call", "long_straddle", "long_strangle", "protective_put"].includes(strategy);

  const stockPosition = useMemo(() => {
    const row = store.positions.find((item) => (
      item.symbol === symbol && item.asset_class !== "us_option" && !optionRoot(item.symbol)
    ));
    if (!row) return { qty: 0, basis: null };
    return { qty: Number(row.qty) || 0, basis: Number(row.avg_entry_price) || null };
  }, [store.positions, symbol]);

  // Covered strategies need 100 shares per contract; those shares are never part of the order.
  const shareTarget = def.stock ? requiredShares(qty) : 0;
  const missingShares = Math.max(0, shareTarget - stockPosition.qty);
  const stockBlocked = missingShares > 0;

  const defaults = useMemo(
    () => defaultStrikes(strategy, calls, puts, spot || chain?.spot),
    [strategy, calls, puts, spot, chain?.spot],
  );

  useEffect(() => {
    setStrikes({});
    setPriceTouched(false);
    setOrderType("limit");
    setError("");
  }, [strategy, expiry, symbol]);

  useEffect(() => {
    if (!canMarket && orderType === "market") setOrderType("limit");
  }, [canMarket, orderType]);

  const legs = def.legs.map((leg, index) => {
    const rows = leg.kind === "call" ? calls : puts;
    const target = strikes[index] ?? defaults[index];
    const contract = rows.reduce((best, item) => (
      !best || Math.abs(Number(item.strike) - target) < Math.abs(Number(best.strike) - target) ? item : best
    ), null);
    return { ...leg, index, contract, rows };
  });

  const netMid = legs.reduce((sum, leg) => sum + (leg.side === "buy" ? 1 : -1) * contractPrice(leg.contract), 0);

  useEffect(() => {
    if (priceTouched) return;
    if (calls.length || puts.length) {
      // The premium is always shown as a positive per-share price; the debit/credit
      // direction is carried separately, so a credit ticket must not clamp to 0.01.
      setLimitPrice(Math.max(0.01, Math.abs(Number(netMid || 0))).toFixed(2));
    }
  }, [netMid, priceTouched, calls.length, puts.length]);

  const entry = orderType === "market" ? Math.abs(netMid) : Number(limitPrice) || 0;
  const payoff = useMemo(() => {
    const priced = legs
      .filter((leg) => leg.contract)
      .map((leg) => ({ kind: leg.kind, side: leg.side, strike: Number(leg.contract.strike) }));
    return payoffCurve({
      legs: priced,
      entry,
      qty,
      spot: Number(spot || chain?.spot) || 0,
      // Covered strategies draw the share leg into the chart; it is not an order leg.
      shares: def.stock ? stockPosition.qty : 0,
      basis: stockPosition.basis,
      credit: isCredit,
      unbounded: unboundedProfit,
    });
  }, [legs, entry, qty, spot, chain?.spot, stockPosition.qty, stockPosition.basis, isCredit, unboundedProfit, def.stock]);

  async function submit() {
    setError("");
    if (!legs.length || legs.some((leg) => !leg.contract)) return setError("No option contracts are available for this expiration.");
    if (!Number.isInteger(Number(qty)) || Number(qty) <= 0) return setError("The number of contracts must be a positive integer.");
    if (orderType === "limit" && (!entry || entry <= 0)) return setError("Please enter a valid net limit price.");
    if (stockBlocked) return setError(`Not enough shares: ${shareTarget} shares of ${symbol} are required, you hold ${stockPosition.qty}.`);
    const summary = legs.map((leg) => `${leg.side === "buy" ? "Buy" : "Sell"} ${leg.contract.symbol}`).join(" / ");
    const stockLine = def.stock ? `\nStock ${symbol}: holding ${stockPosition.qty} shares / ${shareTarget} required (not part of this order)` : "";
    const priceLine = `${def.legs.length > 1 ? "Net limit" : "Limit"} $${entry.toFixed(2)}${isCredit ? " (net credit)" : " (net debit)"}`;
    if (!confirm(`${def.label}\n${summary}${stockLine}\n${qty} contract(s), ${orderType === "limit" ? priceLine : "market"}.\n\nSend this to your Alpaca paper account?`)) return;
    setBusy(true);
    try {
      const payload = {
        qty: Number(qty),
        order_type: orderType,
        time_in_force: "day",
        legs: legs.map((leg) => ({
          symbol: leg.contract.symbol,
          side: leg.side,
          ratio_qty: 1,
          position_intent: leg.side === "buy" ? "buy_to_open" : "sell_to_open",
        })),
      };
      if (orderType === "limit") payload.limit_price = Number(entry.toFixed(2));
      await api(`/api/stocks/${encodeURIComponent(symbol)}/options/orders`, { method: "POST", body: payload });
      notify(`${def.label} submitted to your Alpaca paper account`, "success");
      await refreshTrading({ silent: true });
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return html`<div class="card card-pad strategy-card" id="option-strategy">
    <div class="strategy-head">
      <div>
        <div class="card-title">Options strategy desk <${Badge} tone="blue">LEVEL 3<//></div>
        <div class="card-sub">${def.desc} · Expiry ${expiry} · Spot ${fmt.price(spot || chain?.spot)}</div>
      </div>
      <div class="text-right text-xs text-muted">Account options level 3<br />${def.stock ? "The stock leg is not part of the order" : "Multi-leg orders are submitted as a combo limit order"}</div>
    </div>

    <div class="strategy-controls" style="margin-top:12px">
      <div class="field">
        <label>Strategy</label>
        <select class="select" value=${strategy} onChange=${(event) => setStrategy(event.currentTarget.value)}>
          ${Object.entries(STRATEGIES).map(([key, item]) => html`<option value=${key}>${item.label}</option>`)}
        </select>
      </div>
      <div class="field">
        <label>Contracts</label>
        <input class="input" type="number" min="1" step="1" value=${qty} onInput=${(event) => setQty(Number(event.currentTarget.value))} />
      </div>
      <div class="field">
        <label>Order type</label>
        <select class="select" value=${orderType} onChange=${(event) => setOrderType(event.currentTarget.value)}>
          <option value="limit">Limit order</option>
          ${canMarket ? html`<option value="market">Market order</option>` : null}
        </select>
      </div>
      <div class="field">
        <label>${def.legs.length > 1 ? "Net limit (per share)" : "Limit (per share)"}${isCredit ? " · collect premium" : ""}</label>
        <div class="input-wrap">
          <input class="input" type="number" min="0.01" step="0.01" value=${limitPrice} disabled=${orderType === "market"} onInput=${(event) => { setPriceTouched(true); setLimitPrice(event.currentTarget.value); }} />
          <span class="input-suffix">USD</span>
        </div>
      </div>
    </div>

    <div class="strategy-legs" style="margin-top:10px">
      ${legs.map((leg) => html`<div class="strategy-leg">
        <span class=${cls("leg-side", leg.side)}>${leg.side === "buy" ? "Buy" : "Sell"}</span>
        <span class="text-sm">${leg.kind === "call" ? "CALL" : "PUT"}</span>
        <select class="select" value=${leg.contract?.strike ?? ""} onChange=${(event) => { setStrikes((current) => ({ ...current, [leg.index]: Number(event.currentTarget.value) })); setPriceTouched(false); }}>
          ${leg.rows.map((item) => html`<option value=${item.strike}>${fmt.num(item.strike, item.strike % 1 ? 2 : 0)} · ${fmt.price(item.mid ?? item.last)}</option>`)}
        </select>
        <span class="leg-mid text-muted">Bid ${fmt.price(leg.contract?.bid)} / Ask ${fmt.price(leg.contract?.ask)}</span>
        <span class="leg-mid">× ${leg.ratio ?? 1}</span>
      </div>`)}
    </div>

    ${def.stock ? html`<div class="text-sm" style="margin-top:10px;display:flex;gap:14px;flex-wrap:wrap;align-items:baseline">
      <span class="text-muted">Stock leg</span>
      <span>Holding <b>${fmt.num(stockPosition.qty, 4)}</b> shares of ${symbol}</span>
      <span>Need <b>${fmt.num(shareTarget, 0)}</b> shares (${qty} contract(s) × 100)</span>
      ${stockPosition.basis ? html`<span class="text-muted">Cost ${fmt.price(stockPosition.basis)}</span>` : null}
      ${stockBlocked ? html`<span class="negative">${fmt.num(missingShares, 0)} shares short</span>` : html`<span class="positive">Stock leg covered</span>`}
    </div>` : null}
    ${stockBlocked ? html`<div class="error-banner" style="margin-top:8px">Not enough shares: ${def.label} needs 100 shares of ${symbol} per contract, you only hold ${fmt.num(stockPosition.qty, 4)}. Buy the stock first, or pick a strategy that does not depend on shares.</div>` : null}

    <div class="strategy-summary" style="margin-top:10px">
      <div class="metric"><span>Net premium</span><strong>${fmt.money(Math.abs(netMid) * 100 * qty)}</strong><small>${netMid >= 0 ? "Net debit" : "Net credit"} · ${qty} contract(s)</small></div>
      <div class="metric"><span>Max loss</span><strong class="negative">${payoff.maxLoss != null ? fmt.money(payoff.maxLoss) : "—"}</strong><small>${def.stock ? "Includes the stock leg, estimated at the current limit price" : "Estimated at the current net limit price"}</small></div>
      <div class="metric"><span>Max profit</span><strong class="positive">${payoff.maxProfit != null ? fmt.money(payoff.maxProfit) : "Unlimited"}</strong><small>At expiration, fees excluded</small></div>
      <div class="metric"><span>Breakeven</span><strong>${payoff.breakevens.length ? payoff.breakevens.map((value) => fmt.price(value)).join(" / ") : "—"}</strong><small>Underlying price</small></div>
    </div>

    <div class="grid-2" style="gap:12px;margin-top:12px;align-items:stretch">
      <div class="payoff-wrap"><${PayoffChart} data=${payoff.points} spot=${spot || chain?.spot} entry=${entry} /></div>
      <div class="stack" style="gap:8px">
        <div class="modal-note">${def.stock
          ? `The stock leg is not in the order: this order only ${def.legs[0].side === "sell" ? "sells" : "buys"} the option, and the ${shareTarget} shares of ${symbol} must already be in your account.`
          : `Multi-leg options are sent as a single mleg combo order, and all legs fill together, which avoids naked-leg risk.${isCredit ? " For a credit, still enter the net limit as a positive number (Alpaca uses the absolute value)." : ""}`}Options trading is risky and is for learning only.</div>
        ${error ? html`<div class="error-banner">${error}</div>` : null}
        <button class="btn btn-primary" disabled=${busy || !legs.length || stockBlocked} onClick=${submit}>${busy ? "Submitting…" : `Submit ${def.label}`}</button>
        <button class="btn btn-sm" onClick=${() => { setPriceTouched(false); setStrikes({}); }}>Reset default strikes</button>
      </div>
    </div>
  </div>`;
}

function PayoffChart({ data = [], spot, entry }) {
  if (!data.length) return html`<div class="chart-empty" style="height:170px">No payoff chart yet</div>`;
  const width = 600;
  const height = 180;
  const pad = 16;
  const minPrice = data[0].price;
  const maxPrice = data[data.length - 1].price;
  const values = data.map((point) => point.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const x = (price) => pad + ((price - minPrice) / (maxPrice - minPrice || 1)) * (width - pad * 2);
  const y = (value) => pad + (1 - (value - minValue) / (maxValue - minValue || 1)) * (height - pad * 2);
  const path = data.map((point, index) => `${index ? "L" : "M"}${x(point.price).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const zero = y(0);
  return html`<svg viewBox=${`0 0 ${width} ${height}`} role="img" aria-label="Payoff at expiration">
    <line x1=${pad} y1=${zero} x2=${width - pad} y2=${zero} stroke="var(--line-strong)" stroke-dasharray="4 4" />
    <line x1=${x(spot || minPrice)} y1=${pad} x2=${x(spot || minPrice)} y2=${height - pad} stroke="var(--line)" stroke-dasharray="3 3" />
    <path d=${path} fill="none" stroke="var(--brand)" stroke-width="2.2" />
    <circle cx=${x(spot || minPrice)} cy=${y(0)} r="3" fill="var(--brand)" />
    <text x=${pad} y=${height - 2} fill="var(--muted-2)" font-size="9">${fmt.price(minPrice)}</text>
    <text x=${width - pad} y=${height - 2} fill="var(--muted-2)" font-size="9" text-anchor="end">${fmt.price(maxPrice)}</text>
    <text x=${x(spot || minPrice)} y=${pad - 4} fill="var(--muted)" font-size="9" text-anchor="middle">Spot</text>
    <text x=${width - pad} y=${pad + 8} fill="var(--muted-2)" font-size="9" text-anchor="end">Limit ${fmt.price(entry)}</text>
  </svg>`;
}

export function OptionPositions({ symbol }) {
  const store = useStore();
  const [busy, setBusy] = useState("");
  const positions = store.positions.filter((item) => (
    optionRoot(item.symbol) === symbol && (item.asset_class === "us_option" || optionRoot(item.symbol))
  ));
  if (!positions.length) return null;

  async function closePosition(item) {
    if (!confirm(`Close the entire ${item.symbol} option position?`)) return;
    setBusy(item.symbol);
    try {
      await api(`/api/stocks/${encodeURIComponent(symbol)}/options/positions/${encodeURIComponent(item.symbol)}`, { method: "DELETE" });
      notify(`Close submitted for ${item.symbol}`, "success");
      await refreshTrading({ silent: true });
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  }

  async function optionAction(item, action) {
    const label = action === "exercise" ? "exercise" : "do-not-exercise";
    if (!confirm(`Submit a ${label} instruction for ${item.symbol}?`)) return;
    setBusy(item.symbol);
    try {
      await api(`/api/stocks/${encodeURIComponent(symbol)}/options/positions/${encodeURIComponent(item.symbol)}/${action}`, { method: "POST" });
      notify(`${label} instruction submitted for ${item.symbol}`, "success");
      await refreshTrading({ silent: true });
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  }

  return html`<div class="card card-pad">
    <div class="row-between"><div><div class="card-title">Option positions</div><div class="card-sub">Option contracts on ${symbol}</div></div><${Badge} tone="blue">${positions.length}<//></div>
    <div class="option-positions" style="margin-top:8px">
      ${positions.map((item) => html`<div class="option-position-row">
        <div><b>${optionRoot(item.symbol)}</b><div class="text-xs text-muted">${item.symbol}</div></div>
        <div><span class="text-xs text-muted">Quantity</span><b>${fmt.num(item.qty, 4)}</b></div>
        <div><span class="text-xs text-muted">Cost</span><b>${fmt.price(item.avg_entry_price)}</b></div>
        <div><span class="text-xs text-muted">Last</span><b>${fmt.price(item.current_price)}</b></div>
        <div><span class="text-xs text-muted">Market value</span><b>${fmt.money(item.market_value)}</b></div>
        <div><span class="text-xs text-muted">Unrealized P&L</span><b class=${toneClass(item.unrealized_pl)}>${fmt.moneySigned(item.unrealized_pl)}</b></div>
        <div class="watch-actions">
          <button class="btn btn-sm" disabled=${busy === item.symbol} onClick=${() => optionAction(item, "exercise")}>Exercise</button>
          <button class="btn btn-sm" disabled=${busy === item.symbol} onClick=${() => optionAction(item, "do-not-exercise")}>Do not exercise</button>
          <button class="btn btn-sm btn-danger" disabled=${busy === item.symbol} onClick=${() => closePosition(item)}>${busy === item.symbol ? "…" : "Close"}</button>
        </div>
      </div>`)}
    </div>
  </div>`;
}