// src/finance/VoucherReports.jsx — Finance dashboard → Payment vouchers → Reports.
// From the Google Sheet (every credit / debit row) plus vouchers made by hand:
//   Full report · Expenses · Revenue · Investment (one month, a financial year
//   or any dates) · Monthly comparison (Apr→Mar) · Yearly comparison.
// Charts (Chart.js, loaded only here), tables, and Print / Save as PDF.
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Loader2, Printer, Tags, X, TrendingUp, TrendingDown, Wallet, Landmark, PiggyBank, Scale } from "lucide-react";
import { voucherReport, reportHeads, setReportHead, getCompanyDetails } from "./hrApi";

const COLORS = { revenue: "#059669", investment: "#2563EB", expense: "#DC2626", net: "#D97706", exclude: "#94A3B8" };
const LABEL = { revenue: "Revenue", investment: "Investment", expense: "Expenses", exclude: "Left out" };
const PALETTE = ["#DC2626", "#EA580C", "#D97706", "#CA8A04", "#65A30D", "#059669", "#0891B2", "#2563EB", "#7C3AED", "#C026D3", "#DB2777", "#64748B"];
const inr = (n) => (Number(n) < 0 ? "−₹" : "₹") + Math.abs(Number(n || 0)).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const inr0 = (n) => (Number(n) < 0 ? "−₹" : "₹") + Math.abs(Math.round(Number(n || 0))).toLocaleString("en-IN");
const pad = (n) => String(n).padStart(2, "0");
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const monthName = (key) => new Date(`${key}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const monthShort = (key) => new Date(`${key}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const dayFmt = (key) => new Date(`${key}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const lastDay = (key) => { const [y, m] = key.split("-").map(Number); return `${key}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
const fyOf = (key) => { const [y, m] = key.split("-").map(Number); const s = m >= 4 ? y : y - 1; return `${s}-${pad((s + 1) % 100)}`; };
const fyLabel = (fy) => `FY ${fy.slice(0, 4)}–${fy.slice(5)}`;
const pct = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null);
const errMsg = (e, f) => e?.response?.data?.message || f;

const btn = "inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:text-slate-200 dark:hover:bg-[#1A2030]";
const sel = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const card = "rounded-xl border border-slate-200 bg-white p-4 dark:border-[#1F2533] dark:bg-[#0F141E]";

const VIEWS = [
  ["all", "Full report"], ["expense", "Expenses"], ["revenue", "Revenue"], ["investment", "Investment"],
  ["monthly", "Monthly comparison"], ["yearly", "Yearly comparison"],
];

// ── Chart.js, loaded on first use ────────────────────────────────────────────
let chartLib = null;
const loadChart = () => (chartLib ||= import("chart.js/auto").then((m) => m.default));

function ChartBox({ id, config, height = 260, register }) {
  const ref = useRef(null);
  useEffect(() => {
    let chart, gone = false;
    loadChart().then((Chart) => {
      if (gone || !ref.current) return;
      const dark = document.documentElement.classList.contains("dark");
      Chart.defaults.color = dark ? "#9DA3BB" : "#4B5563";
      Chart.defaults.borderColor = dark ? "#262A38" : "#E5E7EB";
      Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
      // No animation: the picture is final at once (also what Print / PDF copies)
      chart = new Chart(ref.current, { ...config, options: { responsive: true, maintainAspectRatio: false, animation: false, ...(config.options || {}) } });
      register?.(id, chart);
    });
    return () => { gone = true; if (chart) { chart.destroy(); register?.(id, null); } };
  }, [id, JSON.stringify(config.data), register]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div style={{ height }}><canvas ref={ref} /></div>;
}

const money = { callbacks: { label: (c) => `${c.dataset.label ? c.dataset.label + ": " : ""}${inr(c.parsed.y ?? c.parsed)}` } };
const axisMoney = { ticks: { callback: (v) => (Math.abs(v) >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : Math.abs(v) >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`) } };
const doughnut = (rows) => ({
  type: "doughnut",
  data: { labels: rows.map((r) => r.head), datasets: [{ data: rows.map((r) => r.amount), backgroundColor: rows.map((_, i) => PALETTE[i % PALETTE.length]), borderWidth: 1 }] },
  options: { plugins: { legend: { position: "right", labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => `${c.label}: ${inr(c.parsed)}` } } }, cutout: "58%" },
});

// ── Small pieces ─────────────────────────────────────────────────────────────
function Stat({ icon: Icon, label, value, color, sub }) {
  return (
    <div className={card}>
      <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500"><Icon className="h-4 w-4" style={{ color }} />{label}</div>
      <div className="mt-1 text-[20px] font-bold" style={{ color }}>{value}</div>
      {sub ? <div className="text-[11.5px] text-slate-400">{sub}</div> : null}
    </div>
  );
}

function HeadTable({ type, rows }) {
  const total = rows.reduce((t, r) => t + r.amount, 0);
  if (!rows.length) return <p className="py-3 text-[13px] text-slate-400">No {LABEL[type].toLowerCase()} in this period.</p>;
  return (
    <table className="w-full text-[13px]">
      <thead><tr className="text-left text-[11px] uppercase text-slate-500"><th className="py-1.5">Account head</th><th className="py-1.5 text-right">Entries</th><th className="py-1.5 text-right">Amount</th><th className="py-1.5 text-right">Share</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.head} className="border-t border-slate-100 dark:border-[#1F2533]">
            <td className="py-1.5">{r.head}</td><td className="py-1.5 text-right text-slate-500">{r.count}</td>
            <td className="py-1.5 text-right font-medium">{inr(r.amount)}</td>
            <td className="py-1.5 text-right text-slate-500">{total ? Math.round((r.amount / total) * 1000) / 10 : 0}%</td>
          </tr>
        ))}
        <tr className="border-t-2 border-slate-300 font-bold dark:border-[#2A3040]"><td className="py-1.5">Total</td><td className="py-1.5 text-right">{rows.reduce((t, r) => t + r.count, 0)}</td><td className="py-1.5 text-right" style={{ color: COLORS[type] }}>{inr(total)}</td><td /></tr>
      </tbody>
    </table>
  );
}

function Entries({ rows }) {
  if (!rows.length) return <p className="py-3 text-[13px] text-slate-400">No entries.</p>;
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full text-[12.5px]">
        <thead className="sticky top-0 bg-white dark:bg-[#0F141E]"><tr className="text-left text-[11px] uppercase text-slate-500">
          <th className="py-1.5 pr-2">Date</th><th className="py-1.5 pr-2">Description</th><th className="py-1.5 pr-2">Head</th><th className="py-1.5 pr-2">Type</th><th className="py-1.5 pr-2">Mode / ref</th>
          <th className="py-1.5 text-right">Credit</th><th className="py-1.5 text-right">Debit</th></tr></thead>
        <tbody>
          {rows.map((e, i) => (
            <tr key={i} className="border-t border-slate-100 align-top dark:border-[#1F2533]">
              <td className="whitespace-nowrap py-1.5 pr-2">{dayFmt(e.day)}</td>
              <td className="py-1.5 pr-2">{e.description || "—"}{e.from === "dashboard" ? <span className="ml-1 text-[11px] text-slate-400">(voucher made here)</span> : null}</td>
              <td className="py-1.5 pr-2">{e.head}</td>
              <td className="py-1.5 pr-2"><span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: COLORS[e.type], background: `${COLORS[e.type]}1A` }}>{LABEL[e.type]}</span></td>
              <td className="py-1.5 pr-2 text-slate-500">{[e.mode, e.ref].filter(Boolean).join(" · ") || "—"}</td>
              <td className="whitespace-nowrap py-1.5 text-right text-emerald-700 dark:text-emerald-400">{e.side === "credit" ? inr(e.amount) : ""}</td>
              <td className="whitespace-nowrap py-1.5 text-right text-red-600">{e.side === "debit" ? inr(e.amount) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Which head counts as what ────────────────────────────────────────────────
function HeadsEditor({ onClose, onChanged }) {
  const [heads, setHeads] = useState(null);
  const load = () => reportHeads().then((d) => setHeads(d.heads)).catch((e) => toast.error(errMsg(e, "Could not load the account heads.")));
  useEffect(() => { load(); }, []);
  const change = async (h, type) => {
    try { await setReportHead({ head: h.head, side: h.side, type }); await load(); onChanged(); }
    catch (e) { toast.error(errMsg(e, "Could not save.")); }
  };
  const group = (side) => (heads || []).filter((h) => h.side === side);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-[#0F141E] dark:text-slate-100">
        <div className="mb-3 flex items-center"><h3 className="text-[15px] font-semibold">What each account head counts as</h3>
          <button className="ml-auto rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button></div>
        <p className="mb-3 text-[12.5px] text-slate-500">Credits are <b>revenue</b> by default, or <b>investment</b> when the head looks like capital, loan or partner money. Debits are <b>expenses</b>. "Leave out" keeps a head out of the totals (for example bank transfers between your own accounts).</p>
        {!heads ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-emerald-600" /> : (
          [["credit", "Credits (money received)", ["revenue", "investment", "exclude"]], ["debit", "Debits (money paid)", ["expense", "exclude"]]].map(([side, title, opts]) => (
            <div key={side} className="mb-4">
              <h4 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500">{title}</h4>
              {group(side).length === 0 ? <p className="text-[13px] text-slate-400">None yet.</p> : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-[#1F2533] dark:border-[#1F2533]">
                  {group(side).map((h) => (
                    <div key={h.head} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
                      <span className="min-w-0 flex-1 truncate font-medium">{h.head}</span>
                      <span className="text-[12px] text-slate-400">{h.count} · {inr0(h.amount)}</span>
                      <select className={sel} value={h.type} onChange={(e) => change(h, e.target.value)}>
                        {opts.map((o) => <option key={o} value={o}>{o === "exclude" ? "Leave out" : LABEL[o]}</option>)}
                      </select>
                      {h.custom && <button className="text-[11.5px] text-slate-500 underline" onClick={() => change(h, null)}>default</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ── Printable report (charts as images) ──────────────────────────────────────
function printReport({ title, subtitle, company, sections, charts }) {
  const w = window.open("", "_blank");
  if (!w) { toast.error("Allow pop-ups for this site to print the report."); return; }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const img = (id) => { const c = charts.get(id); return c ? `<img src="${c.toBase64Image("image/png", 1)}" alt="">` : ""; };
  const body = sections.map((s) => {
    if (s.kind === "stats") return `<div class="stats">${s.items.map((i) => `<div class="st"><div class="sl">${esc(i.label)}</div><div class="sv" style="color:${i.color || "#111"}">${esc(i.value)}</div>${i.sub ? `<div class="ss">${esc(i.sub)}</div>` : ""}</div>`).join("")}</div>`;
    if (s.kind === "charts") return `<div class="charts${s.ids.length === 1 ? " one" : ""}">${s.ids.map((id) => `<div class="ch"><div class="ct">${esc(s.titles[id] || "")}</div>${img(id)}</div>`).join("")}</div>`;
    if (s.kind === "table") return `<h3>${esc(s.title)}</h3><table><thead><tr>${s.head.map((h, i) => `<th class="${s.right?.includes(i) ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${
      s.rows.map((r) => `<tr class="${r.total ? "tot" : ""}">${r.cells.map((c, i) => `<td class="${s.right?.includes(i) ? "r" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${s.head.length}" class="muted">Nothing in this period.</td></tr>`}</tbody></table>`;
    return "";
  }).join("");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} — ${esc(subtitle)}</title><style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11.5px; margin: 0; }
    @media screen { body { max-width: 900px; margin: 20px auto; padding: 0 20px; } }
    header { border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
    .co { font-size: 16px; font-weight: bold; } h1 { font-size: 18px; margin: 0; text-align: right; } .sub { color: #555; text-align: right; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
    .st { border: 1px solid #ddd; border-radius: 6px; padding: 7px 9px; } .sl { font-size: 9.5px; text-transform: uppercase; color: #666; letter-spacing: .4px; } .sv { font-size: 16px; font-weight: bold; } .ss { font-size: 9.5px; color: #888; }
    .charts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 8px; } .ch { border: 1px solid #ddd; border-radius: 6px; padding: 6px; break-inside: avoid; } .ct { font-weight: bold; font-size: 11px; margin-bottom: 4px; }
    .ch img { width: 100%; }
    .charts.one { grid-template-columns: 1fr; }
    h3 { font-size: 12.5px; margin: 14px 0 5px; }
    table { width: 100%; border-collapse: collapse; break-inside: auto; } th, td { border: 1px solid #ddd; padding: 4px 6px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; font-size: 10px; text-transform: uppercase; } tr { break-inside: avoid; } .r { text-align: right; white-space: nowrap; } tr.tot td { font-weight: bold; background: #fafafa; } .muted { color: #888; }
    footer { margin-top: 14px; color: #888; font-size: 9.5px; text-align: center; }
  </style></head><body>
    <header><div><div class="co">${esc(company?.companyName || company?.name || "")}</div><div class="muted">${esc(company?.address || "")}</div></div>
    <div><h1>${esc(title)}</h1><div class="sub">${esc(subtitle)}</div></div></header>
    ${body}
    <footer>Generated ${esc(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} · from the Google Sheet and vouchers in the finance dashboard</footer>
    <script>window.onload = function () { setTimeout(function () { window.print(); }, 400); };</script>
  </body></html>`);
  w.document.close();
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function VoucherReports() {
  const today = todayKey();
  const [periodKind, setPeriodKind] = useState("month");      // month | fy | custom
  const [month, setMonth] = useState(today.slice(0, 7));
  const [fy, setFy] = useState(fyOf(today.slice(0, 7)));
  const [custom, setCustom] = useState({ from: `${today.slice(0, 7)}-01`, to: today });
  const [view, setView] = useState("all");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [headsOpen, setHeadsOpen] = useState(false);
  const [company, setCompany] = useState(null);
  const charts = useRef(new Map());
  const register = useMemo(() => (id, c) => { if (c) charts.current.set(id, c); else charts.current.delete(id); }, []);

  const range = useMemo(() => {
    if (periodKind === "month") return { from: `${month}-01`, to: lastDay(month), label: monthName(month), fy: fyOf(month) };
    if (periodKind === "fy") { const s = Number(fy.slice(0, 4)); return { from: `${s}-04-01`, to: `${s + 1}-03-31`, label: fyLabel(fy), fy }; }
    return { from: custom.from, to: custom.to, label: `${dayFmt(custom.from)} – ${dayFmt(custom.to)}`, fy: fyOf(custom.to.slice(0, 7)) };
  }, [periodKind, month, fy, custom]);

  const load = () => {
    if (!range.from || !range.to) return;
    setBusy(true);
    voucherReport({ from: range.from, to: range.to, fy: range.fy })
      .then(setData).catch((e) => toast.error(errMsg(e, "Could not build the report."))).finally(() => setBusy(false));
  };
  useEffect(load, [range.from, range.to, range.fy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { getCompanyDetails().then((d) => setCompany(d.company || d)).catch(() => {}); }, []);

  // Months / years to choose from: every FY with data, newest first, never in the future
  const fys = data?.fys?.length ? data.fys : [fyOf(today.slice(0, 7))];
  const monthOptions = useMemo(() => {
    const out = [];
    for (const f of fys) { const s = Number(f.slice(0, 4)); for (let i = 0; i < 12; i++) { const m = (3 + i) % 12 + 1, y = m >= 4 ? s : s + 1; const k = `${y}-${pad(m)}`; if (k <= today.slice(0, 7)) out.push(k); } }
    return [...new Set(out)].sort().reverse();
  }, [fys.join(","), today]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = data?.period;
  const t = p?.totals || {};
  const months = data?.monthly?.months || [];
  const yearly = data?.yearly || [];

  // ── Chart configs ──
  const cOverview = p && { type: "bar", data: { labels: ["Revenue", "Investment", "Expenses"], datasets: [{ data: [t.revenue, t.investment, t.expense], backgroundColor: [COLORS.revenue, COLORS.investment, COLORS.expense], borderRadius: 6 }] },
    options: { plugins: { legend: { display: false }, tooltip: money }, scales: { y: axisMoney } } };
  const cDaily = p && { type: "bar", data: { labels: p.byDay.map((d) => dayFmt(d.day).slice(0, 6)), datasets: [
    { label: "Revenue", data: p.byDay.map((d) => d.revenue), backgroundColor: COLORS.revenue, stack: "in" },
    { label: "Investment", data: p.byDay.map((d) => d.investment), backgroundColor: COLORS.investment, stack: "in" },
    { label: "Expenses", data: p.byDay.map((d) => d.expense), backgroundColor: COLORS.expense, stack: "out" }] },
    options: { plugins: { tooltip: money }, scales: { y: axisMoney } } };
  const cMonthly = { type: "bar", data: { labels: months.map((m) => monthShort(m.key)), datasets: [
    { label: "Revenue", data: months.map((m) => m.revenue), backgroundColor: COLORS.revenue, borderRadius: 4 },
    { label: "Investment", data: months.map((m) => m.investment), backgroundColor: COLORS.investment, borderRadius: 4 },
    { label: "Expenses", data: months.map((m) => m.expense), backgroundColor: COLORS.expense, borderRadius: 4 },
    { label: "Net (revenue − expenses)", data: months.map((m) => m.net), type: "line", borderColor: COLORS.net, backgroundColor: COLORS.net, tension: 0.3, pointRadius: 3 }] },
    options: { plugins: { tooltip: money }, scales: { y: axisMoney } } };
  const cYearly = { type: "bar", data: { labels: yearly.map((y) => fyLabel(y.key)), datasets: [
    { label: "Revenue", data: yearly.map((y) => y.revenue), backgroundColor: COLORS.revenue, borderRadius: 4 },
    { label: "Investment", data: yearly.map((y) => y.investment), backgroundColor: COLORS.investment, borderRadius: 4 },
    { label: "Expenses", data: yearly.map((y) => y.expense), backgroundColor: COLORS.expense, borderRadius: 4 },
    { label: "Net (revenue − expenses)", data: yearly.map((y) => y.net), type: "line", borderColor: COLORS.net, backgroundColor: COLORS.net, tension: 0.3 }] },
    options: { plugins: { tooltip: money }, scales: { y: axisMoney } } };
  const cTypeMonths = (type) => ({ type: "bar", data: { labels: months.map((m) => monthShort(m.key)), datasets: [{ label: LABEL[type], data: months.map((m) => m[type]), backgroundColor: COLORS[type], borderRadius: 4 }] },
    options: { plugins: { legend: { display: false }, tooltip: money }, scales: { y: axisMoney } } });

  const statsFull = [
    { icon: Landmark, label: "Opening balance", value: p?.openingBalance != null ? inr(p.openingBalance) : "—", color: "#334155", sub: "bank, from the sheet" },
    { icon: TrendingUp, label: "Revenue", value: inr(t.revenue), color: COLORS.revenue },
    { icon: PiggyBank, label: "Investment", value: inr(t.investment), color: COLORS.investment },
    { icon: TrendingDown, label: "Expenses", value: inr(t.expense), color: COLORS.expense },
    { icon: Scale, label: "Net (revenue − expenses)", value: inr(t.net), color: t.net >= 0 ? COLORS.revenue : COLORS.expense, sub: t.net >= 0 ? "profit" : "loss" },
    { icon: Wallet, label: "Closing balance", value: p?.closingBalance != null ? inr(p.closingBalance) : "—", color: "#334155", sub: "bank, from the sheet" },
  ];

  const doPrint = () => {
    if (!data) return;
    const title = VIEWS.find((v) => v[0] === view)[1];
    const headRows = (type) => [...p.byHead[type].map((h) => ({ cells: [h.head, String(h.count), inr(h.amount)] })), { total: true, cells: ["Total", String(p.byHead[type].reduce((s, h) => s + h.count, 0)), inr(t[type])] }];
    const entryRows = (filter) => p.entries.filter(filter).map((e) => ({ cells: [dayFmt(e.day), e.description || "—", e.head, LABEL[e.type], [e.mode, e.ref].filter(Boolean).join(" · "), e.side === "credit" ? inr(e.amount) : "", e.side === "debit" ? inr(e.amount) : ""] }));
    const ENTRY_HEAD = ["Date", "Description", "Head", "Type", "Mode / ref", "Credit", "Debit"];
    const sections = [];
    let subtitle = range.label;
    if (view === "all") {
      sections.push({ kind: "stats", items: statsFull.map(({ label, value, color, sub }) => ({ label, value, color, sub })) });
      sections.push({ kind: "charts", ids: ["overview", "expHeads"], titles: { overview: "Revenue, investment and expenses", expHeads: "Expenses by account head" } });
      if (p.byDay.length > 1) sections.push({ kind: "charts", ids: ["daily"], titles: { daily: "Day by day" } });
      ["expense", "revenue", "investment"].forEach((ty) => sections.push({ kind: "table", title: `${LABEL[ty]} by account head`, head: ["Account head", "Entries", "Amount"], right: [1, 2], rows: headRows(ty) }));
      sections.push({ kind: "table", title: "All entries", head: ENTRY_HEAD, right: [5, 6], rows: entryRows(() => true) });
    } else if (["expense", "revenue", "investment"].includes(view)) {
      sections.push({ kind: "stats", items: [{ label: `Total ${LABEL[view].toLowerCase()}`, value: inr(t[view]), color: COLORS[view] }, { label: "Entries", value: String(p.byHead[view].reduce((s, h) => s + h.count, 0)) }, { label: "Account heads", value: String(p.byHead[view].length) }] });
      sections.push({ kind: "charts", ids: [`${view}Heads`, `${view}Months`], titles: { [`${view}Heads`]: "By account head", [`${view}Months`]: `Month by month, ${fyLabel(data.monthly.fy)}` } });
      sections.push({ kind: "table", title: "By account head", head: ["Account head", "Entries", "Amount"], right: [1, 2], rows: headRows(view) });
      sections.push({ kind: "table", title: "Entries", head: ENTRY_HEAD, right: [5, 6], rows: entryRows((e) => e.type === view) });
    } else if (view === "monthly") {
      subtitle = fyLabel(data.monthly.fy);
      sections.push({ kind: "charts", ids: ["monthly"], titles: { monthly: "Month by month" } });
      sections.push({ kind: "table", title: "Month by month", head: ["Month", "Revenue", "Investment", "Expenses", "Net"], right: [1, 2, 3, 4],
        rows: [...months.map((m) => ({ cells: [monthName(m.key), inr(m.revenue), inr(m.investment), inr(m.expense), inr(m.net)] })),
          { total: true, cells: ["Total", ...["revenue", "investment", "expense", "net"].map((k) => inr(months.reduce((s, m) => s + m[k], 0)))] }] });
    } else {
      subtitle = "All financial years";
      sections.push({ kind: "charts", ids: ["yearly"], titles: { yearly: "Year by year" } });
      sections.push({ kind: "table", title: "Year by year", head: ["Financial year", "Revenue", "Investment", "Expenses", "Net", "Revenue vs last year", "Expenses vs last year"], right: [1, 2, 3, 4, 5, 6],
        rows: yearly.map((y, i) => { const prev = yearly[i - 1]; const d = (a, b) => { const v = pct(a, b); return v == null ? "—" : `${v > 0 ? "+" : ""}${v}%`; };
          return { cells: [fyLabel(y.key), inr(y.revenue), inr(y.investment), inr(y.expense), inr(y.net), prev ? d(y.revenue, prev.revenue) : "—", prev ? d(y.expense, prev.expense) : "—"] }; }) });
    }
    printReport({ title: `${title}`, subtitle, company, sections, charts: charts.current });
  };

  return (
    <div>
      {/* Controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!["monthly", "yearly"].includes(view) && (<>
          <select className={sel} value={periodKind} onChange={(e) => setPeriodKind(e.target.value)}>
            <option value="month">Month</option><option value="fy">Financial year</option><option value="custom">Dates…</option>
          </select>
          {periodKind === "month" && <select className={sel} value={month} onChange={(e) => setMonth(e.target.value)}>{monthOptions.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>}
          {periodKind === "fy" && <select className={sel} value={fy} onChange={(e) => setFy(e.target.value)}>{[...fys].reverse().map((f) => <option key={f} value={f}>{fyLabel(f)}</option>)}</select>}
          {periodKind === "custom" && (<>
            <input type="date" className={sel} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            <span className="text-slate-400">to</span>
            <input type="date" className={sel} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
          </>)}
        </>)}
        {view === "monthly" && <select className={sel} value={range.fy} onChange={(e) => { setPeriodKind("fy"); setFy(e.target.value); }}>{[...fys].reverse().map((f) => <option key={f} value={f}>{fyLabel(f)}</option>)}</select>}
        {busy && <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />}
        <div className="ml-auto flex gap-2">
          <button className={btn} onClick={() => setHeadsOpen(true)}><Tags className="h-4 w-4" />Account heads</button>
          <button className={btn} disabled={!data} onClick={doPrint}><Printer className="h-4 w-4" />Print / PDF</button>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {VIEWS.map(([k, l]) => (
          <button key={k} onClick={() => setView(k)} className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${view === k ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "border border-slate-300 text-slate-600 dark:border-[#2A3040] dark:text-slate-300"}`}>{l}</button>
        ))}
      </div>

      {data && !data.connected && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          No Google Sheet connected yet, so only vouchers made here are in the report. Connect the sheet (Google Sheet button on the vouchers list) to include revenue, investment and every expense.
        </p>
      )}

      {!data ? <div className="py-16 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-emerald-600" /></div> : (<>
        {/* Full report */}
        {view === "all" && (<>
          <h3 className="mb-2 text-[15px] font-semibold">{range.label}</h3>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{statsFull.map((s) => <Stat key={s.label} {...s} />)}</div>
          {t.excluded > 0 && <p className="-mt-2 mb-3 text-[12px] text-slate-500">{inr(t.excluded)} left out of the totals (heads set to "Leave out").</p>}
          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className={card}><h4 className="mb-2 text-[13px] font-semibold">Revenue, investment and expenses</h4><ChartBox id="overview" config={cOverview} register={register} /></div>
            <div className={card}><h4 className="mb-2 text-[13px] font-semibold">Expenses by account head</h4>
              {p.byHead.expense.length ? <ChartBox id="expHeads" config={doughnut(p.byHead.expense)} register={register} /> : <p className="py-10 text-center text-[13px] text-slate-400">No expenses.</p>}</div>
            {p.byDay.length > 1 && <div className={`${card} lg:col-span-2`}><h4 className="mb-2 text-[13px] font-semibold">Day by day</h4><ChartBox id="daily" config={cDaily} height={240} register={register} /></div>}
          </div>
          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {["expense", "revenue", "investment"].map((ty) => <div key={ty} className={card}><h4 className="mb-1 text-[13px] font-semibold" style={{ color: COLORS[ty] }}>{LABEL[ty]} by account head</h4><HeadTable type={ty} rows={p.byHead[ty]} /></div>)}
          </div>
          <div className={card}><h4 className="mb-2 text-[13px] font-semibold">All entries ({p.entries.length})</h4><Entries rows={p.entries} /></div>
        </>)}

        {/* One kind */}
        {["expense", "revenue", "investment"].includes(view) && (<>
          <h3 className="mb-2 text-[15px] font-semibold">{LABEL[view]} · {range.label}</h3>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat icon={view === "expense" ? TrendingDown : view === "revenue" ? TrendingUp : PiggyBank} label={`Total ${LABEL[view].toLowerCase()}`} value={inr(t[view])} color={COLORS[view]} />
            <Stat icon={Tags} label="Account heads" value={p.byHead[view].length} color="#334155" />
            <Stat icon={Scale} label="Entries" value={p.byHead[view].reduce((s, h) => s + h.count, 0)} color="#334155" />
          </div>
          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className={card}><h4 className="mb-2 text-[13px] font-semibold">By account head</h4>
              {p.byHead[view].length ? <ChartBox id={`${view}Heads`} config={doughnut(p.byHead[view])} register={register} /> : <p className="py-10 text-center text-[13px] text-slate-400">Nothing in this period.</p>}</div>
            <div className={card}><h4 className="mb-2 text-[13px] font-semibold">Month by month, {fyLabel(data.monthly.fy)}</h4><ChartBox id={`${view}Months`} config={cTypeMonths(view)} register={register} /></div>
          </div>
          <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_2fr]">
            <div className={card}><HeadTable type={view} rows={p.byHead[view]} /></div>
            <div className={card}><h4 className="mb-2 text-[13px] font-semibold">Entries</h4><Entries rows={p.entries.filter((e) => e.type === view)} /></div>
          </div>
        </>)}

        {/* Month by month */}
        {view === "monthly" && (<>
          <h3 className="mb-2 text-[15px] font-semibold">Month by month · {fyLabel(data.monthly.fy)}</h3>
          <div className={`${card} mb-4`}><ChartBox id="monthly" config={cMonthly} height={320} register={register} /></div>
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[11px] uppercase text-slate-500"><th className="py-1.5">Month</th><th className="py-1.5 text-right">Revenue</th><th className="py-1.5 text-right">Investment</th><th className="py-1.5 text-right">Expenses</th><th className="py-1.5 text-right">Net</th><th className="py-1.5 text-right">Expenses vs last month</th></tr></thead>
              <tbody>
                {months.map((m, i) => { const prev = months[i - 1]; const d = prev ? pct(m.expense, prev.expense) : null; return (
                  <tr key={m.key} className="border-t border-slate-100 dark:border-[#1F2533]">
                    <td className="py-1.5">{monthName(m.key)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.revenue }}>{inr(m.revenue)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.investment }}>{inr(m.investment)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.expense }}>{inr(m.expense)}</td>
                    <td className="py-1.5 text-right font-semibold" style={{ color: m.net >= 0 ? COLORS.revenue : COLORS.expense }}>{inr(m.net)}</td>
                    <td className="py-1.5 text-right text-slate-500">{d == null ? "—" : `${d > 0 ? "+" : ""}${d}%`}</td>
                  </tr>); })}
                <tr className="border-t-2 border-slate-300 font-bold dark:border-[#2A3040]"><td className="py-1.5">Total</td>
                  {["revenue", "investment", "expense", "net"].map((k) => <td key={k} className="py-1.5 text-right">{inr(months.reduce((s, m) => s + m[k], 0))}</td>)}<td /></tr>
              </tbody>
            </table>
          </div>
        </>)}

        {/* Year by year */}
        {view === "yearly" && (<>
          <h3 className="mb-2 text-[15px] font-semibold">Year by year</h3>
          <div className={`${card} mb-4`}><ChartBox id="yearly" config={cYearly} height={320} register={register} /></div>
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[11px] uppercase text-slate-500"><th className="py-1.5">Financial year</th><th className="py-1.5 text-right">Revenue</th><th className="py-1.5 text-right">Investment</th><th className="py-1.5 text-right">Expenses</th><th className="py-1.5 text-right">Net</th><th className="py-1.5 text-right">Revenue vs last year</th><th className="py-1.5 text-right">Expenses vs last year</th></tr></thead>
              <tbody>
                {yearly.length === 0 && <tr><td colSpan={7} className="py-3 text-slate-400">No data yet.</td></tr>}
                {yearly.map((y, i) => { const prev = yearly[i - 1]; const d = (a, b) => { const v = prev ? pct(a, b) : null; return v == null ? "—" : `${v > 0 ? "+" : ""}${v}%`; }; return (
                  <tr key={y.key} className="border-t border-slate-100 dark:border-[#1F2533]">
                    <td className="py-1.5">{fyLabel(y.key)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.revenue }}>{inr(y.revenue)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.investment }}>{inr(y.investment)}</td>
                    <td className="py-1.5 text-right" style={{ color: COLORS.expense }}>{inr(y.expense)}</td>
                    <td className="py-1.5 text-right font-semibold" style={{ color: y.net >= 0 ? COLORS.revenue : COLORS.expense }}>{inr(y.net)}</td>
                    <td className="py-1.5 text-right text-slate-500">{d(y.revenue, prev?.revenue)}</td>
                    <td className="py-1.5 text-right text-slate-500">{d(y.expense, prev?.expense)}</td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        </>)}
        {data.lastSyncAt && <p className="mt-3 text-[11.5px] text-slate-400">Sheet last synced {new Date(data.lastSyncAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.</p>}
      </>)}

      {headsOpen && <HeadsEditor onClose={() => setHeadsOpen(false)} onChanged={load} />}
    </div>
  );
}
