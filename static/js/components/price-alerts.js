import { useState } from "preact/hooks";
import { html, fmt } from "../utils.js";
import { Icon } from "../icons.js";
import { Modal } from "../ui.js";
import { ALERT_OPS } from "../alert-rules.js";
import {
  addRule,
  clearTriggeredRules,
  notificationsEnabled,
  removeRule,
  requestNotificationPermission,
  setNotificationsEnabled,
  useAlertRules,
} from "../alerts.js";

/**
 * Price alert entry point for the stock page.
 *
 * Rules are local-only (Alpaca has no alert API) and evaluated against delayed
 * quotes, so the copy is explicit about the 15-minute lag.
 */
export function PriceAlertButton({ symbol, price }) {
  const [open, setOpen] = useState(false);
  const rules = useAlertRules();
  const waiting = rules.filter((rule) => rule.symbol === symbol && !rule.triggered_at).length;
  return html`<span>
    <button class="btn btn-sm" onClick=${() => setOpen(true)} title="Local price alerts">
      <${Icon} name="alert" size=${13} />Alerts${waiting ? ` ${waiting}` : ""}
    </button>
    ${open && html`<${PriceAlertDialog} symbol=${symbol} price=${price} onClose=${() => setOpen(false)} />`}
  </span>`;
}

export function PriceAlertDialog({ symbol, price, onClose }) {
  const rules = useAlertRules();
  const mine = rules.filter((rule) => rule.symbol === symbol);
  const waiting = mine.filter((rule) => !rule.triggered_at).length;
  const [op, setOp] = useState("above");
  const [value, setValue] = useState(() => (Number.isFinite(Number(price)) && Number(price) > 0 ? Number(price).toFixed(2) : ""));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(notificationsEnabled());

  function submit() {
    const target = Number(value);
    if (!Number.isFinite(target) || target <= 0) {
      setError("Please enter an alert price greater than 0.");
      return;
    }
    try {
      addRule({ symbol, op, price: target });
      setError("");
    } catch (reason) {
      setError(reason.message);
    }
  }

  async function toggleNotice() {
    if (notice) {
      setNotificationsEnabled(false);
      setNotice(false);
      return;
    }
    const granted = await requestNotificationPermission();
    if (!granted) {
      setError("The browser has not granted notification permission, so only in-page prompts will show when a rule triggers.");
      return;
    }
    setNotificationsEnabled(true);
    setNotice(true);
    setError("");
  }

  return html`<${Modal}
    title=${`${symbol} price alerts`}
    subtitle="Saved in this browser; a prompt appears when a rule triggers, with optional system notifications"
    onClose=${onClose}
  >
    <div class="stack">
      <div class="text-sm text-muted">Current reference price ${Number(price) > 0 ? fmt.price(price) : "—"} (about 15 minutes delayed). Alerts are only checked while the page is open and never place orders.</div>

      <div class="row wrap" style="gap:8px;align-items:end">
        <div class="field" style="flex:0 0 118px">
          <label>Condition</label>
          <select class="select" value=${op} onChange=${(event) => setOp(event.currentTarget.value)}>
            <option value="above">Above / equal</option>
            <option value="below">Below / equal</option>
          </select>
        </div>
        <div class="field" style="flex:1 1 140px;min-width:120px">
          <label>Price</label>
          <div class="input-wrap">
            <input class="input" type="number" min="0.01" step="0.01" value=${value} onInput=${(event) => setValue(event.currentTarget.value)} />
            <span class="input-suffix">USD</span>
          </div>
        </div>
        <button class="btn btn-primary" style="flex:0 0 auto" onClick=${submit}>Add alert</button>
      </div>

      ${error ? html`<div class="error-banner">${error}</div>` : null}

      <div>
        <div class="row-between" style="margin-bottom:6px">
          <div class="card-title">Alerts for ${symbol}${waiting ? html` <span class="badge">${waiting} waiting</span>` : null}</div>
          ${mine.some((rule) => rule.triggered_at) ? html`<button class="card-link" onClick=${() => clearTriggeredRules()}>Clear triggered</button>` : null}
        </div>
        ${mine.length ? html`<div class="stack-sm">
          ${mine.map((rule) => html`<div class="row-between" style="padding:7px 9px;border:1px solid var(--line);border-radius:9px">
            <span class="text-sm">
              ${ALERT_OPS[rule.op]} <b>${fmt.price(rule.price)}</b>
              ${rule.triggered_at
                ? html`<span class="badge badge-green" style="margin-left:6px">Triggered at ${fmt.time(rule.triggered_at)} ET</span>`
                : html`<span class="text-muted" style="margin-left:6px">Waiting</span>`}
            </span>
            <button class="card-link" onClick=${() => removeRule(rule.id)}>Delete</button>
          </div>`)}
        </div>` : html`<div class="text-sm text-muted">No alerts set yet.</div>`}
      </div>

      <div class="row-between" style="padding-top:4px">
        <div>
          <div class="text-sm">System notifications</div>
          <div class="text-xs text-muted">${notice ? "On (you will also see them when the page is in the background)" : "Off, only in-page toasts are shown"}</div>
        </div>
        <button class="btn btn-sm" onClick=${toggleNotice}>${notice ? "Turn notifications off" : "Turn notifications on"}</button>
      </div>

      <div class="modal-note">Alert rules only live in this browser (localStorage). They survive a refresh or reopening the page, and are deleted if you clear browser data.</div>
    </div>
  <//>`;
}
