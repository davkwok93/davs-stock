"use strict";

// ---------- formatting ----------
const fmtVol = v => v == null ? "—" :
  v >= 1e9 ? (v / 1e9).toFixed(2) + "B" :
  v >= 1e6 ? (v / 1e6).toFixed(1) + "M" :
  v >= 1e3 ? (v / 1e3).toFixed(0) + "K" : String(v);
const fmtCap = c => c == null ? "—" :
  c >= 1e12 ? "$" + (c / 1e12).toFixed(2) + "T" :
  c >= 1e9 ? "$" + (c / 1e9).toFixed(1) + "B" : "$" + (c / 1e6).toFixed(0) + "M";
const fmtPct = p => (p == null) ? "—" : (p >= 0 ? "+" : "") + p.toFixed(1) + "%";
const fmtMoney = n => n == null ? "—" : (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString();
const fmtDate = s => { const [y, m, d] = s.split("-"); return `${m}/${d}/${y}`; };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = s => { const [y, m, d] = s.split("-").map(Number); return WD[new Date(y, m - 1, d).getDay()]; };

// dashboard color rule: yellow +100..200, green >=200
function pctClass(p) { return p >= 200 ? "green" : "yellow"; }
function vpctCell(p) { return `<span class="vpct ${pctClass(p)}">${fmtPct(p)}</span>`; }
function esc(s) { return String(s).replace(/"/g, "&quot;"); }
function sigBadge(n, ticker) {
  const clickable = n > 0 && ticker;
  return `<span class="sig-badge${n > 0 ? " on" : ""}${clickable ? " clickable" : ""}"`
       + `${clickable ? ` data-sig="${ticker}"` : ""}>${n}</span>`;
}
function indCell(s) {
  if (!s) return "—";
  return `<span class="ind-cell" data-ind title="${esc(s)}">${s}</span>`;
}
// combined "Sector – Industry" (drops a side if the other is blank)
function secInd(r) {
  const s = r.sector || "", i = r.industry || "";
  if (s && i) return `${s} – ${i}`;
  return s || i || "";
}
function tierPill(t) { return `<span class="pill ${t}">${t}</span>`; }

// ---------- Bollinger Band proximity helpers ----------
// gap % is signed: >0 = still that far from the band, <=0 = closed at/through it.
function priceCell(p) { return p == null ? "—" : "$" + p.toFixed(2); }
// which band a row is playing against, given the side chip ("low"/"high"/"both")
function bbSideGap(r, side) {
  const low = { gap: r.gap_low, band: r.bb_lower, side: "low", count: r.bb_low180 };
  const high = { gap: r.gap_high, band: r.bb_upper, side: "high", count: r.bb_high180 };
  if (side === "low") return low;
  if (side === "high") return high;
  if (low.gap == null) return high;
  if (high.gap == null) return low;
  return low.gap <= high.gap ? low : high;      // "both" -> the nearer band
}
// red shades for the lower band, green for the upper; strongest = touched/through (0%)
function bbShade(g) { return g == null ? "far" : g <= 0 ? "s0" : g <= 2 ? "s2" : g <= 5 ? "s5" : "far"; }
function bbGapCell(gap, side) {
  if (gap == null) return "—";
  return `<span class="bbpct ${side} ${bbShade(gap)}">${fmtPct(gap)}</span>`;
}
function bbBandCell(band, side) {
  if (band == null) return "—";
  return `<span class="bb-band ${side}">$${band.toFixed(2)}</span>`;
}
// clickable cross-signal count (Vol <-> BB); kind "bb-low" | "bb-high" | "vol", ends on the row's date
function xBadge(n, kind, ticker, date) {
  const cls = kind === "bb-low" ? " x-low" : kind === "bb-high" ? " x-high" : "";
  return n > 0
    ? `<span class="sig-badge on clickable${cls}" data-xsig="${kind}|${ticker}|${date}">${n}</span>`
    : `<span class="sig-badge">0</span>`;
}
// Yahoo chart layout (1-yr daily candlesticks + volume underlay + Bollinger Bands 20,2 + MACD 12,26,9). INTC appears only in
// the 3 symbol fields; swap it for the ticker and re-encode to get the same view.
const CHART_TPL_B64 = "eyJsYXlvdXQiOnsiaW50ZXJ2YWwiOiJkYXkiLCJwZXJpb2RpY2l0eSI6MSwidGltZVVuaXQiOm51bGwsImNhbmRsZVdpZHRoIjo2LjY5ODQxMjY5ODQxMjY5OSwiZmxpcHBlZCI6ZmFsc2UsInZvbHVtZVVuZGVybGF5Ijp0cnVlLCJhZGoiOnRydWUsImNyb3NzaGFpciI6dHJ1ZSwiY2hhcnRUeXBlIjoiY2FuZGxlIiwiZXh0ZW5kZWQiOmZhbHNlLCJtYXJrZXRTZXNzaW9ucyI6e30sImFnZ3JlZ2F0aW9uVHlwZSI6Im9obGMiLCJjaGFydFNjYWxlIjoibGluZWFyIiwic3R1ZGllcyI6eyLigIx2b2wgdW5kcuKAjCI6eyJ0eXBlIjoidm9sIHVuZHIiLCJpbnB1dHMiOnsiU2VyaWVzIjoic2VyaWVzIiwiaWQiOiLigIx2b2wgdW5kcuKAjCIsImRpc3BsYXkiOiLigIx2b2wgdW5kcuKAjCJ9LCJvdXRwdXRzIjp7IlVwIFZvbHVtZSI6IiMwZGJkNmVlZSIsIkRvd24gVm9sdW1lIjoiI2ZmNTU0N2VlIn0sInBhbmVsIjoiY2hhcnQiLCJwYXJhbWV0ZXJzIjp7ImNoYXJ0TmFtZSI6ImNoYXJ0IiwiZWRpdE1vZGUiOnRydWUsInBhbmVsTmFtZSI6ImNoYXJ0In0sImRpc2FibGVkIjpmYWxzZX0sIuKAjG1hY2TigIwgKDEyLDI2LDkpIjp7InR5cGUiOiJtYWNkIiwiaW5wdXRzIjp7IkZhc3QgTUEgUGVyaW9kIjoxMiwiU2xvdyBNQSBQZXJpb2QiOjI2LCJTaWduYWwgUGVyaW9kIjo5LCJpZCI6IuKAjG1hY2TigIwgKDEyLDI2LDkpIiwiZGlzcGxheSI6IuKAjG1hY2TigIwgKDEyLDI2LDkpIn0sIm91dHB1dHMiOnsiTUFDRCI6ImF1dG8iLCJTaWduYWwiOnsiY29sb3IiOiIjZmZmMTI2ZmYifSwiSW5jcmVhc2luZyBCYXIiOiIjMDBERDAwIiwiRGVjcmVhc2luZyBCYXIiOiIjRkYwMDAwIn0sInBhbmVsIjoi4oCMbWFjZOKAjCAoMTIsMjYsOSkiLCJwYXJhbWV0ZXJzIjp7ImNoYXJ0TmFtZSI6ImNoYXJ0IiwiZWRpdE1vZGUiOnRydWUsInBhbmVsTmFtZSI6IuKAjG1hY2TigIwgKDEyLDI2LDkpIn0sImRpc2FibGVkIjpmYWxzZX0sIuKAjEJvbGxpbmdlciBCYW5kc+KAjCAoMjAsMixtYSx5KSI6eyJ0eXBlIjoiQm9sbGluZ2VyIEJhbmRzIiwiaW5wdXRzIjp7IlBlcmlvZCI6MjAsIkZpZWxkIjoiZmllbGQiLCJTdGFuZGFyZCBEZXZpYXRpb25zIjoyLCJNb3ZpbmcgQXZlcmFnZSBUeXBlIjoibWEiLCJDaGFubmVsIEZpbGwiOnRydWUsImlkIjoi4oCMQm9sbGluZ2VyIEJhbmRz4oCMICgyMCwyLG1hLHkpIiwiZGlzcGxheSI6IuKAjEJvbGxpbmdlciBCYW5kc+KAjCAoMjAsMixtYSx5KSJ9LCJvdXRwdXRzIjp7IkJvbGxpbmdlciBCYW5kcyBUb3AiOnsiY29sb3IiOiIjZmZmNjllM2MifSwiQm9sbGluZ2VyIEJhbmRzIE1lZGlhbiI6eyJjb2xvciI6IiNmZmY2OWUzYyJ9LCJCb2xsaW5nZXIgQmFuZHMgQm90dG9tIjp7ImNvbG9yIjoiI2ZmZjY5ZTQ0In19LCJwYW5lbCI6ImNoYXJ0IiwicGFyYW1ldGVycyI6eyJjaGFydE5hbWUiOiJjaGFydCIsImVkaXRNb2RlIjp0cnVlLCJwYW5lbE5hbWUiOiJjaGFydCJ9LCJkaXNhYmxlZCI6ZmFsc2V9fSwicGFuZWxzIjp7ImNoYXJ0Ijp7InBlcmNlbnQiOjAuOCwiZGlzcGxheSI6IklOVEMiLCJjaGFydE5hbWUiOiJjaGFydCIsImluZGV4IjowLCJ5QXhpcyI6eyJuYW1lIjoiY2hhcnQiLCJwb3NpdGlvbiI6bnVsbH0sInlheGlzTEhTIjpbXSwieWF4aXNSSFMiOlsiY2hhcnQiLCLigIx2b2wgdW5kcuKAjCJdfSwi4oCMbWFjZOKAjCAoMTIsMjYsOSkiOnsicGVyY2VudCI6MC4yLCJkaXNwbGF5Ijoi4oCMbWFjZOKAjCAoMTIsMjYsOSkiLCJjaGFydE5hbWUiOiJjaGFydCIsImluZGV4IjoxLCJ5QXhpcyI6eyJuYW1lIjoi4oCMbWFjZOKAjCAoMTIsMjYsOSkiLCJwb3NpdGlvbiI6bnVsbH0sInlheGlzTEhTIjpbXSwieWF4aXNSSFMiOlsi4oCMbWFjZOKAjCAoMTIsMjYsOSkiXX19LCJzZXRTcGFuIjp7Im11bHRpcGxpZXIiOjEsImJhc2UiOiJ5ZWFyIiwicGVyaW9kaWNpdHkiOnsicGVyaW9kIjoxLCJ0aW1lVW5pdCI6ImRheSJ9LCJzaG93RXZlbnRzUXVvdGUiOnRydWUsImZvcmNlTG9hZCI6dHJ1ZX0sIm91dGxpZXJzIjpmYWxzZSwiYW5pbWF0aW9uIjp0cnVlLCJoZWFkc1VwIjp7InN0YXRpYyI6dHJ1ZSwiZHluYW1pYyI6ZmFsc2UsImZsb2F0aW5nIjpmYWxzZX0sImxpbmVXaWR0aCI6MiwiZnVsbFNjcmVlbiI6dHJ1ZSwic3RyaXBlZEJhY2tncm91bmQiOnRydWUsImNvbG9yIjoiIzAwODFmMiIsImNyb3NzaGFpclN0aWNreSI6ZmFsc2UsImRvbnRTYXZlUmFuZ2VUb0xheW91dCI6dHJ1ZSwic3ltYm9scyI6W3sic3ltYm9sIjoiSU5UQyIsInN5bWJvbE9iamVjdCI6eyJzeW1ib2wiOiJJTlRDIiwibWFya2V0IjoidXNfbWFya2V0IiwicXVvdGVUeXBlIjoiRVFVSVRZIiwiZXhjaGFuZ2VUaW1lWm9uZSI6IkFtZXJpY2EvTmV3X1lvcmsiLCJwZXJpb2QxIjoxNjY0NzY5NjAwLCJwZXJpb2QyIjoxNzkxNDc4ODAwfSwicGVyaW9kaWNpdHkiOjEsImludGVydmFsIjoiZGF5IiwidGltZVVuaXQiOm51bGwsInNldFNwYW4iOnsibXVsdGlwbGllciI6MSwiYmFzZSI6InllYXIiLCJwZXJpb2RpY2l0eSI6eyJwZXJpb2QiOjEsInRpbWVVbml0IjoiZGF5In0sInNob3dFdmVudHNRdW90ZSI6dHJ1ZSwiZm9yY2VMb2FkIjp0cnVlfX1dLCJyZW5kZXJlcnMiOltdfSwiZXZlbnRzIjp7ImRpdnMiOnRydWUsInNwbGl0cyI6dHJ1ZSwidHJhZGluZ0hvcml6b24iOiJub25lIiwic2lnRGV2RXZlbnRzIjpbXX0sImRyYXdpbmdzIjpudWxsLCJwcmVmZXJlbmNlcyI6e319";
function buildChartUrl(t) {
  try {
    const j = decodeURIComponent(escape(atob(CHART_TPL_B64))).split("INTC").join(t);
    return "https://finance.yahoo.com/chart/" + t + "#" + btoa(unescape(encodeURIComponent(j)));
  } catch (e) { return "https://finance.yahoo.com/chart/" + t; }
}
function tickerLink(t) {
  return `<a href="https://finance.yahoo.com/chart/${t}" data-chart="${t}" target="_blank" rel="noopener">${t}<span class="ext">↗</span></a>` + graphBtn(t);
}
// little graph button -> price popup, only for tickers that have data/charts/<ticker>.json
function graphBtn(t) {
  if (!(CANDLES.charts || []).includes(t)) return "";
  return `<button type="button" class="graph-btn" data-graph="${t}" title="Show the ${t} graph" aria-label="Show the ${t} graph">`
    + `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M1.5 1.5v13h13" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4 11l3-4 2.5 2.5L14 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>`;
}
// ＋ add-to-favorites button (Dashboard + History)
function favBtn(t) {
  const on = FAV.fav.has(t);
  return `<button type="button" class="fav-btn${on ? " on" : ""}" data-act="fav" data-ticker="${t}" title="${on ? "Remove from watchlist" : "Add to watchlist"}" aria-label="favorite">${on ? "✓" : "＋"}</button>`;
}
// ◆ ready-to-buy + ★ star-toggle + ✕ remove buttons (Favorites page)
function favActions(t) {
  const rdy = FAV.ready.has(t);
  const s = FAV.star.has(t), sm = FAV.starm.has(t);
  const h = FAV.heart.has(t);
  return `<button type="button" class="ready-btn${rdy ? " on" : ""}" data-act="ready" data-ticker="${t}" title="${rdy ? "Not ready to buy" : "Ready to buy"}" aria-label="ready">${rdy ? "◆" : "◇"}</button>`
       + `<button type="button" class="star-btn${s ? " on" : ""}" data-act="star" data-ticker="${t}" title="${s ? "Remove from Star +" : "Star + (want it, in an uptrend)"}" aria-label="star plus">${s ? "★" : "☆"}<sup>+</sup></button>`
       + `<button type="button" class="starm-btn${sm ? " on" : ""}" data-act="starm" data-ticker="${t}" title="${sm ? "Remove from Star −" : "Star − (want it, not rising yet)"}" aria-label="star minus">${sm ? "★" : "☆"}<sup>−</sup></button>`
       + `<button type="button" class="heart-btn${h ? " on" : ""}" data-act="heart" data-ticker="${t}" title="${h ? "Back to watchlist" : "Favorite"}" aria-label="favorite">${h ? "♥" : "♡"}</button>`
       + `<button type="button" class="rm-btn" data-act="rm" data-ticker="${t}" title="Remove from list" aria-label="remove">✕</button>`;
}
let PREDICT = {};   // ticker -> [ {date:"YYYY-MM-DD", text} ]  (newest first)
function escHtml(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function predictBtn(t) {
  const has = Array.isArray(PREDICT[t]) && PREDICT[t].length;
  return `<button type="button" class="predict-btn${has ? " on" : ""}" data-predict="${t}" title="${has ? "Prediction notes" : "Add prediction"}" aria-label="prediction">✎</button>`;
}
function tickerCell(r) { return favBtn(r.ticker) + tickerLink(r.ticker); }
function histTickerCell(r) { return favBtn(r.ticker) + tickerLink(r.ticker); }
function favTickerCell(r) { return favActions(r.ticker) + tickerLink(r.ticker) + predictBtn(r.ticker); }
function portfavTickerCell(r) { return tickerLink(r.ticker) + predictBtn(r.ticker); }

// ---------- single "you-are-here" row highlight ----------
// One highlighted row across the whole app; clicking any row moves it here.
let selectedRowKey = null;

// ---------- generic sortable table ----------
// columns: {key,label,group,sepLeft,sortable,cell(row),sortVal(row),tdClass}
// rowKey(row) -> unique string; enables the click-to-highlight "current row".
// pager (optional) = { perPage, perPageOptions:[...], pagerEls:[el,...], onPerPage(n) }
// groupBy (optional) = { key, value(row) } -> thicker divider between groups when sorted by key
function makeTable(tableEl, columns, rows, initialSort, emptyMsg, limit, rowKey, pager, groupBy) {
  let sortKey = initialSort.key, sortDir = initialSort.dir; // dir: -1 desc, 1 asc
  let page = 1;

  function headHTML() {
    return "<thead><tr>" + columns.map(c => {
      const cls = [c.group ? "g-" + c.group : "", c.sepLeft ? "sep-left" : "",
                   c.sortable ? "sortable" : "", c.key === sortKey ? "active" : ""]
        .filter(Boolean).join(" ");
      const arrow = c.sortable
        ? `<span class="arrow">${(c.key === sortKey && sortDir > 0) ? "▲" : "▼"}</span>` : "";
      return `<th data-key="${c.key}"${cls ? ` class="${cls}"` : ""}>${c.label}${arrow}</th>`;
    }).join("") + "</tr></thead>";
  }
  function bodyHTML(view, note, grouping) {
    if (!view.length)
      return `<tbody><tr><td colspan="${columns.length}" class="empty">${emptyMsg}</td></tr></tbody>`;
    let prevG = null;
    let body = "<tbody>" + view.map(r => {
      const rk = rowKey ? rowKey(r) : null;
      let sep = false;
      if (grouping) { const g = groupBy.value(r); if (prevG !== null && g !== prevG) sep = true; prevG = g; }
      const trCls = [rk === selectedRowKey ? "row-current" : "", sep ? "day-sep" : ""].filter(Boolean).join(" ");
      const trAttr = (rk ? ` data-rk="${rk}"` : "") + (trCls ? ` class="${trCls}"` : "");
      return `<tr${trAttr}>` + columns.map(c => {
        const cls = [c.group ? "g-" + c.group : "", c.sepLeft ? "sep-left" : "", c.tdClass || ""]
          .filter(Boolean).join(" ");
        return `<td${cls ? ` class="${cls}"` : ""}>${c.cell(r)}</td>`;
      }).join("") + "</tr>";
    }).join("");
    if (note) body += `<tr><td colspan="${columns.length}" class="empty">${note}</td></tr>`;
    return body + "</tbody>";
  }
  function sortRows() {
    const val = columns.find(c => c.key === sortKey).sortVal;
    return [...rows].sort((a, b) => {
      let av = val(a), bv = val(b);
      if (typeof av === "string") return sortDir * av.localeCompare(bv);
      if (av == null) av = -Infinity; if (bv == null) bv = -Infinity;
      return sortDir * (av - bv);
    });
  }
  // ---- pagination controls ----
  function pageNums(cur, pages) {
    const set = new Set([1, pages, cur - 1, cur, cur + 1].filter(n => n >= 1 && n <= pages));
    const arr = [...set].sort((a, b) => a - b);
    const out = []; let prev = 0;
    for (const n of arr) { if (n - prev > 1) out.push("…"); out.push(n); prev = n; }
    return out;
  }
  function pagerHTML(total) {
    const per = pager.perPage;
    const pages = Math.max(1, Math.ceil(total / per));
    const from = total ? (page - 1) * per + 1 : 0;
    const to = Math.min(page * per, total);
    const nums = pageNums(page, pages).map(n => n === "…"
      ? `<span class="pg-ellip">…</span>`
      : `<button class="pg-num${n === page ? " active" : ""}" data-pg="${n}">${n}</button>`).join("");
    const opts = (pager.perPageOptions || [100, 250, 500]).map(o =>
      `<option value="${o}"${o === per ? " selected" : ""}>${o} / page</option>`).join("");
    return `<span class="pg-count">Showing ${from}–${to} of ${total}</span>`
      + `<span class="pg-controls">`
      + `<button class="pg-btn" data-pg="prev"${page <= 1 ? " disabled" : ""}>‹ Prev</button>`
      + nums
      + `<button class="pg-btn" data-pg="next"${page >= pages ? " disabled" : ""}>Next ›</button></span>`
      + `<select class="pg-per">${opts}</select>`;
  }
  function wirePager(el, total) {
    const pages = Math.max(1, Math.ceil(total / pager.perPage));
    el.querySelectorAll("[data-pg]").forEach(b => b.onclick = () => {
      const v = b.dataset.pg;
      if (v === "prev") page = Math.max(1, page - 1);
      else if (v === "next") page = Math.min(pages, page + 1);
      else page = +v;
      render();
      tableEl.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    const sel = el.querySelector(".pg-per");
    if (sel) sel.onchange = () => {
      pager.perPage = +sel.value; page = 1;
      if (pager.onPerPage) pager.onPerPage(pager.perPage);
      render();
    };
  }
  function render() {
    const sorted = sortRows();
    let view = sorted, note = "";
    if (pager) {
      const pages = Math.max(1, Math.ceil(sorted.length / pager.perPage));
      if (page > pages) page = pages;
      view = sorted.slice((page - 1) * pager.perPage, page * pager.perPage);
    } else if (limit && sorted.length > limit) {
      view = sorted.slice(0, limit);
      note = `Showing first ${limit} of ${sorted.length} — narrow with the filters above.`;
    }
    const grouping = groupBy && sortKey === groupBy.key;
    tableEl.innerHTML = headHTML() + bodyHTML(view, note, grouping);
    tableEl.querySelectorAll("th.sortable").forEach(th => th.onclick = () => {
      const k = th.dataset.key;
      if (k === sortKey) sortDir = -sortDir;        // toggle
      else { sortKey = k; sortDir = -1; }           // new column -> big to small
      page = 1;                                     // new sort -> back to page 1
      render();
    });
    if (pager) pager.pagerEls.forEach(el => { if (el) { el.innerHTML = pagerHTML(sorted.length); wirePager(el, sorted.length); } });
  }
  tableEl.onclick = e => {
    const act = e.target.closest("[data-act]");
    if (act) { handleFavAction(act.dataset.act, act.dataset.ticker); return; }  // ＋/★/✕ — no highlight
    const sig = e.target.closest("[data-sig]");
    if (sig) { openSignalModal(sig.dataset.sig); return; }                      // #Signals -> popup
    const xs = e.target.closest("[data-xsig]");
    if (xs) { openCrossModal(...xs.dataset.xsig.split("|")); return; }          // #BB / #Vol -> popup
    const pred = e.target.closest("[data-predict]");
    if (pred) { openPredictModal(pred.dataset.predict); return; }               // ✎ -> prediction note
    const ind = e.target.closest("[data-ind]");
    if (ind) { ind.classList.toggle("expanded"); return; }                      // Industry -> expand/collapse
    if (!rowKey) return;
    // click anywhere else on a data row -> make it the single highlighted "current" row
    const tr = e.target.closest("tr[data-rk]");
    if (!tr || !tableEl.contains(tr)) return;
    selectedRowKey = tr.dataset.rk;
    document.querySelectorAll("tr.row-current").forEach(x => x.classList.remove("row-current"));
    tr.classList.add("row-current");
  };
  render();
}

// ---------- column definitions ----------
const DASH_COLS = [
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: tickerCell, sortVal: r => r.ticker },
  { key: "industry", label: "Industry", tdClass: "industry-cell", cell: r => indCell(secInd(r)), sortVal: r => secInd(r) },
  { key: "avg20", label: "20d Avg", group: "vol", sepLeft: true, cell: r => fmtVol(r.avg20), sortVal: r => r.avg20 },
  { key: "volume", label: "Vol", group: "vol", cell: r => fmtVol(r.volume), sortVal: r => r.volume },
  { key: "vpct", label: "+V%", group: "vol", sortable: true, cell: r => vpctCell(r.vpct), sortVal: r => r.vpct },
  { key: "market_cap", label: "Mkt Cap", group: "cap", sepLeft: true, sortable: true, cell: r => fmtCap(r.market_cap), sortVal: r => r.market_cap },
  { key: "sig180", label: "#Signals 180d", group: "sig", sepLeft: true, sortable: true, cell: r => sigBadge(r.sig180, r.ticker), sortVal: r => r.sig180 },
];
const HIST_COLS = [
  { key: "date", label: "Day", sortable: true, cell: r => fmtDate(r.date), sortVal: r => r.date },
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: histTickerCell, sortVal: r => r.ticker },
  { key: "industry", label: "Industry", tdClass: "industry-cell", cell: r => indCell(secInd(r)), sortVal: r => secInd(r) },
  { key: "tier", label: "Tier", cell: r => tierPill(r.tier), sortVal: r => r.tier },
  { key: "avg20", label: "20d Avg", group: "vol", sepLeft: true, cell: r => fmtVol(r.avg20), sortVal: r => r.avg20 },
  { key: "volume", label: "Vol", group: "vol", cell: r => fmtVol(r.volume), sortVal: r => r.volume },
  { key: "vpct", label: "+V%", group: "vol", sortable: true, cell: r => vpctCell(r.vpct), sortVal: r => r.vpct },
  { key: "market_cap", label: "Mkt Cap", group: "cap", sepLeft: true, sortable: true, cell: r => fmtCap(r.market_cap), sortVal: r => r.market_cap },
  { key: "sig180_before", label: "#Signals prior 180d", group: "sig", sepLeft: true, sortable: true, cell: r => sigBadge(r.sig180_before, r.ticker), sortVal: r => r.sig180_before },
  { key: "_bbLow", label: "#BB Lower 60d", group: "sig", sortable: true, cell: r => xBadge(r._bbLow, "bb-low", r.ticker, r.date), sortVal: r => r._bbLow },
];

// "% to Lower" band column, appended to the Favorites tables (their buy focus)
const BB_LOWER_COL = {
  key: "gap_low", label: "% to Lower", group: "sig", sepLeft: true, sortable: true,
  cell: r => bbGapCell(r.gap_low, "low"), sortVal: r => r.gap_low,
};
// Favorites page columns = the ★/✕ actions cell + the Dashboard data columns + % to Lower
const FAV_COLS = [
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: favTickerCell, sortVal: r => r.ticker },
  ...DASH_COLS.slice(1),
  BB_LOWER_COL,
];
const PORTFAV_COLS = [
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: portfavTickerCell, sortVal: r => r.ticker },
  ...DASH_COLS.slice(1),
  BB_LOWER_COL,
];

// Dashboard BB sub-view: proximity ladder (the band it's playing is chosen per side chip)
const DASH_BB_COLS = [
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: tickerCell, sortVal: r => r.ticker },
  { key: "industry", label: "Industry", tdClass: "industry-cell", cell: r => indCell(secInd(r)), sortVal: r => secInd(r) },
  { key: "price", label: "Price", group: "vol", sepLeft: true, sortable: true, cell: r => priceCell(r.price), sortVal: r => r.price },
  { key: "_band", label: "Band", group: "vol", cell: r => bbBandCell(r._band, r._side), sortVal: r => r._band },
  { key: "_gap", label: "% to band", group: "vol", sortable: true, cell: r => bbGapCell(r._gap, r._side), sortVal: r => r._gap },
  { key: "market_cap", label: "Mkt Cap", group: "cap", sepLeft: true, sortable: true, cell: r => fmtCap(r.market_cap), sortVal: r => r.market_cap },
  { key: "_count", label: "#Cross 180d", group: "sig", sepLeft: true, sortable: true, cell: r => `<span class="bbcount">${r._count || 0}</span>`, sortVal: r => r._count },
];

// Dashboard CAN sub-view: candle shapes the mega stocks made on the latest day.
// r = reversal (big, bright), c = continuation (small, lighter); way = the direction Bulkowski measured
function canWayCell(r) {
  const up = r.way > 0, w = up ? "up" : "down";
  return `<span class="can-way ${w} ${r.kind === "r" ? "rev" : "con"}">${r.kind === "r" ? w.toUpperCase() : w}</span>`;
}
// what each shape looks like: before = needs a rise 1 / fall -1 first, q = the rule in one line, k = example candles [o,h,l,c]
// (Two black gapping starts with the day before the shape)
const SHAPE_INFO = {
  "Bearish three-line strike": { before: -1, q: "After a fall: 3 red days with lower lows, then one green day that wipes out all 3.", k: [[85,88,66,69],[74,77,54,57],[62,65,41,44],[40,92,37,89]] },
  "Bullish three-line strike": { before: 1, q: "After a rise: 3 green days with higher closes, then one red day that wipes out all 3.", k: [[15,34,12,31],[26,46,23,43],[38,59,35,56],[60,63,8,11]] },
  "Three black crows": { before: 1, q: "After a rise: 3 tall red days in a row, each closing near its low and making a new low.", k: [[80,83,58,60],[68,70,40,42],[52,54,22,24]] },
  "Evening star": { before: 1, q: "After a rise: a tall green day, a small one above it, then a tall red day that drops back at least halfway.", k: [[20,53,17,50],[57,63,54,61],[52,55,23,27]] },
  "Upside tasuki gap": { before: 1, q: "After a rise: 2 green days with a gap up between them, then a red day that closes inside the gap.", k: [[15,36,12,33],[50,72,47,69],[60,64,38,41]] },
  "Inverted hammer": { before: -1, q: "After a fall: a tall red day, then a small one below it with a long upper wick.", k: [[80,84,46,48],[40,68,33,34]] },
  "Falling window": { before: -1, q: "After a fall: a gap down, so day 2's high is below day 1's low.", k: [[85,90,60,65],[45,50,22,27]] },
  "Matching low": { before: -1, q: "After a fall: a tall red day, then another red day that closes at the same price.", k: [[85,88,36,40],[62,66,34,40]] },
  "Bullish abandoned baby": { before: -1, q: "After a fall: a red day, a doji (opens and closes at almost the same price) fully below both neighbors, then a green day.", k: [[85,88,50,54],[30,38,22,30],[58,88,46,84]] },
  "Two black gapping": { before: -1, q: "After a fall: a gap down, then 2 red days, the second with a lower high.", k: [[92,95,76,79],[58,62,42,45],[48,53,26,30]] },
  "Morning star": { before: -1, q: "After a fall: a tall red day, a small one below it, then a tall green day that climbs back at least halfway.", k: [[80,83,47,50],[42,46,36,39],[48,76,46,73]] },
  "Identical three crows": { before: 1, q: "After a rise: 3 tall red days, each opening near the last close.", k: [[85,88,62,65],[64,67,42,45],[46,49,22,25]] },
  "Morning doji star": { before: -1, q: "After a fall: a tall red day, a doji (opens and closes at almost the same price) below it, then a tall green day.", k: [[82,85,48,52],[38,44,31,38],[48,78,46,74]] },
  "Three white soldiers": { before: -1, q: "After a fall: 3 tall green days in a row, each closing higher and near its high.", k: [[20,42,17,40],[32,60,30,58],[48,78,46,76]] },
  "Three outside up": { before: -1, q: "After a fall: a red day, a green day whose body covers it, then a higher close.", k: [[60,64,42,45],[40,72,36,68],[66,84,62,80]] },
  "Bullish separating lines": { before: 1, q: "After a rise: a tall red day, then a tall green day that opens at the same price.", k: [[50,54,22,26],[50,82,47,78]] },
  "Rising window": { before: 1, q: "After a rise: a gap up, so day 2's low is above day 1's high.", k: [[15,40,10,35],[55,78,50,73]] },
  "Bearish doji star": { before: 1, q: "After a rise: a tall green day, then a doji (opens and closes at almost the same price) above it, with short wicks.", k: [[18,56,14,52],[66,71,61,66]] },
  "Last engulfing top": { before: 1, q: "After a rise: a red day, then a green day whose body covers it.", k: [[58,62,36,40],[32,76,28,70]] },
  "Mat hold": { before: 1, q: "After a rise: a tall green day, 3 small days that slip lower, then a tall green day that closes at a new high.", k: [[15,48,12,45],[58,62,49,53],[52,56,45,48],[46,50,36,40],[48,88,46,85]] },
  "Falling 3 methods": { before: -1, q: "After a fall: a tall red day, 3 small days that climb inside its range, then a tall red day that closes lower.", k: [[80,84,28,32],[38,48,34,45],[44,55,41,52],[51,64,48,60],[55,58,12,16]] },
  "Bearish engulfing": { before: 1, q: "After a rise: a green day, then a red day whose body covers it.", k: [[35,62,31,58],[66,70,22,26]] },
  "Deliberation": { before: 1, q: "After a rise: 2 tall green days, then a small green day that opens near the last close.", k: [[15,40,12,38],[32,64,29,62],[63,74,59,69]] },
  "Rising 3 methods": { before: 1, q: "After a rise: a tall green day, 3 small days that slip inside its range, then a tall green day that closes higher.", k: [[20,72,16,68],[62,66,52,55],[56,59,45,48],[49,52,36,40],[45,88,42,84]] },
  "Concealing baby swallow": { before: -1, q: "After a fall: 2 tall red days with no wicks, a red day with a long upper wick, then a red day that covers it.", k: [[92,92,70,70],[72,72,50,50],[40,60,30,34],[64,64,22,22]] },
  "Three stars in the south": { before: -1, q: "After a fall: a tall red day with a long lower wick, a smaller copy of it, then a red day with no wicks inside that one.", k: [[85,88,30,60],[72,75,42,58],[66,66,50,50]] },
};
function shapeSVG(name) {
  const s = SHAPE_INFO[name], n = s.k.length, step = 34, x0 = 64, W = x0 + n * step, H = 150;
  const hi = Math.max(...s.k.map(d => d[1])), lo = Math.min(...s.k.map(d => d[2]));
  const Y = v => 12 + (hi - v) / (hi - lo) * (H - 24);
  const y1 = Y((s.k[0][0] + s.k[0][3]) / 2), y0 = s.before > 0 ? Math.min(H - 6, y1 + 55) : Math.max(6, y1 - 55);
  let g = `<line x1="8" y1="${y0}" x2="${x0 - 12}" y2="${y1}" stroke="var(--muted)" stroke-width="2" stroke-dasharray="4 4"/>`;
  s.k.forEach(([o, h, l, c], i) => {
    const x = x0 + (i + .5) * step, col = name === "Two black gapping" && !i ? "var(--muted)" : c >= o ? "var(--green)" : "var(--hot)";
    g += `<line x1="${x}" x2="${x}" y1="${Y(h)}" y2="${Y(l)}" stroke="${col}" stroke-width="2"/>`
      + `<rect x="${x - 10}" y="${Y(Math.max(o, c))}" width="20" height="${Math.max(2, Y(Math.min(o, c)) - Y(Math.max(o, c)))}" fill="${col}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${g}</svg>`;
}
let shapeTipAt = 0;
function showShapeTip(el) {
  const tip = document.getElementById("shape-tip"), name = el.dataset.shape;
  if (!SHAPE_INFO[name]) return;
  tip.innerHTML = `<b>${name}</b>${shapeSVG(name)}<p>${SHAPE_INFO[name].q}</p>`;
  tip.classList.remove("hidden"); shapeTipAt = Date.now();
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
  tip.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + "px";
}
function hideShapeTip() { document.getElementById("shape-tip").classList.add("hidden"); }

// ---------- graph popup: daily candles, 1M / 3M / 6M / 1Y ----------
let GRAPH = null, graphMonths = 12, graphFrom = null;   // GRAPH = {ticker, rows: [[date,o,h,l,c,volume], ...]}
async function openGraph(t, from) {
  graphFrom = from; GRAPH = null; graphMonths = 12;
  document.getElementById("gm-title").textContent = t;
  document.getElementById("gm-chart").innerHTML = `<div class="empty">Loading…</div>`;
  document.getElementById("graph-modal").classList.remove("hidden");
  document.querySelector("#graph-modal .modal-x").focus();
  try {
    const j = await fetch(`data/charts/${encodeURIComponent(t)}.json?t=` + Date.now()).then(r => { if (!r.ok) throw r.status; return r.json(); });
    if (document.getElementById("gm-title").textContent !== t) return;    // another one was opened meanwhile
    GRAPH = j; renderGraph();
  } catch (e) { document.getElementById("gm-chart").innerHTML = `<div class="empty">Couldn't load the graph.</div>`; }
}
function closeGraph() {
  const m = document.getElementById("graph-modal");
  if (m.classList.contains("hidden")) return;
  m.classList.add("hidden"); GRAPH = null;
  if (graphFrom && graphFrom.isConnected) graphFrom.focus();
}
function renderGraph() {
  document.querySelectorAll("#gm-range .chip").forEach(c => c.classList.toggle("active", +c.dataset.m === graphMonths));
  if (!GRAPH) return;
  const all = GRAPH.rows, end = all[all.length - 1], [ey, em, ed] = end[0].split("-").map(Number);
  const s = new Date(Date.UTC(ey, em - 1 - graphMonths, 1));                       // same day N months back, capped at month end
  s.setUTCDate(Math.min(ed, new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 0)).getUTCDate()));
  const from = s.toISOString().slice(0, 10), D = all.filter(d => d[0] > from), n = D.length;
  const prev = all[all.length - n - 1], chg = (end[4] / (prev ? prev[4] : D[0][1]) - 1) * 100;   // from the close N months ago
  document.getElementById("gm-title").innerHTML = `${GRAPH.ticker} <span class="gm-sub">$${end[4].toFixed(2)} on ${fmtDate(end[0])}</span> `
    + `<span class="gm-sub ${chg >= 0 ? "can-pos" : "can-neg"}">${fmtPct(chg)} in ${graphMonths === 12 ? "1 year" : graphMonths + (graphMonths === 1 ? " month" : " months")}</span>`;
  const box = document.getElementById("gm-chart"), W = box.clientWidth, H = box.clientHeight, padR = 54, padT = 14, padB = 24;
  const volH = Math.round((H - padT - padB) * .18), base = H - padB, vMax = Math.max(1, ...D.map(d => d[5] || 0));   // volume strip under the price
  const hi = Math.max(...D.map(d => d[2])), lo = Math.min(...D.map(d => d[3])), u = (W - padR) / n;
  const Y = v => padT + (hi - v) / (hi - lo || 1) * (H - padT - padB - volH - 14), X = i => (i + .5) * u;
  const st = [.5, 1, 2, 5, 10, 20, 50, 100, 200].find(x => (hi - lo) / x <= 8) || 500;
  let g = "";
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st)
    g += `<line x1="0" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${W - padR + 6}" y="${Y(v) + 4}">$${+v.toFixed(2)}</text>`;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  g += `<text x="${W - padR + 6}" y="${base - volH + 9}">${fmtVol(vMax)}</text><text x="${W - padR + 6}" y="${base}">Vol</text>`;
  let lastX = -99;
  D.forEach((d, i) => {
    const [, m, day] = d[0].split("-").map(Number), newMonth = i && d[0].slice(5, 7) !== D[i - 1][0].slice(5, 7);
    const show = graphMonths === 1 ? i % 5 === 0 : newMonth, x = X(i);
    if (show && x - lastX > 44 && x < W - padR - 24) {
      g += `<text x="${x}" y="${H - 6}" text-anchor="middle">${MON[m - 1]}${graphMonths === 1 ? " " + day : ""}</text>`; lastX = x;
    }
    const col = d[4] >= d[1] ? "var(--green)" : "var(--hot)", bw = Math.min(u * .7, 26), t = Math.max(d[1], d[4]), b = Math.min(d[1], d[4]);
    g += `<g><title>${fmtDate(d[0])}  Open $${d[1].toFixed(2)}  High $${d[2].toFixed(2)}  Low $${d[3].toFixed(2)}  Close $${d[4].toFixed(2)}  Vol ${fmtVol(d[5])}</title>`
      + `<rect class="vol" x="${x - bw / 2}" y="${base - (d[5] || 0) / vMax * volH}" width="${bw}" height="${(d[5] || 0) / vMax * volH}" fill="${col}" fill-opacity=".5"/>`
      + `<line x1="${x}" x2="${x}" y1="${Y(d[2])}" y2="${Y(d[3])}" stroke="${col}"/>`
      + `<rect x="${x - bw / 2}" y="${Y(t)}" width="${bw}" height="${Math.max(1, Y(b) - Y(t))}" fill="${col}"/></g>`;
  });
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${GRAPH.ticker} daily candles">${g}</svg>`;
}

const canAfter = v => !v ? "—" : `<span class="${v[0] > 0 ? "can-pos" : v[0] < 0 ? "can-neg" : ""}">${fmtPct(v[0])}</span>, up ${v[1]}%${v[2] < 30 ? `<span title="Only ${v[2]} cases, too few to trust">*</span>` : ""}`;
const DASH_CAN_COLS = [
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: tickerCell, sortVal: r => r.ticker },
  { key: "industry", label: "Industry", tdClass: "industry-cell", cell: r => indCell(secInd(r)), sortVal: r => secInd(r) },
  { key: "overall", label: "Shape", tdClass: "can-shape", sepLeft: true, sortable: true, cell: r => `<span class="shape-name" tabindex="0" data-shape="${esc(r.shape)}">${r.shape}</span> <b>(${r.overall}/${r.kind}${r.rank})</b>`, sortVal: r => r.overall },
  { key: "way", label: "Direction", sortable: true, cell: canWayCell, sortVal: r => r.way * (r.kind === "r" ? 2 : 1) },
  { key: "d5", label: "After 5 days", tdClass: "can-after", group: "vol", sepLeft: true, sortable: true, cell: r => canAfter(r.d5), sortVal: r => r.d5 && r.d5[0] },
  { key: "d20", label: "After 20 days", tdClass: "can-after", group: "cap", sepLeft: true, sortable: true, cell: r => canAfter(r.d20), sortVal: r => r.d20 && r.d20[0] },
];

// History CAN sub-view: every past shape and what that stock really did next
const canDid = v => v == null ? "—" : `<span class="${v > 0 ? "can-pos" : v < 0 ? "can-neg" : ""}">${fmtPct(v)}</span>`;
const CAN_HIST_COLS = [
  { key: "date", label: "Day", sortable: true, cell: r => fmtDate(r.date), sortVal: r => r.date },
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: histTickerCell, sortVal: r => r.ticker },
  ...DASH_CAN_COLS.slice(1, 4),
  { key: "d5", label: "5d later", group: "vol", sepLeft: true, sortable: true, cell: r => canDid(r.d5), sortVal: r => r.d5 },
  { key: "d20", label: "20d later", group: "cap", sepLeft: true, sortable: true, cell: r => canDid(r.d20), sortVal: r => r.d20 },
];

// History BB sub-view: log of past band crossings
const BB_HIST_COLS = [
  { key: "date", label: "Day", sortable: true, cell: r => fmtDate(r.date), sortVal: r => r.date },
  { key: "ticker", label: "Ticker", tdClass: "ticker", cell: histTickerCell, sortVal: r => r.ticker },
  { key: "industry", label: "Industry", tdClass: "industry-cell", cell: r => indCell(secInd(r)), sortVal: r => secInd(r) },
  { key: "tier", label: "Tier", cell: r => tierPill(r.tier), sortVal: r => r.tier },
  { key: "price", label: "Price", group: "vol", sepLeft: true, sortable: true, cell: r => priceCell(r.price), sortVal: r => r.price },
  { key: "pct", label: "% from band", group: "vol", sortable: true, cell: r => bbGapCell(r.pct, r.side), sortVal: r => r.pct },
  { key: "market_cap", label: "Mkt Cap", group: "cap", sepLeft: true, sortable: true, cell: r => fmtCap(r.market_cap), sortVal: r => r.market_cap },
  { key: "_vol", label: "#Vol 180d", group: "sig", sepLeft: true, sortable: true, cell: r => xBadge(r._vol, "vol", r.ticker, r.date), sortVal: r => r._vol },
];

// ---------- favorites + Supabase sync ----------
const SB_URL = "https://xgntwwynbqgrfjtzarda.supabase.co";
const SB_KEY = "sb_publishable_0Q5YPRHw88ZdGUAEHblnAA_hJloliAs";
const SB_HEAD = { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" };

// fav = everything on the list (＋); heart ♥ / star ★ / ready ◆ promote a ticker within it.
// Favorites page tiers (top wins): Ready > Star + > Star − > Favorites (♥) > Watchlist (rest of fav)
// star = Star + (want it, uptrend), starm = Star − (want it, not rising); a ticker is in at most one.
let FAV = { fav: new Set(), star: new Set(), starm: new Set(), ready: new Set(), heart: new Set() };
const favData = () => ({ fav: [...FAV.fav], star: [...FAV.star], starm: [...FAV.starm], ready: [...FAV.ready], heart: [...FAV.heart] });
const SHARED_CODE = "davs-shared";   // one shared list everyone on the link sees
let HOME_MAP = {};   // ticker -> latest home.json row (for Favorites page data)

function loadLocal() {
  try {
    const j = JSON.parse(localStorage.getItem("davs_fav") || "{}");
    FAV.fav = new Set(j.fav || []); FAV.star = new Set(j.star || []); FAV.ready = new Set(j.ready || []); FAV.heart = new Set(j.heart || []); FAV.starm = new Set(j.starm || []);
  } catch (e) { /* ignore */ }
}
function saveLocal() {
  localStorage.setItem("davs_fav", JSON.stringify(favData()));
}
async function cloudGet(code) {
  const r = await fetch(`${SB_URL}/rest/v1/favorites?code=eq.${encodeURIComponent(code)}&select=data`, { headers: SB_HEAD });
  if (!r.ok) throw new Error("get " + r.status);
  const rows = await r.json();
  return rows.length ? rows[0].data : null;
}
async function cloudPut(code, data) {
  const r = await fetch(`${SB_URL}/rest/v1/favorites?on_conflict=code`, {
    method: "POST",
    headers: { ...SB_HEAD, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ code, data }),
  });
  if (!r.ok) throw new Error("put " + r.status);
}
function setFrom(data) {
  FAV.fav = new Set((data && data.fav) || []);
  FAV.star = new Set((data && data.star) || []);
  FAV.ready = new Set((data && data.ready) || []);
  FAV.heart = new Set((data && data.heart) || []);
  FAV.starm = new Set((data && data.starm) || []);
}
let pushT = null;
function schedulePush() {
  clearTimeout(pushT);
  setStatus("syncing");
  pushT = setTimeout(async () => {
    try { await cloudPut(SHARED_CODE, favData()); setStatus("synced"); }
    catch (e) { setStatus("error"); }
  }, 600);
}

// mutations
function toggleFav(t) {
  if (FAV.fav.has(t)) { FAV.fav.delete(t); FAV.star.delete(t); FAV.starm.delete(t); FAV.ready.delete(t); FAV.heart.delete(t); }
  else FAV.fav.add(t);
  afterFavChange();
}
function toggleStar(t) {
  if (FAV.star.has(t)) FAV.star.delete(t);
  else { FAV.star.add(t); FAV.starm.delete(t); FAV.fav.add(t); }
  afterFavChange();
}
function toggleReady(t) {
  if (FAV.ready.has(t)) FAV.ready.delete(t);
  else { FAV.ready.add(t); FAV.fav.add(t); }
  afterFavChange();
}
function toggleHeart(t) {
  if (FAV.heart.has(t)) FAV.heart.delete(t);
  else { FAV.heart.add(t); FAV.fav.add(t); }
  afterFavChange();
}
function toggleStarMinus(t) {
  if (FAV.starm.has(t)) FAV.starm.delete(t);
  else { FAV.starm.add(t); FAV.star.delete(t); FAV.fav.add(t); }
  afterFavChange();
}
function removeFav(t) { FAV.fav.delete(t); FAV.star.delete(t); FAV.starm.delete(t); FAV.ready.delete(t); FAV.heart.delete(t); afterFavChange(); }
function handleFavAction(act, t) {
  if (act === "fav") toggleFav(t);
  else if (act === "star") toggleStar(t);
  else if (act === "starm") toggleStarMinus(t);
  else if (act === "ready") toggleReady(t);
  else if (act === "heart") toggleHeart(t);
  else if (act === "rm") removeFav(t);
}
function afterFavChange() { saveLocal(); schedulePush(); rerenderCurrent(); }

// sync-bar status
function setStatus(s) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  const map = {
    local: ["This device only", "s-local"],
    syncing: ["Syncing…", "s-syncing"],
    synced: ["✓ Synced across devices", "s-synced"],
    error: ["⚠ Sync error — saved locally", "s-error"],
  };
  const [txt, cls] = map[s] || map.local;
  el.textContent = txt;
  el.className = "sync-status " + cls;
}
// ---------- view switching ----------
function setView(name) {
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === name));
  document.getElementById("view-dashboard").classList.toggle("hidden", name !== "dashboard");
  document.getElementById("view-history").classList.toggle("hidden", name !== "history");
  document.getElementById("view-favorites").classList.toggle("hidden", name !== "favorites");
  document.getElementById("view-portfolio").classList.toggle("hidden", name !== "portfolio");
  if (name === "favorites") renderFavorites();
  if (name === "portfolio") renderPortfolio();
}
document.querySelectorAll(".nav-item").forEach(b => b.onclick = () => setView(b.dataset.view));

function currentView() {
  return document.querySelector(".nav-item.active")?.dataset.view || "dashboard";
}
// ---------- Sector filter (one choice shared by Dashboard, History and Favorites) ----------
let SECTOR = "";
const secOK = r => !SECTOR || r.sector === SECTOR;
function initSectorFilter() {
  const secs = [...new Set([...HOME_ROWS, ...HIST_ROWS, ...BB_HIST_ROWS].map(r => r.sector).filter(Boolean))].sort();
  const sels = document.querySelectorAll(".sector-sel");
  sels.forEach(sel => {
    sel.innerHTML = `<option value="">All sectors</option>` + secs.map(s => `<option value="${esc(s)}">${escHtml(s)}</option>`).join("");
    sel.onchange = () => {
      SECTOR = sel.value;
      sels.forEach(x => { x.value = SECTOR; x.classList.toggle("on", !!SECTOR); });
      rerenderCurrent();
    };
  });
}
function rerenderCurrent() {
  const v = currentView();
  if (v === "dashboard") renderDash();
  else if (v === "history") renderHistory();
  else if (v === "favorites") renderFavorites();
  else if (v === "portfolio") renderPortfolio();
}
// Vol / BB sub-view toggles (Dashboard + History)
// Vol can be a day ahead of prices when Yahoo ships volume but no closes yet
let HOME_DATE = "", HOME_VOL_DATE = "";
function setAsof() {
  if (!HOME_DATE) return;
  const d = dashMode === "vol" ? HOME_VOL_DATE : dashMode === "can" && CANDLES.date ? CANDLES.date : HOME_DATE;
  document.getElementById("asof").textContent = `Last market close ${fmtDate(d)} (${weekday(d)})`;
}
function applyDashMode(m) {
  dashMode = m;
  setAsof();
  document.querySelectorAll("#dash-mode .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === m));
  document.getElementById("dash-vol").classList.toggle("hidden", m !== "vol");
  document.getElementById("dash-bb").classList.toggle("hidden", m !== "bb");
  document.getElementById("dash-can").classList.toggle("hidden", m !== "can");
  renderDash();
}
function applyHistMode(m) {
  histMode = m;
  document.querySelectorAll("#hist-mode .seg-btn").forEach(b => b.classList.toggle("active", b.dataset.mode === m));
  document.getElementById("hist-vol").classList.toggle("hidden", m !== "vol");
  document.getElementById("hist-bb").classList.toggle("hidden", m !== "bb");
  document.getElementById("hist-can").classList.toggle("hidden", m !== "can");
  renderHistory();
}

// ---------- favorites page ----------
function favRow(t) {
  return HOME_MAP[t] || { ticker: t, sector: "", avg20: null, volume: null, vpct: null, market_cap: null, sig180: 0 };
}
let favTier = "all";
function renderFavorites() {
  const tp = r => (favTier === "all" || r.tier === favTier) && secOK(r);
  const ready = [...FAV.ready].map(favRow).filter(tp);
  const starred = [...FAV.star].filter(t => !FAV.ready.has(t)).map(favRow).filter(tp);
  const starredM = [...FAV.starm].filter(t => !FAV.ready.has(t) && !FAV.star.has(t)).map(favRow).filter(tp);
  const anyStar = t => FAV.star.has(t) || FAV.starm.has(t);
  const hearted = [...FAV.heart].filter(t => !anyStar(t) && !FAV.ready.has(t)).map(favRow).filter(tp);
  const plain = [...FAV.fav].filter(t => !FAV.heart.has(t) && !anyStar(t) && !FAV.ready.has(t)).map(favRow).filter(tp);
  const key = r => "d#" + r.ticker;
  document.getElementById("ready-count").textContent = ready.length ? `${ready.length}` : "";
  document.getElementById("star-count").textContent = starred.length ? `${starred.length}` : "";
  document.getElementById("starm-count").textContent = starredM.length ? `${starredM.length}` : "";
  document.getElementById("heart-count").textContent = hearted.length ? `${hearted.length}` : "";
  document.getElementById("fav-count").textContent = plain.length ? `${plain.length}` : "";
  makeTable(document.getElementById("ready-table"), FAV_COLS, ready, { key: "vpct", dir: -1 },
    "Nothing ready yet — tap ◇ on any stock below to mark it ready to buy.", null, key);
  makeTable(document.getElementById("star-table"), FAV_COLS, starred, { key: "vpct", dir: -1 },
    "No Star + stocks yet — tap ☆⁺ on a stock you want that's in an uptrend.", null, key);
  makeTable(document.getElementById("starm-table"), FAV_COLS, starredM, { key: "vpct", dir: -1 },
    "No Star − stocks yet — tap ☆⁻ on a stock you want that isn't rising yet.", null, key);
  makeTable(document.getElementById("heart-table"), FAV_COLS, hearted, { key: "vpct", dir: -1 },
    "No favorites yet — tap ♡ on a watchlist stock below to promote it here.", null, key);
  makeTable(document.getElementById("fav-table"), FAV_COLS, plain, { key: "vpct", dir: -1 },
    "Watchlist is empty — tap ＋ next to any stock on the Dashboard or History.", null, key);

  // your holdings at the bottom (from the Portfolio page), filtered by the same tier chip
  const held = [...new Set(PORT.lots.map(l => l.ticker))].map(favRow).filter(tp);
  document.getElementById("portfav-count").textContent = held.length ? held.length : "";
  makeTable(document.getElementById("portfav-table"), PORTFAV_COLS, held, { key: "vpct", dir: -1 },
    "No holdings yet — add them on the Portfolio page.", null, key);
}

// ---------- #Signals popup ----------
function openSignalModal(t) {
  const sigs = HIST_ROWS.filter(r => r.ticker === t && r.vpct >= 200)
    .sort((a, b) => a.date < b.date ? 1 : (a.date > b.date ? -1 : 0));
  document.getElementById("sm-title").textContent = `${t} — signals in 2026 (${sigs.length})`;
  const body = document.getElementById("sm-body");
  if (!sigs.length) {
    body.innerHTML = `<div class="empty">No 2026 signals on record for ${t}.</div>`;
  } else {
    body.innerHTML = `<table class="grid"><thead><tr>`
      + `<th class="sm-l">Day</th><th>+V%</th><th>Vol</th><th>Mkt Cap</th></tr></thead><tbody>`
      + sigs.map(r => `<tr><td class="sm-l">${fmtDate(r.date)}</td><td>${vpctCell(r.vpct)}</td>`
        + `<td>${fmtVol(r.volume)}</td><td>${fmtCap(r.market_cap)}</td></tr>`).join("")
      + `</tbody></table>`;
  }
  document.getElementById("signal-modal").classList.remove("hidden");
}
// ---------- Vol <-> BB cross counts (N trading days ending on the row's day, same day included) ----------
const BB_XWIN = 60;    // BB Lower touches counted on the Vol history page
const VOL_XWIN = 180;  // Vol signals counted on the BB history page
let TRADE_DATES = [], VOL_SIGS = {}, BB_SIGS = { low: {}, high: {} };
function addTo(map, t, r) { (map[t] = map[t] || []).push(r); }
function windowStart(date, win) {
  let lo = 0, hi = TRADE_DATES.length;              // first index with TRADE_DATES[i] >= date
  while (lo < hi) { const m = (lo + hi) >> 1; if (TRADE_DATES[m] < date) lo = m + 1; else hi = m; }
  return TRADE_DATES[Math.max(0, lo - win + 1)] || date;
}
function inWindow(list, date, win) {
  if (!list) return [];
  const from = windowStart(date, win);
  return list.filter(r => r.date >= from && r.date <= date);
}
function buildCrossCounts() {
  TRADE_DATES = [...new Set([...HIST_ROWS, ...BB_HIST_ROWS].map(r => r.date))].sort();
  VOL_SIGS = {}; BB_SIGS = { low: {}, high: {} };
  HIST_ROWS.forEach(r => { if (r.vpct >= 200) addTo(VOL_SIGS, r.ticker, r); });
  BB_HIST_ROWS.forEach(r => { if (r.pct != null && r.pct <= 0 && BB_SIGS[r.side]) addTo(BB_SIGS[r.side], r.ticker, r); });
  HIST_ROWS.forEach(r => {
    r._bbLow = inWindow(BB_SIGS.low[r.ticker], r.date, BB_XWIN).length;
  });
  BB_HIST_ROWS.forEach(r => { r._vol = inWindow(VOL_SIGS[r.ticker], r.date, VOL_XWIN).length; });
}
function openCrossModal(kind, t, date) {
  const isVol = kind === "vol", side = kind === "bb-high" ? "high" : "low";
  const win = isVol ? VOL_XWIN : BB_XWIN;
  const sigs = inWindow(isVol ? VOL_SIGS[t] : BB_SIGS[side][t], date, win)
    .slice().sort((a, b) => a.date < b.date ? 1 : (a.date > b.date ? -1 : 0));
  const what = isVol ? "Vol signals (+200%)" : `BB ${side === "low" ? "Lower" : "Upper"} touches`;
  document.getElementById("sm-title").textContent = `${t} — ${what}, ${win}d to ${fmtDate(date)} (${sigs.length})`;
  const head = isVol ? `<th>+V%</th><th>Vol</th><th>Mkt Cap</th>` : `<th>Price</th><th>% from band</th><th>Mkt Cap</th>`;
  const row = r => isVol
    ? `<td>${vpctCell(r.vpct)}</td><td>${fmtVol(r.volume)}</td><td>${fmtCap(r.market_cap)}</td>`
    : `<td>${priceCell(r.price)}</td><td>${bbGapCell(r.pct, r.side)}</td><td>${fmtCap(r.market_cap)}</td>`;
  document.getElementById("sm-body").innerHTML = `<table class="grid"><thead><tr><th class="sm-l">Day</th>${head}</tr></thead><tbody>`
    + sigs.map(r => `<tr><td class="sm-l">${fmtDate(r.date)}</td>${row(r)}</tr>`).join("") + `</tbody></table>`;
  document.getElementById("signal-modal").classList.remove("hidden");
}
function closeSignalModal() { document.getElementById("signal-modal").classList.add("hidden"); }

// ---------- prediction notes (Favorites) — dated log ----------
function migratePredict() {   // normalize legacy string values -> [{date,text}]
  for (const k in PREDICT) {
    if (typeof PREDICT[k] === "string") PREDICT[k] = PREDICT[k].trim() ? [{ date: "", text: PREDICT[k] }] : [];
    if (!Array.isArray(PREDICT[k]) || !PREDICT[k].length) delete PREDICT[k];
  }
}
function loadPredictLocal() {
  try { PREDICT = JSON.parse(localStorage.getItem("davs_predict") || "{}"); } catch (e) { PREDICT = {}; }
  migratePredict();
}
function savePredictLocal() { localStorage.setItem("davs_predict", JSON.stringify(PREDICT)); }
let predictPushT = null;
function schedulePredictPush() {
  savePredictLocal();
  clearTimeout(predictPushT);
  predictPushT = setTimeout(() => cloudPut("davs-predictions", PREDICT).catch(() => {}), 600);
}
let pmTicker = null;
function renderPredictHistory(t) {
  const el = document.getElementById("pm-history");
  const list = PREDICT[t] || [];
  if (!list.length) { el.innerHTML = `<div class="pm-empty">No notes yet.</div>`; return; }
  el.innerHTML = `<div class="pm-h-title">Past notes</div>` + list.map((e, i) =>
    `<div class="pm-entry"><div class="pm-entry-head">`
    + `<span class="pm-date">${e.date ? fmtDate(e.date) : "—"}</span>`
    + `<button class="rm-btn" data-delnote="${i}" title="Delete note">✕</button></div>`
    + `<div class="pm-body">${escHtml(e.text)}</div></div>`).join("");
  el.querySelectorAll("[data-delnote]").forEach(b => b.onclick = () => deleteNote(+b.dataset.delnote));
}
function openPredictModal(t) {
  pmTicker = t;
  document.getElementById("pm-title").textContent = "Prediction";
  document.getElementById("pm-text").value = "";
  renderPredictHistory(t);
  document.getElementById("predict-modal").classList.remove("hidden");
  document.getElementById("pm-text").focus();
}
function closePredictModal() { document.getElementById("predict-modal").classList.add("hidden"); pmTicker = null; }
function savePrediction() {
  if (!pmTicker) return;
  const ta = document.getElementById("pm-text");
  const v = ta.value.trim();
  if (!v) return;
  (PREDICT[pmTicker] = PREDICT[pmTicker] || []).unshift({ date: todayISO(), text: v });
  schedulePredictPush();
  ta.value = "";
  renderPredictHistory(pmTicker);
  rerenderCurrent();   // refresh ✎ state on Favorites or Portfolio
  ta.focus();
}
function deleteNote(i) {
  if (!pmTicker) return;
  const list = PREDICT[pmTicker] || [];
  list.splice(i, 1);
  if (!list.length) delete PREDICT[pmTicker];
  schedulePredictPush();
  renderPredictHistory(pmTicker);
  rerenderCurrent();
}

// ================= PORTFOLIO =================
let PORT = { original: 0, lots: [], sells: [] };
let PRICES = null;           // lazy-loaded prices.json for the worth chart
let pendingSellId = null;
let portFit = false;         // false = bars proportional to Original/Now; true = fit each bar
let portSortDir = -1;        // positions Date sort: -1 newest first, 1 oldest first

function loadPortLocal() {
  try {
    const j = JSON.parse(localStorage.getItem("davs_port") || "{}");
    PORT = { original: j.original || 0, lots: j.lots || [], sells: j.sells || [] };
  } catch (e) { /* ignore */ }
}
function savePortLocal() { localStorage.setItem("davs_port", JSON.stringify(PORT)); }
let portPushT = null;
function schedulePortPush() {
  savePortLocal();
  clearTimeout(portPushT);
  portPushT = setTimeout(() => cloudPut("davs-portfolio", PORT).catch(() => {}), 600);
}

const priceOf = t => { const r = HOME_MAP[t]; return r && r.price != null ? r.price : null; };
const secOf = t => { const r = HOME_MAP[t]; return r && r.sector ? r.sector : ""; };

function portCalc() {
  let invested = 0, holdingsValue = 0, buysAll = 0, sellsAll = 0;
  for (const l of PORT.lots) {
    invested += l.cost * l.shares; buysAll += l.cost * l.shares;
    const p = priceOf(l.ticker);
    holdingsValue += (p != null ? p : l.cost) * l.shares;
  }
  for (const x of PORT.sells) { buysAll += x.cost * x.shares; sellsAll += x.sellPrice * x.shares; }
  const available = PORT.original - buysAll + sellsAll;
  return { invested, holdingsValue, available, worth: available + holdingsValue };
}

function renderPortfolio() {
  const c = portCalc();
  // stat cards
  document.getElementById("port-stats").innerHTML =
    statCard("Original", fmtMoney(PORT.original), `<button class="orig-edit" id="orig-edit">＋</button>`)
    + statCard("Invested", fmtMoney(c.invested))
    + statCard("Available", fmtMoney(c.available));
  document.getElementById("orig-edit").onclick = editOriginal;

  // positions table
  renderPositions(c);
  renderClosed();
  // charts
  document.getElementById("chart-overall").innerHTML = svgOverall(PORT.original, c.worth);
  document.getElementById("chart-perstock").innerHTML = svgPerStock(portFit ? null : Math.max(PORT.original, c.worth, 1));
  renderWorthChart();
}
function statCard(label, val, extra) {
  return `<div class="pstat"><div class="pstat-l">${label}</div><div class="pstat-v">${val}${extra || ""}</div></div>`;
}
function editOriginal() {
  const v = prompt("Set your original / starting amount ($):", PORT.original || "");
  if (v == null) return;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  if (!isNaN(n)) { PORT.original = n; schedulePortPush(); renderPortfolio(); }
}

// Avg view: one row per ticker — share-weighted average cost, total shares, earliest buy date
let portAvg = true;
try { portAvg = localStorage.getItem("davs_port_avg") !== "0"; } catch (e) {}
function avgLots(lots) {
  const by = {};
  for (const l of lots) {
    const g = by[l.ticker];
    if (!g) { by[l.ticker] = { ...l, n: 1, _tc: l.cost * l.shares }; continue; }
    g.n++; g.shares += l.shares; g._tc += l.cost * l.shares;
    if (l.date < g.date) g.date = l.date;
  }
  return Object.values(by).map(g => ({ ...g, cost: g.shares ? g._tc / g.shares : g.cost }));
}
function renderPositions(c) {
  const avgBtn = document.getElementById("avg-toggle");
  avgBtn.classList.toggle("on", portAvg);
  avgBtn.onclick = () => {
    portAvg = !portAvg;
    try { localStorage.setItem("davs_port_avg", portAvg ? "1" : "0"); } catch (e) {}
    renderPositions(portCalc());
  };
  const t = document.getElementById("port-table");
  document.getElementById("open-count").textContent = PORT.lots.length ? PORT.lots.length : "";
  const arrow = `<span class="arrow">${portSortDir < 0 ? "▼" : "▲"}</span>`;
  const head = `<thead><tr><th class="l sortable" id="port-date-sort">Date ${arrow}</th><th class="l">Ticker</th><th class="l">Sector</th>`
    + `<th>Cost/sh</th><th>Price</th><th>Change%</th><th>#Shares</th>`
    + `<th class="muted-col">Total Cost</th><th class="muted-col">Total Value</th><th></th></tr></thead>`;
  if (!PORT.lots.length) {
    t.innerHTML = head + `<tbody><tr><td colspan="10" class="empty">No positions yet — add one below.</td></tr></tbody>`;
    t.querySelector("#port-date-sort").onclick = () => { portSortDir = -portSortDir; renderPositions(portCalc()); };
    return;
  }
  const lots = (portAvg ? avgLots(PORT.lots) : [...PORT.lots])
    .sort((a, b) => portSortDir * (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const rows = lots.map(l => {
    const p = priceOf(l.ticker), chg = p != null ? (p / l.cost - 1) * 100 : null;
    const tc = l.cost * l.shares, tv = p != null ? p * l.shares : null;
    return `<tr><td class="l">${fmtDate(l.date)}</td>`
      + `<td class="l ticker">${tickerLink(l.ticker)}${predictBtn(l.ticker)}</td>`
      + `<td class="l" style="color:var(--muted)">${secOf(l.ticker) || "—"}</td>`
      + `<td>$${l.cost.toFixed(2)}</td><td>${p != null ? "$" + p.toFixed(2) : "—"}</td>`
      + `<td>${chg == null ? "—" : `<span class="vpct ${chg >= 0 ? "green" : "loss"}">${fmtPct(chg)}</span>`}</td>`
      + `<td>${+l.shares.toFixed(4)}${l.n > 1 ? ` <span class="lots-n">(${l.n} lots)</span>` : ""}</td>`
      + `<td class="muted-col">${fmtMoney(tc)}</td><td class="muted-col">${tv == null ? "—" : fmtMoney(tv)}</td>`
      + (l.n > 1   // a merged Avg row: sell / delete individual lots with Avg off
        ? `<td class="l"><button class="sell-btn" data-sellt="${l.ticker}" title="Sells from your oldest buy first">Sell</button>`
          + `<span class="lots-hint" title="Turn Avg off to remove a single lot">Avg</span></td></tr>`
        : `<td class="l"><button class="sell-btn" data-sell="${l.id}">Sell</button>`
          + `<button class="rm-btn" data-dellot="${l.id}">✕</button></td></tr>`);
  }).join("");
  const totChg = c.invested > 0 ? (c.holdingsValue / c.invested - 1) * 100 : 0;
  const totals = `<tr class="port-total"><td class="l" colspan="5">Total</td>`
    + `<td><span class="vpct ${totChg >= 0 ? "green" : "loss"}">${fmtPct(totChg)}</span></td><td></td>`
    + `<td class="muted-col">${fmtMoney(c.invested)}</td><td class="muted-col">${fmtMoney(c.holdingsValue)}</td><td></td></tr>`;
  t.innerHTML = head + `<tbody>${rows}${totals}</tbody>`;
  t.querySelector("#port-date-sort").onclick = () => { portSortDir = -portSortDir; renderPositions(portCalc()); };
  t.querySelectorAll("[data-sell]").forEach(b => b.onclick = () => openSellModal([b.dataset.sell]));
  t.querySelectorAll("[data-sellt]").forEach(b => b.onclick = () =>
    openSellModal(PORT.lots.filter(x => x.ticker === b.dataset.sellt).map(x => x.id)));
  t.querySelectorAll("[data-dellot]").forEach(b => b.onclick = () => deleteLot(b.dataset.dellot));
  t.querySelectorAll("[data-predict]").forEach(b => b.onclick = () => openPredictModal(b.dataset.predict));
}

function renderClosed() {
  const t = document.getElementById("closed-table");
  document.getElementById("closed-count").textContent = PORT.sells.length ? PORT.sells.length : "";
  if (!PORT.sells.length) { t.innerHTML = `<tbody><tr><td class="empty">No closed positions.</td></tr></tbody>`; return; }
  const head = `<thead><tr><th class="l">Ticker</th><th class="l">Bought</th><th class="l">Sold</th>`
    + `<th>#Sh</th><th>Cost/sh</th><th>Sell/sh</th><th>Realized $</th><th>Realized %</th><th></th></tr></thead>`;
  const rows = [...PORT.sells].sort((a, b) => a.sellDate < b.sellDate ? 1 : -1).map(x => {
    const gain = (x.sellPrice - x.cost) * x.shares, pct = (x.sellPrice / x.cost - 1) * 100;
    return `<tr><td class="l">${x.ticker}</td><td class="l">${fmtDate(x.date)}</td><td class="l">${fmtDate(x.sellDate)}</td>`
      + `<td>${x.shares}</td><td>$${x.cost.toFixed(2)}</td><td>$${x.sellPrice.toFixed(2)}</td>`
      + `<td><span class="vpct ${gain >= 0 ? "green" : "loss"}">${fmtMoney(gain)}</span></td>`
      + `<td><span class="vpct ${pct >= 0 ? "green" : "loss"}">${fmtPct(pct)}</span></td>`
      + `<td class="l"><button class="rm-btn" data-delsell="${x.id}" title="Delete record">✕</button></td></tr>`;
  }).join("");
  t.innerHTML = head + `<tbody>${rows}</tbody>`;
  t.querySelectorAll("[data-delsell]").forEach(b => b.onclick = () => {
    PORT.sells = PORT.sells.filter(s => s.id !== b.dataset.delsell); schedulePortPush(); renderPortfolio();
  });
}

// ---- add / sell / delete ----
function addLot() {
  const date = document.getElementById("pa-date").value;
  const ticker = document.getElementById("pa-ticker").value.trim().toUpperCase();
  const cost = parseFloat(document.getElementById("pa-cost").value);
  const shares = parseFloat(document.getElementById("pa-shares").value);
  if (!date || !ticker || !(cost > 0) || !(shares > 0)) { alert("Enter date, ticker, cost/share and #shares."); return; }
  PORT.lots.push({ id: (crypto.randomUUID ? crypto.randomUUID() : String(Math.random())), ticker, date, cost, shares });
  document.getElementById("pa-ticker").value = "";
  document.getElementById("pa-cost").value = "";
  document.getElementById("pa-shares").value = "";
  schedulePortPush(); renderPortfolio();
}
function deleteLot(id) {
  if (!confirm("Delete this position (no sale recorded)?")) return;
  PORT.lots = PORT.lots.filter(l => l.id !== id); schedulePortPush(); renderPortfolio();
}
// sell any number of shares from one lot, or (Avg row) from all lots of a ticker, oldest buy first
const sellLots = () => PORT.lots.filter(x => (pendingSellId || []).includes(x.id))
  .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
function openSellModal(ids) {
  pendingSellId = ids;
  const lots = sellLots(); if (!lots.length) return;
  const l = lots[0], total = +lots.reduce((s, x) => s + x.shares, 0).toFixed(6);
  document.getElementById("sell-title").textContent = `Sell ${l.ticker} (you hold ${total} sh)`;
  const sh = document.getElementById("sell-shares");
  sh.value = total; sh.max = total;
  const p = priceOf(l.ticker);
  document.getElementById("sell-price").value = p != null ? p : l.cost;
  document.getElementById("sell-date").value = todayISO();
  document.getElementById("sell-modal").classList.remove("hidden");
}
function closeSellModal() { document.getElementById("sell-modal").classList.add("hidden"); pendingSellId = null; }
function confirmSell() {
  const lots = sellLots(); if (!lots.length) return closeSellModal();
  const total = lots.reduce((s, x) => s + x.shares, 0);
  const price = parseFloat(document.getElementById("sell-price").value);
  const qty = parseFloat(document.getElementById("sell-shares").value);
  const sellDate = document.getElementById("sell-date").value;
  if (!(price > 0) || !sellDate) { alert("Enter a sell price and date."); return; }
  if (!(qty > 0) || qty > total + 1e-9) { alert(`Enter 0 < shares ≤ ${+total.toFixed(6)}.`); return; }
  let left = qty;
  for (const l of lots) {                      // oldest buy first
    if (left <= 1e-9) break;
    const take = Math.min(left, l.shares);
    const whole = take >= l.shares - 1e-9;
    PORT.sells.push({ id: whole ? l.id : l.id + "-" + Date.now().toString(36), ticker: l.ticker, date: l.date,
                      shares: +take.toFixed(6), cost: l.cost, sellDate, sellPrice: price });
    if (whole) PORT.lots = PORT.lots.filter(x => x.id !== l.id);
    else l.shares = +(l.shares - take).toFixed(6);
    left -= take;
  }
  closeSellModal(); schedulePortPush(); renderPortfolio();
}
function todayISO() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

// ---- charts (hand-rolled SVG) ----
function svgOverall(orig, now) {
  const max = Math.max(orig, now, 1);
  const W = 360, H = 210, base = 165, top = 45, x1 = 105, x2 = 255, bw = 66;
  const h = v => (v / max) * (base - top);
  const y1 = base - h(orig), y2 = base - h(now);
  const pct = orig > 0 ? (now / orig - 1) * 100 : 0;
  const col = pct >= 0 ? "#4ad991" : "#ff5c5c";
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" preserveAspectRatio="xMidYMid meet">`
    + `<rect x="${x1 - bw / 2}" y="${y1}" width="${bw}" height="${base - y1}" fill="#54657a" rx="3"/>`
    + `<rect x="${x2 - bw / 2}" y="${y2}" width="${bw}" height="${base - y2}" fill="${col}" rx="3"/>`
    + `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-dasharray="4 3" stroke-width="1.5"/>`
    + `<text x="${x1}" y="${y1 - 8}" class="c-lbl">${fmtMoney(orig)}</text>`
    + `<text x="${x2}" y="${y2 - 8}" class="c-lbl">${fmtMoney(now)}</text>`
    + `<text x="${(x1 + x2) / 2}" y="${Math.min(y1, y2) - 22}" class="c-pct" fill="${col}">${(pct >= 0 ? "+" : "") + pct.toFixed(1)}%</text>`
    + `<text x="${x1}" y="${base + 20}" class="c-ax">Original</text>`
    + `<text x="${x2}" y="${base + 20}" class="c-ax">Now</text></svg>`;
}
function holdingsByTicker() {
  const m = {};
  for (const l of PORT.lots) {
    const p = priceOf(l.ticker);
    (m[l.ticker] = m[l.ticker] || { ticker: l.ticker, cost: 0, value: 0 });
    m[l.ticker].cost += l.cost * l.shares;
    m[l.ticker].value += (p != null ? p : l.cost) * l.shares;
  }
  return Object.values(m).sort((a, b) => b.value - a.value);
}
function svgPerStock(scale) {
  const hs = holdingsByTicker();
  if (!hs.length) return `<div class="empty">No holdings.</div>`;
  const max = scale || Math.max(...hs.map(d => Math.max(d.cost, d.value)), 1);
  const bw = 46, gap = 26, W = hs.length * (bw + gap) + gap, H = 210, base = 165, top = 45;
  const h = v => Math.min((v / max) * (base - top), base - top);   // clamp to chart height
  let bars = "";
  hs.forEach((d, i) => {
    const x = gap + i * (bw + gap);
    const lo = h(Math.min(d.cost, d.value)), hi = h(Math.max(d.cost, d.value));
    const pct = d.cost > 0 ? (d.value / d.cost - 1) * 100 : 0, gain = d.value >= d.cost;
    const col = gain ? "#4ad991" : "#ff5c5c";
    bars += `<rect x="${x}" y="${base - lo}" width="${bw}" height="${lo}" fill="#54657a" rx="2"/>`;
    bars += `<rect x="${x}" y="${base - hi}" width="${bw}" height="${hi - lo}" fill="${col}"${gain ? "" : ' opacity="0.5"'} rx="2"/>`;
    const pctStr = Math.abs(pct) < 0.05 ? "0.0%" : (pct >= 0 ? "+" : "") + pct.toFixed(1) + "%";
    bars += `<text x="${x + bw / 2}" y="${base - hi - 8}" class="c-pct" fill="${col}">${pctStr}</text>`;
    bars += `<text x="${x + bw / 2}" y="${base + 20}" class="c-ax">${d.ticker}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg">${bars}</svg>`;
}

function renderWorthChart() {
  const el = document.getElementById("chart-worth");
  if (!PORT.lots.length && !PORT.sells.length) { el.innerHTML = `<div class="empty">Add a position to see your worth over time.</div>`; return; }
  if (!PRICES) {
    el.innerHTML = `<div class="empty">Loading price history…</div>`;
    fetch("data/prices.json?t=" + Date.now()).then(r => r.json()).then(j => { PRICES = j; renderWorthChart(); }).catch(() => { el.innerHTML = `<div class="empty">Couldn't load price history.</div>`; });
    return;
  }
  el.innerHTML = svgWorth();
}
function svgWorth() {
  const dates = PRICES.dates, idxOf = {};
  dates.forEach((d, i) => idxOf[d] = i);
  const pxAt = (t, i) => { const a = PRICES.close[t]; return a && a[i] != null ? a[i] : null; };
  const firstDate = [...PORT.lots, ...PORT.sells].map(x => x.date).sort()[0];
  let start = dates.findIndex(d => d >= firstDate); if (start < 0) start = 0; start = Math.max(0, start - 1);
  const wk = dates.slice(start);
  const series = wk.map(d => {
    const i = idxOf[d]; let cash = PORT.original, hold = 0;
    for (const l of PORT.lots) if (l.date <= d) { cash -= l.cost * l.shares; const p = pxAt(l.ticker, i); hold += (p != null ? p : l.cost) * l.shares; }
    for (const x of PORT.sells) {
      if (x.date <= d) cash -= x.cost * x.shares;
      if (x.sellDate <= d) cash += x.sellPrice * x.shares;
      if (x.date <= d && x.sellDate > d) { const p = pxAt(x.ticker, i); hold += (p != null ? p : x.cost) * x.shares; }
    }
    return cash + hold;
  });
  if (series.length < 2) return `<div class="empty">Not enough history yet.</div>`;
  const box = document.getElementById("chart-worth");
  const W = Math.max(box ? box.clientWidth : 640, 300), H = 220, padL = 10, padR = 10, padT = 24, padB = 26;
  const lo = Math.min(...series, PORT.original), hi = Math.max(...series, PORT.original);
  const span = (hi - lo) || 1;
  const X = i => padL + i * (W - padL - padR) / (series.length - 1);
  const Y = v => padT + (1 - (v - lo) / span) * (H - padT - padB);
  const pts = series.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const last = series[series.length - 1], up = last >= series[0];
  const col = up ? "#4ad991" : "#ff5c5c";
  const yOrig = Y(PORT.original);
  const valY = Math.min(Math.max(16, Y(last) - 10), H - 30);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg">`
    + `<line x1="${padL}" y1="${yOrig}" x2="${W - padR}" y2="${yOrig}" stroke="#54657a" stroke-dasharray="3 3" stroke-width="1"/>`
    + `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`
    + `<circle cx="${X(series.length - 1)}" cy="${Y(last)}" r="3" fill="${col}"/>`
    + `<text x="${padL}" y="${H - 8}" class="c-ax" style="text-anchor:start">${fmtDate(wk[0])}</text>`
    + `<text x="${W - padR}" y="${H - 8}" class="c-ax" style="text-anchor:end">${fmtDate(wk[wk.length - 1])}</text>`
    + `<text x="${W - padR}" y="${valY}" class="c-lbl" style="text-anchor:end" fill="${col}">${fmtMoney(last)}</text></svg>`;
}

// ---------- boot ----------
let HOME_ROWS = [];
let dashFilter = "both";
let dashMode = "vol";              // "vol" | "bb" | "can"
let CANDLES = { rows: [] };        // data/candles.json (Dashboard CAN)
let bbSide = "low";                // "low" | "high"  (Dashboard BB)
let bbProx = 0;                    // proximity net %: 0 | 2 | 5  (Dashboard BB)
function renderDash() {
  if (dashMode === "bb") return renderDashBB();
  if (dashMode === "can") return renderDashCAN();
  const f = dashFilter;
  const pass = f === "g200" ? (r => r.vpct >= 200)
             : f === "y100" ? (r => r.vpct >= 100 && r.vpct < 200)
             : (r => r.vpct >= 100);                      // both
  const rows = HOME_ROWS.filter(r => r.vpct != null && pass(r) && secOK(r));
  const mega = rows.filter(r => r.tier === "mega");
  const large = rows.filter(r => r.tier === "large");
  const empty = "Nothing to show at last close.";
  const dashKey = r => "d#" + r.ticker;
  makeTable(document.getElementById("mega-table"), DASH_COLS, mega, { key: "vpct", dir: -1 }, empty, null, dashKey);
  makeTable(document.getElementById("large-table"), DASH_COLS, large, { key: "vpct", dir: -1 }, empty, null, dashKey);
}
function renderDashCAN() {
  const rows = CANDLES.rows.filter(secOK);
  makeTable(document.getElementById("can-table"), DASH_CAN_COLS, rows, { key: "overall", dir: 1 },
    CANDLES.date ? "No shapes at last close." : "Candle data isn't ready yet.", null, r => "c#" + r.ticker + "#" + r.overall);
}
function renderDashBB() {
  const derive = r => { const d = bbSideGap(r, bbSide); return Object.assign({}, r, { _gap: d.gap, _band: d.band, _side: d.side, _count: d.count }); };
  const rows = HOME_ROWS.filter(secOK).map(derive).filter(r => r._gap != null && r._gap <= bbProx);
  const mega = rows.filter(r => r.tier === "mega");
  const large = rows.filter(r => r.tier === "large");
  const which = bbSide === "high" ? "upper band" : bbSide === "low" ? "lower band" : "a band";
  const empty = bbProx === 0 ? `Nothing has crossed ${which} at last close.`
                             : `Nothing within ${bbProx}% of ${which} at last close.`;
  const dashKey = r => "d#" + r.ticker;
  makeTable(document.getElementById("bb-mega-table"), DASH_BB_COLS, mega, { key: "_gap", dir: 1 }, empty, null, dashKey);
  makeTable(document.getElementById("bb-large-table"), DASH_BB_COLS, large, { key: "_gap", dir: 1 }, empty, null, dashKey);
}

let HIST_ROWS = [];
let histTier = "mega", histBand = "g200", histRange = 90;  // range in days; 0 = all
let histSearch = "";     // ticker search filter (History)
let histPerPage = 500;   // rows per page on History (user-changeable, persists)
let histMode = "vol";    // "vol" | "bb" | "can"
// History BB filter state
let BB_HIST_ROWS = [];
let bbHistTier = "mega", bbHistSide = "low", bbHistProx = 0, bbHistRange = 90, bbHistSearch = "", bbHistPerPage = 500;
// bb_history.json is compact: rows are arrays (order in "fields"), per-ticker info in "tickers"
function expandBBHistory(d) {
  if (!d || !d.rows) return [];
  if (!d.fields) return d.rows;                       // old object-per-row layout
  const ix = Object.fromEntries(d.fields.map((f, i) => [f, i]));
  const info = d.tickers || {};
  return d.rows.map(a => {
    const t = a[ix.ticker], inf = info[t] || ["", "", ""];
    return {
      date: a[ix.date], ticker: t, tier: inf[0], sector: inf[1], industry: inf[2],
      side: a[ix.side], price: a[ix.price], bb_lower: a[ix.bb_lower], bb_upper: a[ix.bb_upper],
      pct: a[ix.pct], market_cap: a[ix.cap_m] == null ? null : a[ix.cap_m] * 1e6,
    };
  });
}
// "· data through MM/DD" so an empty day reads as "nothing fired", not "missing data"
function dataThrough(all) {
  const last = all.reduce((m, r) => r.date > m ? r.date : m, "");
  return last ? ` · data through ${fmtDate(last)}` : "";
}
function isoDaysAgo(days) {
  const t = new Date();
  t.setDate(t.getDate() - days);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}
function renderHistory() {
  if (histMode === "bb") return renderBBHistory();
  if (histMode === "can") return renderCANHistory();
  const tierPass = histTier === "all" ? (() => true) : (r => r.tier === histTier);
  const bandPass = histBand === "g200" ? (r => r.vpct >= 200)
                 : histBand === "y100" ? (r => r.vpct >= 100 && r.vpct < 200)
                 : (r => r.vpct >= 100);
  const cutoff = histRange > 0 ? isoDaysAgo(histRange) : null;
  const rangePass = cutoff ? (r => r.date >= cutoff) : (() => true);
  const searchPass = histSearch ? (r => r.ticker.toLowerCase() === histSearch) : (() => true);
  const rows = HIST_ROWS.filter(r => tierPass(r) && bandPass(r) && rangePass(r) && searchPass(r) && secOK(r));
  document.getElementById("hist-count").textContent = `${rows.length} events` + dataThrough(HIST_ROWS);
  makeTable(document.getElementById("hist-table"), HIST_COLS, rows,
    { key: "date", dir: -1 }, "No events.", null, r => r.date + "#" + r.ticker,
    { perPage: histPerPage, perPageOptions: [250, 500, 1000, 10000],
      onPerPage: n => histPerPage = n,
      pagerEls: [document.getElementById("hist-pager-top"), document.getElementById("hist-pager-bot")] },
    { key: "date", value: r => r.date });
}
let CAN_HIST_ROWS = [], canHistWay = "", canHistRange = 90, canHistSearch = "", canHistPerPage = 500;
function loadCANHistory(j) {
  CAN_HIST_ROWS = (j.rows || []).map(([date, ticker, s, d5, d20]) => {
    const [shape, overall, kind, rank, way] = j.shapes[s], [sector, industry] = j.tickers[ticker];
    return { date, ticker, tier: "mega", sector, industry, shape, overall, kind, rank, way, d5, d20 };
  });
}
function renderCANHistory() {
  const cutoff = canHistRange > 0 ? isoDaysAgo(canHistRange) : "";
  const rows = CAN_HIST_ROWS.filter(r => r.date >= cutoff && (!canHistWay || r.kind + r.way === canHistWay) && (!canHistSearch || r.ticker.toLowerCase() === canHistSearch) && secOK(r));
  document.getElementById("can-hist-count").textContent = `${rows.length} shapes` + dataThrough(CAN_HIST_ROWS);
  makeTable(document.getElementById("can-hist-table"), CAN_HIST_COLS, rows,
    { key: "date", dir: -1 }, "No shapes in range.", null, r => r.date + "#" + r.ticker + "#" + r.overall,
    { perPage: canHistPerPage, perPageOptions: [250, 500, 1000, 10000],
      onPerPage: n => canHistPerPage = n,
      pagerEls: [document.getElementById("can-hist-pager-top"), document.getElementById("can-hist-pager-bot")] },
    { key: "date", value: r => r.date });
}
function renderBBHistory() {
  const tierPass = bbHistTier === "all" ? (() => true) : (r => r.tier === bbHistTier);
  const sidePass = bbHistSide === "both" ? (() => true) : (r => r.side === bbHistSide);
  const proxPass = r => r.pct != null && r.pct <= bbHistProx;
  const cutoff = bbHistRange > 0 ? isoDaysAgo(bbHistRange) : null;
  const rangePass = cutoff ? (r => r.date >= cutoff) : (() => true);
  const searchPass = bbHistSearch ? (r => r.ticker.toLowerCase() === bbHistSearch) : (() => true);
  const rows = BB_HIST_ROWS.filter(r => tierPass(r) && sidePass(r) && proxPass(r) && rangePass(r) && searchPass(r) && secOK(r));
  document.getElementById("bb-hist-count").textContent = `${rows.length} events` + dataThrough(BB_HIST_ROWS);
  makeTable(document.getElementById("bb-hist-table"), BB_HIST_COLS, rows,
    { key: "date", dir: -1 }, bbHistProx === 0 ? "No band touches in range." : `Nothing within ${bbHistProx}% of the band in range.`, null, r => r.date + "#" + r.ticker + "#" + r.side,
    { perPage: bbHistPerPage, perPageOptions: [250, 500, 1000, 10000],
      onPerPage: n => bbHistPerPage = n,
      pagerEls: [document.getElementById("bb-hist-pager-top"), document.getElementById("bb-hist-pager-bot")] },
    { key: "date", value: r => r.date });
}

async function boot() {
  const bust = "?t=" + Date.now();   // always fetch the freshest data (after the daily refresh)
  const [home, hist, bbhist, candles, canhist] = await Promise.all([
    fetch("data/home.json" + bust).then(r => r.json()),
    fetch("data/history.json" + bust).then(r => r.json()),
    fetch("data/bb_history.json" + bust).then(r => r.json()).catch(() => ({ rows: [] })),
    fetch("data/candles.json" + bust).then(r => r.json()).catch(() => ({ rows: [] })),
    fetch("data/candle_history.json" + bust).then(r => r.json()).catch(() => ({ rows: [] })),
  ]);

  // header rows: today's ACTUAL date (live from the viewer's clock),
  // then the latest market close (the date the data is from)
  const n = new Date();
  const pad = x => String(x).padStart(2, "0");
  const today = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
  document.getElementById("today").textContent =
    `Today ${fmtDate(today)} (${weekday(today)})`;
  CANDLES = candles;
  loadCANHistory(canhist);
  HOME_DATE = home.date; HOME_VOL_DATE = home.vol_date || home.date;
  setAsof();

  // dashboard tables, driven by the Both / +200% / +100% filter
  HOME_ROWS = home.rows;
  HOME_MAP = Object.fromEntries(home.rows.map(r => [r.ticker, r]));
  renderDash();
  const dashChips = document.querySelectorAll(".dash-filters .chip");
  dashChips.forEach(c => c.onclick = () => {
    dashFilter = c.dataset.f;
    dashChips.forEach(x => x.classList.toggle("active", x.dataset.f === dashFilter)); // sync both bars
    renderDash();
  });
  // Dashboard Vol / BB / CAN mode toggle + BB side/proximity chips
  document.querySelectorAll("#dash-mode .seg-btn").forEach(c => c.onclick = () => applyDashMode(c.dataset.mode));
  const bbSideChips = document.querySelectorAll("#bb-side .chip");
  bbSideChips.forEach(c => c.onclick = () => {
    bbSide = c.dataset.side;
    bbSideChips.forEach(x => x.classList.toggle("active", x === c));
    renderDashBB();
  });
  const bbProxChips = document.querySelectorAll("#bb-prox .chip");
  bbProxChips.forEach(c => c.onclick = () => {
    bbProx = +c.dataset.prox;
    bbProxChips.forEach(x => x.classList.toggle("active", x === c));
    renderDashBB();
  });

  // history — two synced filter groups: tier (all/mega/large) and band (both/200/100)
  HIST_ROWS = hist.rows;
  BB_HIST_ROWS = expandBBHistory(bbhist);
  buildCrossCounts();
  initSectorFilter();
  renderHistory();
  const tierChips = document.querySelectorAll("#hist-tier .chip");
  tierChips.forEach(c => c.onclick = () => {
    histTier = c.dataset.filter;
    tierChips.forEach(x => x.classList.toggle("active", x === c));
    renderHistory();
  });
  const bandChips = document.querySelectorAll("#hist-band .chip");
  bandChips.forEach(c => c.onclick = () => {
    histBand = c.dataset.f;
    bandChips.forEach(x => x.classList.toggle("active", x === c));
    renderHistory();
  });
  const rangeChips = document.querySelectorAll("#hist-range .chip");
  rangeChips.forEach(c => c.onclick = () => {
    histRange = +c.dataset.days;
    rangeChips.forEach(x => x.classList.toggle("active", x === c));
    renderHistory();
  });
  const histSearchEl = document.getElementById("hist-search");
  histSearchEl.addEventListener("input", () => { histSearch = histSearchEl.value.trim().toLowerCase(); renderHistory(); });

  // history Vol / BB mode toggle + BB-history filter groups
  document.querySelectorAll("#hist-mode .seg-btn").forEach(c => c.onclick = () => applyHistMode(c.dataset.mode));
  const bbhTierChips = document.querySelectorAll("#bbh-tier .chip");
  bbhTierChips.forEach(c => c.onclick = () => {
    bbHistTier = c.dataset.filter;
    bbhTierChips.forEach(x => x.classList.toggle("active", x === c));
    renderBBHistory();
  });
  const bbhSideChips = document.querySelectorAll("#bbh-side .chip");
  bbhSideChips.forEach(c => c.onclick = () => {
    bbHistSide = c.dataset.side;
    bbhSideChips.forEach(x => x.classList.toggle("active", x === c));
    renderBBHistory();
  });
  const bbhProxChips = document.querySelectorAll("#bbh-prox .chip");
  bbhProxChips.forEach(c => c.onclick = () => {
    bbHistProx = +c.dataset.prox;
    bbhProxChips.forEach(x => x.classList.toggle("active", x === c));
    renderBBHistory();
  });
  const bbhRangeChips = document.querySelectorAll("#bbh-range .chip");
  bbhRangeChips.forEach(c => c.onclick = () => {
    bbHistRange = +c.dataset.days;
    bbhRangeChips.forEach(x => x.classList.toggle("active", x === c));
    renderBBHistory();
  });
  const bbhSearchEl = document.getElementById("bbh-search");
  bbhSearchEl.addEventListener("input", () => { bbHistSearch = bbhSearchEl.value.trim().toLowerCase(); renderBBHistory(); });

  const canhRangeChips = document.querySelectorAll("#canh-range .chip");
  canhRangeChips.forEach(c => c.onclick = () => {
    canHistRange = +c.dataset.days;
    canhRangeChips.forEach(x => x.classList.toggle("active", x === c));
    renderCANHistory();
  });
  const canhWayChips = document.querySelectorAll("#canh-way .chip");
  canhWayChips.forEach(c => c.onclick = () => {
    canHistWay = c.dataset.w;
    canhWayChips.forEach(x => x.classList.toggle("active", x === c));
    renderCANHistory();
  });
  const canhSearchEl = document.getElementById("canh-search");
  canhSearchEl.addEventListener("input", () => { canHistSearch = canhSearchEl.value.trim().toLowerCase(); renderCANHistory(); });

  // favorites: load local cache first (instant), then pull the one shared list
  loadLocal();
  setStatus("syncing");
  const favChips = document.querySelectorAll("#fav-filters .chip");
  favChips.forEach(c => c.onclick = () => {
    favTier = c.dataset.filter;
    favChips.forEach(x => x.classList.toggle("active", x === c));
    renderFavorites();
  });
  // build the full Yahoo chart URL only when a ticker link is actually clicked
  // (keeps hundreds of row links tiny; falls back to /chart/TICKER if this doesn't run)
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[data-chart]");
    if (a) a.href = buildChartUrl(a.dataset.chart);
  }, true);

  // CAN: hover / focus / tap a shape name -> what it looks like
  const shapeEl = e => e.target.closest && e.target.closest("[data-shape]");
  document.addEventListener("mouseover", e => { const el = shapeEl(e); if (el) showShapeTip(el); });
  let shapeTapAt = 0;       // phones send a fake "mouse left" right after a tap; ignore it
  document.addEventListener("mouseout", e => { if (shapeEl(e) && Date.now() - shapeTapAt > 500) hideShapeTip(); });
  document.addEventListener("focusin", e => { const el = shapeEl(e); if (el) showShapeTip(el); });
  document.addEventListener("focusout", e => { if (shapeEl(e)) hideShapeTip(); });
  document.addEventListener("click", e => { const el = shapeEl(e); if (el) { shapeTapAt = Date.now(); showShapeTip(el); } else hideShapeTip(); });
  document.addEventListener("scroll", () => { if (Date.now() - shapeTipAt > 400) hideShapeTip(); }, true);   // a tap can nudge the page
  // graph popup
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-graph]");
    if (b) openGraph(b.dataset.graph, b);
  });
  document.querySelectorAll("#graph-modal [data-gclose]").forEach(el => el.onclick = closeGraph);
  document.querySelectorAll("#gm-range .chip").forEach(c => c.onclick = () => { graphMonths = +c.dataset.m; renderGraph(); });
  window.addEventListener("resize", () => { if (GRAPH) renderGraph(); });

  // signal modal close handlers
  document.querySelectorAll("#signal-modal [data-close]").forEach(el => el.onclick = closeSignalModal);
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeGraph(); hideShapeTip(); closeSignalModal(); closeSellModal(); closePredictModal(); } });

  // prediction notes: load local, wire modal, pull synced copy
  loadPredictLocal();
  document.getElementById("pm-save").onclick = savePrediction;
  document.querySelectorAll("#predict-modal [data-pclose]").forEach(el => el.onclick = closePredictModal);
  cloudGet("davs-predictions").then(d => { if (d && typeof d === "object") { PREDICT = d; migratePredict(); savePredictLocal(); if (currentView() === "favorites") renderFavorites(); } }).catch(() => {});

  // portfolio: load local, wire form + sell modal, then pull the synced copy
  loadPortLocal();
  document.getElementById("pa-date").value = todayISO();
  document.getElementById("pa-add").onclick = addLot;
  document.getElementById("fit-toggle").onclick = () => {
    portFit = !portFit;
    document.getElementById("fit-toggle").classList.toggle("on", portFit);
    renderPortfolio();
  };
  document.getElementById("sell-confirm").onclick = confirmSell;
  document.querySelectorAll("#sell-modal [data-sclose]").forEach(el => el.onclick = closeSellModal);
  cloudGet("davs-portfolio").then(d => { if (d) { PORT = { original: d.original || 0, lots: d.lots || [], sells: d.sells || [] }; savePortLocal(); rerenderCurrent(); } }).catch(() => {});

  rerenderCurrent();
  try {
    const remote = await cloudGet(SHARED_CODE);
    if (remote) { setFrom(remote); saveLocal(); rerenderCurrent(); }
    setStatus("synced");
  } catch (e) { setStatus("error"); }
}
boot().catch(e => {
  document.querySelector(".content").innerHTML =
    `<div class="empty">Failed to load data. Run <code>python -m http.server</code> from the dashboard folder.<br><br>${e}</div>`;
});
