import { useEffect, useMemo, useState } from "preact/hooks";
import { api } from "../api.js";
import { html, cls, fmt, toneClass } from "../utils.js";
import { useAsync, useDebounced, useDocumentTitle } from "../hooks.js";
import { useLive } from "../stream.js";
import { addWatchlistLocal, loadWatchlists, mutateWatchlist, notify, openTrade, removeWatchlistLocal, useStore } from "../store.js";
import { navigate, stockPath } from "../router.js";
import { Icon } from "../icons.js";
import { PageHead, Card, Badge, Empty, ErrorBanner, LoadingRow, Logo, Sparkline, Modal } from "../ui.js";
import { useNewsWatch } from "../news.js";

const SUGGESTIONS = ["AAPL", "MSFT", "NVDA", "TSLA", "AMZN", "META", "GOOGL", "SPY"];

export function WatchlistPage() {
  const store = useStore();
  const lists = store.watchlists;
  const [activeId, setActiveId] = useState(null);
  const [modal, setModal] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [newsOpen, setNewsOpen] = useState(false);
  const [newsSnapshot, setNewsSnapshot] = useState([]);
  useDocumentTitle("Watchlist");

  useEffect(() => {
    loadWatchlists();
  }, []);

  useEffect(() => {
    if (!lists.length) {
      setActiveId(null);
      return;
    }
    if (!activeId || !lists.some((item) => item.id === activeId)) setActiveId(lists[0].id);
  }, [lists, activeId]);

  const active = lists.find((item) => item.id === activeId) || lists[0] || null;
  const symbols = active?.symbols || [];
  // Counts only; the list itself is never auto-refreshed.
  const newsLive = useNewsWatch(symbols);
  const quotesQuery = useAsync(
    () => (symbols.length ? api(`/api/quotes?symbols=${encodeURIComponent(symbols.join(","))}&sparkline=true`) : Promise.resolve([])),
    [active?.id, symbols.join(",")],
  );
  const { ticks } = useLive(symbols);
  const quoteMap = Object.fromEntries((quotesQuery.data || []).map((item) => [item.symbol, item]));
  const rows = (active?.assets || []).map((asset) => {
    const quote = quoteMap[asset.symbol] || {};
    const tick = ticks[asset.symbol] || {};
    const price = tick.price ?? quote.price;
    const previousClose = quote.previous_close;
    const change = price != null && previousClose ? price - previousClose : quote.change;
    const changePct = change != null && previousClose ? change / previousClose : quote.change_pct;
    return { ...asset, ...quote, ...tick, price, change, change_pct: changePct };
  });

  async function createList(name) {
    try {
      const created = await api("/api/watchlists", { method: "POST", body: { name: name || "My watchlist", symbols: [] } });
      addWatchlistLocal(created);
      setActiveId(created.id);
      setModal(null);
      notify(`Watchlist "${created.name}" created`, "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function renameList(list, name) {
    try {
      const updated = await api(`/api/watchlists/${list.id}`, { method: "PUT", body: { name, symbols: list.symbols } });
      mutateWatchlist(updated);
      setModal(null);
      notify("List renamed", "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function deleteList(list) {
    try {
      await api(`/api/watchlists/${list.id}`, { method: "DELETE" });
      removeWatchlistLocal(list.id);
      setConfirmDelete(null);
      notify(`Deleted "${list.name}"`);
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function removeSymbol(symbol) {
    if (!active) return;
    try {
      const updated = await api(`/api/watchlists/${active.id}/symbols/${symbol}`, { method: "DELETE" });
      mutateWatchlist(updated);
      notify(`Removed ${symbol}`);
    } catch (error) {
      notify(error.message, "error");
    }
  }

  async function addSymbol(symbol) {
    if (!active) return;
    const code = symbol.trim().toUpperCase();
    if (!code) return;
    if (active.symbols.includes(code)) {
      notify(`${code} is already in "${active.name}"`);
      return;
    }
    try {
      const updated = await api(`/api/watchlists/${active.id}/symbols`, { method: "POST", body: { symbol: code } });
      mutateWatchlist(updated);
      notify(`Added ${code}`, "success");
    } catch (error) {
      notify(error.message, "error");
    }
  }

  if (store.watchlistsLoading && !lists.length) {
    return html`<div><${PageHead} eyebrow="Watchlists" title="Watchlist" /><${Card}><${LoadingRow} label="Reading your Alpaca watchlists…" /><//></div>`;
  }

  return html`<div>
    <${PageHead}
      eyebrow="Watchlists · Saved in your Alpaca account"
      title="Watchlist"
      sub="Multiple lists, server-side persistence, live prices and mini trends. Use the star to add a stock from any page."
      actions=${html`<div class="row">
        ${newsLive.count ? html`<button class="btn btn-sm" onClick=${() => { setNewsSnapshot(newsLive.pending); setNewsOpen(true); }}><${Icon} name="news" size=${13} />${newsLive.count} new articles</button>` : null}
        <button class="btn btn-primary btn-sm" onClick=${() => setModal({ type: "create" })}><${Icon} name="plus" size=${14} />New list</button>
      </div>`}
    />
    ${store.watchlistsError && html`<${ErrorBanner} message=${store.watchlistsError} onRetry=${() => loadWatchlists(true)} />`}

    ${!lists.length ? html`<${Card}>
      <${Empty} icon="star" title="No watchlist yet" description="Create a list and put the stocks you want to track in it. Lists are saved in your Alpaca paper account." action=${html`<button class="btn btn-primary btn-sm" onClick=${() => setModal({ type: "create" })}>Create my watchlist</button>`} />
    <//>` : html`<div class="stack">
      <${Card}>
        <div class="watch-toolbar">
          <div class="list-tabs">
            ${lists.map((list) => html`<button class=${cls(active?.id === list.id && "active")} onClick=${() => setActiveId(list.id)}>${list.name} <span class="badge" style="margin-left:4px">${list.symbols.length}</span></button>`)}
            <button class="btn btn-ghost btn-icon btn-sm" onClick=${() => setModal({ type: "create" })} title="New list"><${Icon} name="plus" size=${14} /></button>
          </div>
          <div class="grow" />
          ${active && html`<div class="row">
            <button class="btn btn-ghost btn-icon btn-sm" title="Rename" onClick=${() => setModal({ type: "rename", list: active })}><${Icon} name="edit" size=${14} /></button>
            <button class="btn btn-ghost btn-icon btn-sm" title="Delete list" onClick=${() => setConfirmDelete(active)}><${Icon} name="trash" size=${14} /></button>
          </div>`}
        </div>
        <div class="watch-toolbar" style="border-bottom:1px solid var(--line)">
          <${SymbolAdder} onAdd=${addSymbol} />
          <div class="grow" />
          <button class="btn btn-sm" onClick=${quotesQuery.reload}><${Icon} name="refresh" size=${13} />Refresh</button>
        </div>

        ${rows.length ? html`<div class="table-wrap"><table class="table table-cards">
          <thead><tr><th>Stock</th><th class="r">Last</th><th class="r">Change %</th><th class="r col-range">Day range</th><th class="r col-volume">Volume</th><th class="c col-spark">30-day trend</th><th class="r col-actions">Action</th></tr></thead>
          <tbody>${rows.map((row) => html`<tr>
            <td data-label="Stock"><div class="sym-cell" style="cursor:pointer" onClick=${() => navigate(stockPath(row.symbol))}>
              <${Logo} symbol=${row.symbol} />
              <div><div class="sym">${row.symbol}</div><div class="nm">${row.name}</div></div>
            </div></td>
            <td data-label="Last" class="r"><b>${fmt.price(row.price)}</b><div class=${cls("text-xs", toneClass(row.change))}>${row.change != null ? fmt.moneySigned(row.change) : "—"}</div></td>
            <td data-label="Change %" class=${cls("r", toneClass(row.change_pct))}><b>${row.change_pct != null ? fmt.pct(row.change_pct) : "—"}</b></td>
            <td data-label="Day range" class="r text-muted col-range">${row.day_is_today ? `${fmt.price(row.low)} – ${fmt.price(row.high)}` : `Prev close ${fmt.price(row.previous_close)}`}</td>
            <td data-label="Volume" class="r text-muted col-volume">${row.volume != null ? fmt.compact(row.volume) : "—"}</td>
            <td data-label="30-day trend" class="c col-spark"><${Sparkline} values=${row.spark || []} width=${74} height=${26} /></td>
            <td data-label="Action" class="r col-actions"><div class="watch-actions">
              <button class="btn btn-sm" onClick=${() => openTrade(row.symbol, "buy")}>Buy</button>
              <button class="btn btn-ghost btn-icon btn-sm" title="Remove" onClick=${() => removeSymbol(row.symbol)}><${Icon} name="trash" size=${13} /></button>
            </div></td>
          </tr>`)}</tbody>
        </table></div>` : html`<${Empty} icon="star" title="This list is empty" description="Search for a ticker to add it, or start from the popular stocks below." action=${html`<div class="row wrap" style="justify-content:center">${SUGGESTIONS.slice(0, 5).map((symbol) => html`<button class="chip" onClick=${() => addSymbol(symbol)}>+ ${symbol}</button>`)}</div>`} />`}
      <//>

      <div class="card card-pad">
        <div class="row-between"><div><div class="card-title">Start from popular stocks</div><div class="card-sub">Add to the current list "${active?.name}" in one click</div></div><${Badge} tone="neutral">${SUGGESTIONS.length} total<//></div>
        <div class="row wrap" style="margin-top:10px">${SUGGESTIONS.map((symbol) => html`<button class="chip ${active?.symbols.includes(symbol) ? "chip-active" : ""}" onClick=${() => addSymbol(symbol)}>${active?.symbols.includes(symbol) ? "✓" : "+"} ${symbol}</button>`)}</div>
      </div>
    </div>`}

    ${modal?.type === "create" && html`<${NameModal} title="New watchlist" placeholder="e.g. Tech, Dividend stocks" onClose=${() => setModal(null)} onSubmit=${(name) => createList(name)} />`}
    ${modal?.type === "rename" && html`<${NameModal} title="Rename list" initial=${modal.list.name} onClose=${() => setModal(null)} onSubmit=${(name) => renameList(modal.list, name)} />`}
    ${confirmDelete && html`<${Modal} title="Delete watchlist" subtitle=${confirmDelete.name} onClose=${() => setConfirmDelete(null)}>
      <div class="text-sm">Deleting removes the list and its stocks from your Alpaca account, but does not affect positions or orders.</div>
      <div class="modal-actions"><button class="btn" onClick=${() => setConfirmDelete(null)}>Cancel</button><button class="btn btn-danger" onClick=${() => deleteList(confirmDelete)}>Delete</button></div>
    <//>`}
    ${newsOpen && html`<${Modal} title="New news for your watchlist" subtitle=${`Watching ${symbols.length} symbols · ${newsSnapshot.length} recent articles`} onClose=${() => { setNewsOpen(false); newsLive.take(); }}>
      <div class="stack-sm">
        ${newsSnapshot.map((item) => html`<article class="news-item" style="grid-template-columns:96px minmax(0,1fr)">
          <div class="text-xs text-muted">${fmt.time(item.created_at)}</div>
          <div>
            <a class="news-headline" href=${item.url} target="_blank" rel="noreferrer">${item.headline}</a>
            <div class="text-xs text-muted">${(item.symbols || []).join(" · ")}${item.source ? ` · ${item.source}` : ""}</div>
          </div>
        </article>`)}
      </div>
      <div class="modal-note">News comes from the Alpaca news feed and is fetched on demand; the counter resets when you close this.</div>
    <//>`}
  </div>`;
}

function NameModal({ title, initial = "", placeholder, onClose, onSubmit }) {
  const [name, setName] = useState(initial);
  return html`<${Modal} title=${title} onClose=${onClose}>
    <form class="stack" onSubmit=${(event) => { event.preventDefault(); if (name.trim()) onSubmit(name.trim()); }}>
      <div class="field"><label>List name</label><input class="input" value=${name} onInput=${(event) => setName(event.currentTarget.value)} placeholder=${placeholder || "My watchlist"} autofocus maxlength="64" /></div>
      <div class="modal-actions"><button type="button" class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" disabled=${!name.trim()}>Save</button></div>
    </form>
  <//>`;
}

function SymbolAdder({ onAdd }) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const debounced = useDebounced(query.trim(), 180);
  const { data, loading } = useAsync(
    () => (debounced ? api(`/api/search?q=${encodeURIComponent(debounced)}`) : Promise.resolve([])),
    [debounced],
  );
  const results = (data || []).slice(0, 6);
  return html`<div style="position:relative;min-width:260px;flex:1;max-width:420px">
    <div class="input-wrap">
      <input
        class="input input-sm"
        value=${query}
        onInput=${(event) => setQuery(event.currentTarget.value)}
        onFocus=${() => setFocused(true)}
        onBlur=${() => setTimeout(() => setFocused(false), 160)}
        onKeyDown=${(event) => { if (event.key === "Enter" && query.trim()) { onAdd(query.trim().toUpperCase()); setQuery(""); } }}
        placeholder="Type a ticker to add it to the current list, then press Enter"
      />
      <span class="input-suffix">${loading ? "…" : "ADD"}</span>
    </div>
    ${focused && query.trim() && results.length > 0 && html`<div class="indicator-pop" style="left:0;right:auto;top:34px;min-width:300px;max-height:260px;overflow:auto">
      ${results.map((item) => html`<button class="search-row" style="padding:8px" onMouseDown=${(event) => event.preventDefault()} onClick=${() => { onAdd(item.symbol); setQuery(""); }}>
        <${Logo} symbol=${item.symbol} />
        <span class="meta"><b>${item.symbol}</b><small>${item.name}</small></span>
        <span class="quote"><b>${item.price != null ? fmt.price(item.price) : ""}</b><small class=${toneClass(item.change_pct)}>${item.change_pct != null ? fmt.pct(item.change_pct) : ""}</small></span>
      </button>`)}
    </div>`}
  </div>`;
}
