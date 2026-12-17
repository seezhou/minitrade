import { useEffect, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, dateShort, timeRange, isEarlyClose, toneClass } from "../utils.js";
import { useAsync, useDocumentTitle } from "../hooks.js";
import { notify, refreshTrading, useStore } from "../store.js";
import { navigate } from "../router.js";
import { Icon } from "../icons.js";
import { PageHead, Card, Badge, ErrorBanner, LoadingRow, Empty } from "../ui.js";

export function AccountPage() {
  const store = useStore();
  const configQuery = useAsync(() => api("/api/account/config"), []);
  const config = configQuery.data;
  const calendarQuery = useAsync(() => api("/api/calendar?days=10"), []);
  useDocumentTitle("Account");

  useEffect(() => {
    refreshTrading({ silent: true });
  }, []);

  const account = store.account;
  const equity = account?.portfolio_value ?? account?.equity;
  const cash = Number(account?.cash || 0);
  const longValue = Number(account?.long_market_value || 0);
  const totalAssets = cash + Math.abs(longValue);
  const cashPct = totalAssets ? cash / totalAssets : 0;
  const longPct = totalAssets ? Math.abs(longValue) / totalAssets : 0;
  const optionsLevel = account?.options_trading_level ?? account?.options_approved_level;
  const accountNumber = account?.account_number
    ? `${account.account_number.slice(0, 4)}••••${account.account_number.slice(-2)}`
    : "—";

  return html`<div>
    <${PageHead}
      eyebrow="Account & data · Paper Trading"
      title="Account"
      sub="Review the paper account status, the buying power breakdown, trading configuration and the trading calendar."
      actions=${html`<a class="btn btn-sm" href="/api/docs" target="_blank" rel="noreferrer"><${Icon} name="external" size=${13} />API docs</a><button class="btn btn-primary btn-sm" onClick=${() => refreshTrading()}><${Icon} name="refresh" size=${14} />Refresh account</button>`}
    />
    ${store.tradingError && html`<${ErrorBanner} message=${store.tradingError} onRetry=${() => refreshTrading()} />`}

    ${!account ? html`<${Card}><${LoadingRow} label="Reading the Alpaca account…" /><//>` : html`<div class="stack">
      <div class="hero-account">
        <div class="hero-label"><span class="dot live" />Account status · ${account.status}</div>
        <div class="hero-value">${fmt.money(equity)}</div>
        <div class="hero-delta ${toneClass(account.day_pl)}">${account.day_pl != null ? `${fmt.moneySigned(account.day_pl)} (${fmt.pct(account.day_pl_pct)})` : "—"} <span class="muted">Today's P&L</span></div>
        <div class="hero-metrics">
          <div class="hero-metric"><span>Account number</span><strong>${accountNumber}</strong></div>
          <div class="hero-metric"><span>Account type</span><strong>Paper · ${account.multiplier ? `Margin ${account.multiplier}x` : "Cash"}</strong></div>
          <div class="hero-metric"><span>Buying power</span><strong>${fmt.money(account.buying_power)}</strong></div>
          <div class="hero-metric"><span>Created</span><strong>${fmt.dateLong(account.created_at)}</strong></div>
        </div>
        <div class="hero-actions"><${Badge} tone="green">PAPER ONLY<//></div>
      </div>

      <div class="grid grid-2">
        <${Card}>
          <div class="card-head"><div><div class="card-title">Balance breakdown</div><div class="card-sub">Split by account assets, to show where buying power comes from</div></div><${Badge} tone="neutral">USD<//></div>
          <div class="card-body">
            <div class="balance-bar">
              <div class="balance-row"><span>Cash</span><div class="balance-track"><i style=${`width:${(cashPct * 100).toFixed(1)}%;background:#0f9d76`} /></div><b>${fmt.money(cash)}</b></div>
              <div class="balance-row"><span>Long market value</span><div class="balance-track"><i style=${`width:${(longPct * 100).toFixed(1)}%;background:#3b82f6`} /></div><b>${fmt.money(longValue)}</b></div>
              <div class="balance-row"><span>Initial margin</span><div class="balance-track"><i style=${`width:${equity ? Math.min(100, (Number(account.initial_margin || 0) / Number(equity)) * 100) : 0}%;background:#f59e0b`} /></div><b>${fmt.money(account.initial_margin)}</b></div>
              <div class="balance-row"><span>Maintenance margin</span><div class="balance-track"><i style=${`width:${equity ? Math.min(100, (Number(account.maintenance_margin || 0) / Number(equity)) * 100) : 0}%;background:#e11d48`} /></div><b>${fmt.money(account.maintenance_margin)}</b></div>
            </div>
            <div class="divider" />
            <div class="key-stats">
              <div><span>Cash</span><strong>${fmt.money(account.cash)}</strong></div>
              <div><span>Portfolio value</span><strong>${fmt.money(account.portfolio_value)}</strong></div>
              <div><span>Reg T buying power</span><strong>${fmt.money(account.regt_buying_power)}</strong></div>
              <div><span>Effective buying power</span><strong>${fmt.money(account.effective_buying_power)}</strong></div>
              <div><span>Options buying power</span><strong>${fmt.money(account.options_buying_power)}</strong></div>
              <div><span>SMA</span><strong>${fmt.money(account.sma)}</strong></div>
            </div>
          </div>
        <//>

        <${Card}>
          <div class="card-head"><div><div class="card-title">Trading configuration</div><div class="card-sub">Alpaca account configuration and permissions</div></div><${Badge} tone="blue">ACCOUNT<//></div>
          <div class="card-body">
            <div class="key-stats">
              <div><span>Account status</span><strong>${account.status}</strong></div>
              <div><span>Day trades</span><strong>${account.daytrade_count ?? "—"}</strong></div>
              <div><span>PDT flag</span><strong>${account.pattern_day_trader ? "Yes" : "No"}</strong></div>
              <div><span>Short selling</span><strong>${account.shorting_enabled ? "Yes" : "No"}</strong></div>
              <div><span>Options level</span><strong>Level ${optionsLevel ?? "—"}</strong></div>
              <div><span>Crypto status</span><strong>${account.crypto_status || "—"}</strong></div>
              <div><span>Fractional trading</span><strong>${config?.fractional_trading ? "On" : "Off"}</strong></div>
              <div><span>Max leverage</span><strong>${config?.max_margin_multiplier ?? account.multiplier ?? "—"}x</strong></div>
              <div><span>No shorting</span><strong>${config?.no_shorting ? "Yes" : "No"}</strong></div>
              <div><span>Trade suspended</span><strong>${config?.suspend_trade ? "Yes" : "No"}</strong></div>
              <div><span>Account blocked</span><strong>${account.account_blocked ? "Yes" : "No"}</strong></div>
              <div><span>Transfers blocked</span><strong>${account.transfers_blocked ? "Yes" : "No"}</strong></div>
            </div>
            <p class="text-xs text-muted" style="margin-top:10px;line-height:1.55">Configuration comes from the Alpaca account configurations endpoint. The editable fields are in the "Account configuration" card below, one field at a time.</p>
          </div>
        <//>
      </div>

      <${AccountConfigCard} config=${config} reload=${configQuery.reload} />

      <${RealizedPnlCard} />

      <div class="grid grid-2">
        <${Card}>
          <div class="card-head"><div><div class="card-title">Trading calendar</div><div class="card-sub">Alpaca market calendar · US Eastern time</div></div><${Badge} tone="neutral">CALENDAR<//></div>
          <div class="card-body">
            ${calendarQuery.loading ? html`<${LoadingRow} />` : (calendarQuery.data?.upcoming || []).map((item) => html`<div class="calendar-row">
              <div class="date"><b>${dateShort(item.date)}</b>${item.date === calendarQuery.data.today ? html`<${Badge} tone="green">Today<//>` : null}</div>
              <span>${timeRange(item.open, item.close)}${isEarlyClose(item.close) ? " · Early close" : ""}</span>
            </div>`)}
            <p class="text-xs text-muted" style="margin-top:10px">Time zone: America/New_York. Early-close days are marked in the calendar.</p>
          </div>
        <//>

        <${Card}>
          <div class="card-head"><div><div class="card-title">Data & API</div><div class="card-sub">Capability matrix, permission limits and system info</div></div><${Icon} name="layers" size=${17} className="muted" /></div>
          <div class="card-body">
            <div class="key-stats">
              <div><span>Quote feed</span><strong>Delayed SIP</strong></div>
              <div><span>Delay</span><strong>About 15 minutes</strong></div>
              <div><span>Trading mode</span><strong>Paper</strong></div>
              <div><span>Options level</span><strong>Level ${optionsLevel ?? "—"}</strong></div>
            </div>
            <div class="divider" />
            <p class="text-sm text-muted" style="line-height:1.65">The full Alpaca capability matrix, data delay notes, account permissions and API docs link now live on a separate data page.</p>
            <button class="btn btn-primary btn-sm btn-block" style="margin-top:10px" onClick=${() => navigate("/data")}>Open the Data & API page <${Icon} name="chevronRight" size=${12} /></button>
          </div>
        <//>
      </div>
    </div>`}
  </div>`;
}

const CONFIG_TOGGLES = [
  ["no_shorting", "No shorting", "New short positions cannot be opened once this is on."],
  ["fractional_trading", "Fractional trading", "Allows orders by amount or in fractional shares."],
  ["disable_overnight_trading", "Disable overnight trading", "Turns off trading during the overnight session."],
  ["ptp_no_exception_entry", "No PTP exception entry", "Restricts exception entries after PDT is triggered."],
  ["suspend_trade", "Suspend trading", "All new orders are rejected while this is on; turn it back off right after testing."],
];

function AccountConfigCard({ config, reload }) {
  const [busy, setBusy] = useState("");
  const [margin, setMargin] = useState("");

  useEffect(() => {
    setMargin(config?.max_margin_multiplier != null ? String(config.max_margin_multiplier) : "");
  }, [config?.max_margin_multiplier]);

  async function patch(field, value, label, display) {
    if (!confirm(`Change "${label}" to ${display}?\n\nThis writes directly to your Alpaca paper account configuration.`)) return;
    setBusy(field);
    try {
      await api("/api/account/config", { method: "PATCH", body: { [field]: value } });
      notify(`Updated "${label}"`, "success");
      await reload?.();
      await refreshTrading({ silent: true });
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  }

  return html`<${Card}>
    <div class="card-head">
      <div><div class="card-title">Account configuration</div><div class="card-sub">Synced with Alpaca /v2/account/configurations, one field at a time</div></div>
      <${Badge} tone="amber">Careful<//>
    </div>
    <div class="card-body">
      ${!config ? html`<${LoadingRow} label="Reading the account configuration…" />` : html`<div class="table-wrap"><table class="table">
        <thead><tr><th>Setting</th><th>Current value</th><th class="r">Action</th></tr></thead>
        <tbody>
          ${CONFIG_TOGGLES.map(([key, label, note]) => {
            const current = Boolean(config[key]);
            return html`<tr>
              <td><b>${label}</b><div class="text-xs text-muted">${note}</div></td>
              <td>${current ? html`<${Badge} tone="green">On<//>` : html`<${Badge} tone="neutral">Off<//>`}</td>
              <td class="r"><button class=${cls("btn btn-sm", key === "suspend_trade" && !current && "btn-danger")} disabled=${busy === key} onClick=${() => patch(key, !current, label, current ? "off" : "on")}>${busy === key ? "Saving…" : current ? "Turn off" : "Turn on"}</button></td>
            </tr>`;
          })}
          <tr>
            <td><b>Max leverage</b><div class="text-xs text-muted">Margin multiplier, from 1 to 4.</div></td>
            <td>${config.max_margin_multiplier != null ? `${config.max_margin_multiplier}x` : "—"}</td>
            <td class="r">
              <div class="row" style="gap:6px;justify-content:flex-end">
                <input class="input input-sm" style="width:76px" type="number" min="1" max="4" step="1" value=${margin} onInput=${(event) => setMargin(event.currentTarget.value)} />
                <button class="btn btn-sm" disabled=${busy === "max_margin_multiplier" || !margin} onClick=${() => {
                  const value = Number(margin);
                  if (!Number.isInteger(value) || value < 1 || value > 4) {
                    notify("Max leverage must be an integer from 1 to 4", "error");
                    return;
                  }
                  patch("max_margin_multiplier", value, "Max leverage", `${value}x`);
                }}>${busy === "max_margin_multiplier" ? "Saving…" : "Save"}</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table></div>`}
      <p class="text-xs text-muted" style="margin-top:10px;line-height:1.55">Switches take effect immediately. Every change asks for confirmation first, and the configuration is re-read after saving. Do not leave "Suspend trading" on for long.</p>
    </div>
  <//>`;
}

const PNL_PERIODS = [[30, "30 days"], [90, "90 days"], [365, "1 year"], [730, "2 years"]];

function RealizedPnlCard() {
  const [days, setDays] = useState(365);
  const query = useAsync(() => api(`/api/account/realized-pnl?days=${days}`), [days]);
  const data = query.data;
  const rows = data?.symbols || [];
  const total = data?.total_realized_pl;
  const totalColor = total == null ? "" : total > 0 ? "var(--green)" : total < 0 ? "var(--red)" : "";
  const periodLabel = (PNL_PERIODS.find(([value]) => value === days) || [days, `${days} days`])[1];

  return html`<${Card}>
    <div class="card-head" style="flex-wrap:wrap">
      <div><div class="card-title">Realized P&L</div><div class="card-sub">Estimated with average-cost accounting from Alpaca activities (FILL / DIV / INT), most recent ${periodLabel} of the current window</div></div>
      <div class="row" style="gap:8px">
        <div class="seg">
          ${PNL_PERIODS.map(([value, label]) => html`<button class=${cls(days === value && "active")} onClick=${() => setDays(value)}>${label}</button>`)}
        </div>
        <${Badge} tone=${data?.partial ? "amber" : "neutral"}>${data?.partial ? "Partial data" : "Estimate"}<//>
      </div>
    </div>
    <div class="card-body">
      ${query.error
        ? html`<${ErrorBanner} message=${query.error} onRetry=${query.reload} />`
        : !data
          ? html`<${LoadingRow} label="Computing realized P&L…" />`
          : html`
            <div class="metric-grid mb-12">
              <div class="metric"><span>Realized P&L</span><strong style=${totalColor ? `color:${totalColor}` : ""}>${total == null ? "—" : total === 0 ? fmt.money(0) : fmt.moneySigned(total)}</strong></div>
              <div class="metric"><span>Dividend income</span><strong>${fmt.money(data.dividend_income)}</strong></div>
              <div class="metric"><span>Interest income</span><strong>${fmt.money(data.interest_income)}</strong></div>
              <div class="metric"><span>Fills</span><strong>${fmt.num(data.window?.fills, 0)}</strong></div>
            </div>
            ${rows.length ? html`<div class="table-wrap"><table class="table">
              <thead><tr><th>Symbol</th><th class="r">Realized</th><th class="r">Bought</th><th class="r">Sold</th><th class="r">Remaining</th><th class="r">Fills</th></tr></thead>
              <tbody>${rows.map((row) => html`<tr>
                <td><b>${row.symbol}</b>${row.reason ? html`<div class="text-xs text-muted">${row.reason}</div>` : null}</td>
                <td class="r">${row.realized_pl == null ? html`<span class="text-muted">—</span>` : fmt.moneySigned(row.realized_pl)}</td>
                <td class="r">${fmt.num(row.buy_qty, 4)}</td>
                <td class="r">${fmt.num(row.sell_qty, 4)}</td>
                <td class="r">${fmt.num(row.open_qty, 4)}</td>
                <td class="r">${row.fills}</td>
              </tr>`)}</tbody>
            </table></div>` : html`<${Empty} icon="activity" title="No fills in this window" description="Once there are fills, dividends or interest, realized P&L is summarized by symbol here." />`}
            <p class="text-xs text-muted" style="margin-top:10px;line-height:1.55">${data.note}</p>
            ${data.warnings?.length ? html`<p class="text-xs text-muted" style="margin-top:6px;line-height:1.55">${data.warnings.join(" ")}</p>` : null}
          `}
    </div>
  <//>`;
}
