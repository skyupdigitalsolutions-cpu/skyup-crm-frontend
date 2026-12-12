// src/finance/SheetSyncPanel.jsx — Payment vouchers → Google Sheet (live sync).
// Connect a sheet, say which column is which voucher field, set the
// conditions a row must meet, check what would happen, and turn live sync on.
// One row = one voucher. Vouchers stay editable here; a dashboard edit wins.
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { X, Loader2, Copy, Plus, Trash2, RefreshCw, CheckCircle2, AlertTriangle, Zap, FileSpreadsheet as SheetIcon } from "lucide-react";
import { getVoucherSheet, saveVoucherSheet, previewVoucherSheet, syncVoucherSheet } from "./hrApi";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:text-slate-200 dark:hover:bg-[#1A2030]";
const lbl = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const errMsg = (e, f) => e?.response?.data?.message || f;
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const ago = (d) => { if (!d) return "never"; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

const FIELDS = [
  ["key", "Row ID", "A column with a unique ID per row (entry no., voucher no.). Recommended: without it rows are matched by row number, so inserting or sorting rows mixes them up."],
  ["date", "Date", "Empty → today."],
  ["head", "Debit account head", "Or set a default below."],
<<<<<<< HEAD
  ["amount", "Debit (amount paid) *", "Only rows with a debit become vouchers."],
  ["credit", "Credit (amount received)", "For the revenue / investment reports. Never a voucher."],
=======
  ["amount", "Amount *", ""],
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
  ["tdsPercent", "TDS %", ""],
  ["paymentMode", "Paid by", "Cash / cheque / UPI, NEFT, card… are recognised."],
  ["paymentRef", "Cheque no. / reference", ""],
  ["paidTo", "Paid to", "For your records (not printed)."],
<<<<<<< HEAD
  ["bank", "Bank", "For the reports."],
  ["balance", "Closing balance", "Gives the opening / closing balance in the reports."],
=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
];
const OPS = [
  ["eq", "is"], ["ne", "is not"], ["contains", "contains"], ["not_contains", "doesn't contain"],
  ["in", "is one of (a, b, c)"], ["not_empty", "is filled"], ["empty", "is empty"],
  ["gt", "greater / after"], ["gte", "at least / on or after"], ["lt", "less / before"], ["lte", "at most / on or before"],
];
const NO_VALUE = ["empty", "not_empty"];
const blank = {
  sheetUrl: "", tab: "", headerRow: 1,
<<<<<<< HEAD
  mapping: { key: "", date: "", head: "", details: [], amount: "", credit: "", tdsPercent: "", paymentMode: "", paymentRef: "", paidTo: "", bank: "", balance: "" },
=======
  mapping: { key: "", date: "", head: "", details: [], amount: "", tdsPercent: "", paymentMode: "", paymentRef: "", paidTo: "" },
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
  defaults: { head: "", paymentMode: "cash", tdsPercent: 0 },
  dateOrder: "DMY", conditions: [], matchAll: true, enabled: false, intervalMin: 2,
};

function Section({ n, title, children, right }) {
  return (
    <section className="rounded-xl border border-slate-200 p-4 dark:border-[#1F2533]">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-[12px] font-bold text-white">{n}</span>
        <h4 className="text-[14px] font-semibold">{title}</h4>
        <div className="ml-auto">{right}</div>
      </div>
      {children}
    </section>
  );
}

export default function SheetSyncPanel({ onClose, onSynced }) {
  const [info, setInfo] = useState(null);        // { serviceEmail, hook, review, config }
  const [f, setF] = useState(blank);
  const [sheet, setSheet] = useState(null);      // preview: { title, tabs, tab, headers, rows, totalRows, dryRun }
  const [busy, setBusy] = useState("");
  const [showHook, setShowHook] = useState(false);
  const headers = sheet?.headers || [];

  useEffect(() => {
    getVoucherSheet().then((d) => {
      setInfo(d);
      if (d.config) {
        const c = d.config;
        setF({ ...blank, ...c, mapping: { ...blank.mapping, ...(c.mapping || {}) }, defaults: { ...blank.defaults, ...(c.defaults || {}) }, conditions: c.conditions || [] });
        if (c.spreadsheetId) open({ ...c });
      }
    }).catch((e) => toast.error(errMsg(e, "Could not load the Google Sheet settings.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const setMap = (k, v) => setF((p) => ({ ...p, mapping: { ...p.mapping, [k]: v } }));
  const setDef = (k, v) => setF((p) => ({ ...p, defaults: { ...p.defaults, [k]: v } }));
  const setCond = (i, patch) => setF((p) => ({ ...p, conditions: p.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const body = (extra = {}) => ({ sheetUrl: f.sheetUrl, tab: f.tab, headerRow: f.headerRow, mapping: f.mapping, defaults: f.defaults, dateOrder: f.dateOrder, conditions: f.conditions, matchAll: f.matchAll, ...extra });

  async function open(cfg = f) {
    if (!String(cfg.sheetUrl || "").trim()) { toast.error("Paste the Google Sheet link first."); return; }
    setBusy("open");
    try {
      const d = await previewVoucherSheet({ sheetUrl: cfg.sheetUrl, tab: cfg.tab, headerRow: cfg.headerRow, mapping: cfg.mapping, defaults: cfg.defaults, dateOrder: cfg.dateOrder, conditions: cfg.conditions, matchAll: cfg.matchAll });
      setSheet(d);
      setF((p) => ({ ...p, tab: d.tab }));
    } catch (e) { setSheet(null); toast.error(errMsg(e, "Could not open the sheet.")); }
    finally { setBusy(""); }
  }
  async function check() {
    setBusy("check");
    try { setSheet(await previewVoucherSheet(body())); }
    catch (e) { toast.error(errMsg(e, "Could not read the sheet.")); }
    finally { setBusy(""); }
  }
  async function save(extra = {}) {
    setBusy("save");
    try {
      const d = await saveVoucherSheet(body({ enabled: f.enabled, intervalMin: f.intervalMin, ...extra }));
      setInfo((p) => ({ ...p, config: d.config, hook: d.hook }));
      toast.success(d.config.enabled ? "Saved. Live sync is on." : "Saved.");
      return true;
    } catch (e) {
      if (e?.response?.status === 409 && e.response.data?.needsConfirm) {
        if (window.confirm(`${e.response.data.message}\n\nChange the ID column anyway?`)) return save({ ...extra, confirmKeyChange: true });
        return false;
      }
      toast.error(errMsg(e, "Could not save."));
      return false;
    } finally { setBusy(""); }
  }
  async function syncNow() {
    if (!(await save())) return;
    setBusy("sync");
    try {
      const d = await syncVoucherSheet();
      const r = d.result;
      toast.success(`Synced: ${r.created} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} row problem(s)` : ""}`);
      setInfo((p) => ({ ...p, review: d.review, config: { ...p.config, lastSyncAt: new Date().toISOString(), lastResult: r, lastError: "" } }));
      onSynced?.();
    } catch (e) { toast.error(errMsg(e, "Sync failed.")); }
    finally { setBusy(""); }
  }

  const dr = sheet?.dryRun;
  const cfg = info?.config;
  const script = info?.hook ? `// Skyup CRM: send this sheet's changes to the finance dashboard instantly
function notifyCrm() {
  UrlFetchApp.fetch("${info.hook.url}", {
    method: "post", muteHttpExceptions: true,
    headers: { "x-sheet-secret": "${info.hook.secret}" }
  });
}
// Run this once (▶ Run → setup), then allow access
function setup() {
  var ss = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("notifyCrm").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("notifyCrm").forSpreadsheet(ss).onChange().create();
}` : "";
  const copy = (t, what) => navigator.clipboard?.writeText(t).then(() => toast.success(`${what} copied`)).catch(() => toast.error("Couldn't copy — select and copy it by hand."));
  const headerOpts = useMemo(() => [<option key="" value="">— Not in sheet —</option>, ...headers.map((h) => <option key={h} value={h}>{h}</option>)], [headers]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl dark:bg-[#0F141E] dark:text-slate-100">
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-t-2xl border-b border-slate-200 bg-white px-5 py-4 dark:border-[#1F2533] dark:bg-[#0F141E]">
          <SheetIcon className="h-5 w-5 text-emerald-600" />
          <h3 className="text-[15px] font-semibold">Google Sheet → payment vouchers</h3>
          {cfg?.enabled ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">Live · synced {ago(cfg.lastSyncAt)}</span>
            : cfg ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Live sync off</span> : null}
          <button onClick={onClose} className="ml-auto rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>

        {!info ? <div className="py-16 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-emerald-600" /></div> : (
          <div className="space-y-4 p-5">
            {cfg?.lastError && <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-700 dark:bg-red-900/20 dark:text-red-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Last sync failed: {cfg.lastError}</p>}

            <Section n={1} title="Connect the sheet">
              {info.serviceEmail ? (
                <div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200">
                  In Google Sheets click <b>Share</b> and add this email as <b>Viewer</b>. The sheet stays private: only the finance dashboard reads it.
                  <div className="mt-1.5 flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-[12px] dark:bg-[#141925]">{info.serviceEmail}</code>
                    <button className={btnGhost} onClick={() => copy(info.serviceEmail, "Email")}><Copy className="h-3.5 w-3.5" />Copy</button>
                  </div>
                </div>
              ) : (
                <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  The server isn't set up for Google Sheets yet: a Google service-account key has to be added to the backend's .env as GOOGLE_SHEETS_CREDENTIALS (one-time, by whoever manages the server).
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <div><label className={lbl}>Google Sheet link</label>
                  <input className={inputCls} value={f.sheetUrl} onChange={(e) => set("sheetUrl", e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" /></div>
                <div className="flex items-end"><button className={btnPrimary} disabled={busy === "open" || !info.serviceEmail} onClick={() => open()}>{busy === "open" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{sheet ? "Reload" : "Open sheet"}</button></div>
              </div>
              {sheet && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2"><label className={lbl}>Tab in “{sheet.title}”</label>
                    <select className={inputCls} value={f.tab} onChange={(e) => { const tab = e.target.value; setF((p) => ({ ...p, tab })); open({ ...f, tab }); }}>
                      {sheet.tabs.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select></div>
                  <div><label className={lbl}>Headings are in row</label>
                    <input type="number" min="1" max="50" className={inputCls} value={f.headerRow} onChange={(e) => set("headerRow", e.target.value)} onBlur={() => open()} /></div>
                  <p className="text-[12px] text-slate-500 sm:col-span-3">{sheet.totalRows} filled row{sheet.totalRows === 1 ? "" : "s"} · columns: {headers.join(", ") || "—"}</p>
                </div>
              )}
            </Section>

            {sheet && (<>
              <Section n={2} title="Which column is which">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {FIELDS.map(([k, label, hint]) => (
                    <div key={k}><label className={lbl}>{label}</label>
                      <select className={inputCls} value={f.mapping[k] || ""} onChange={(e) => setMap(k, e.target.value)}>{headerOpts}</select>
                      {hint && <p className="mt-1 text-[11px] text-slate-400">{hint}</p>}
                    </div>
                  ))}
                  <div className="sm:col-span-2"><label className={lbl}>Details of expenditure (one or two columns)</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[0, 1].map((i) => (
                        <select key={i} className={inputCls} value={f.mapping.details[i] || ""} onChange={(e) => { const d = [...f.mapping.details]; d[i] = e.target.value; setMap("details", d.filter(Boolean)); }}>{headerOpts}</select>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">Empty → the account head is used as the details.</p>
                  </div>
                  <div><label className={lbl}>Dates in the sheet are written as</label>
                    <select className={inputCls} value={f.dateOrder} onChange={(e) => set("dateOrder", e.target.value)}>
                      <option value="DMY">Day / month / year (09/12/2026)</option><option value="MDY">Month / day / year (12/09/2026)</option><option value="YMD">Year-month-day (2026-12-09)</option>
                    </select></div>
                  <div><label className={lbl}>Default account head</label>
                    <input className={inputCls} value={f.defaults.head} onChange={(e) => setDef("head", e.target.value)} placeholder="Used when the cell is empty" /></div>
                  <div><label className={lbl}>Default paid by</label>
                    <select className={inputCls} value={f.defaults.paymentMode} onChange={(e) => setDef("paymentMode", e.target.value)}>
                      <option value="cash">Cash</option><option value="cheque">Cheque</option><option value="online">Online payment</option>
                    </select></div>
                  <div><label className={lbl}>Default TDS %</label>
                    <input type="number" min="0" max="100" className={inputCls} value={f.defaults.tdsPercent} onChange={(e) => setDef("tdsPercent", e.target.value)} /></div>
                </div>
              </Section>

<<<<<<< HEAD
              <Section n={3} title="Conditions: which debit rows become vouchers" right={f.conditions.length > 1 && (
                <select className={`${inputCls.replace("w-full", "w-auto")} py-1`} value={f.matchAll ? "all" : "any"} onChange={(e) => set("matchAll", e.target.value === "all")}>
                  <option value="all">Row meets ALL conditions</option><option value="any">Row meets ANY condition</option>
                </select>)}>
                {f.conditions.length === 0 && <p className="mb-2 text-[12.5px] text-slate-500">No conditions: every row with a debit becomes a voucher.</p>}
                <p className="mb-2 text-[11.5px] text-slate-400">Conditions only decide the vouchers. The reports always use every row with a debit or credit.</p>
=======
              <Section n={3} title="Conditions: which rows become vouchers" right={f.conditions.length > 1 && (
                <select className={`${inputCls.replace("w-full", "w-auto")} py-1`} value={f.matchAll ? "all" : "any"} onChange={(e) => set("matchAll", e.target.value === "all")}>
                  <option value="all">Row meets ALL conditions</option><option value="any">Row meets ANY condition</option>
                </select>)}>
                {f.conditions.length === 0 && <p className="mb-2 text-[12.5px] text-slate-500">No conditions: every filled row becomes a voucher.</p>}
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
                <div className="space-y-2">
                  {f.conditions.map((c, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                      <select className={inputCls} value={c.column} onChange={(e) => setCond(i, { column: e.target.value })}>{headers.map((h) => <option key={h} value={h}>{h}</option>)}</select>
                      <select className={inputCls} value={c.op} onChange={(e) => setCond(i, { op: e.target.value })}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                      {NO_VALUE.includes(c.op) ? <div /> : <input className={inputCls} value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} placeholder={c.op === "in" ? "Approved, Paid" : "value"} />}
                      <button className="rounded-lg p-2 hover:bg-red-50 dark:hover:bg-[#2D0A0A]" title="Remove" onClick={() => set("conditions", f.conditions.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4 text-red-600" /></button>
                    </div>
                  ))}
                </div>
                <button className={`${btnGhost} mt-2`} disabled={!headers.length} onClick={() => set("conditions", [...f.conditions, { column: headers.find((h) => /status|approved/i.test(h)) || headers[0], op: "eq", value: "" }])}><Plus className="h-4 w-4" />Add condition</button>
                <p className="mt-2 text-[11px] text-slate-400">Text is compared without caring about capitals. “greater / before / after” work for amounts and dates.</p>
              </Section>

              <Section n={4} title="Check before turning on" right={<button className={btnGhost} disabled={busy === "check" || !f.mapping.amount} onClick={check}>{busy === "check" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Check</button>}>
                {!f.mapping.amount ? <p className="text-[12.5px] text-slate-500">Choose the Amount column, then click Check.</p>
                  : !dr ? <p className="text-[12.5px] text-slate-500">Click Check to see what a sync would do. Nothing is saved.</p> : (
                  <div className="text-[12.5px]">
<<<<<<< HEAD
                    <p className="mb-2"><b>{dr.rows}</b> filled rows · <b>{dr.matched}</b> debit rows meet the conditions → vouchers: <b className="text-emerald-700 dark:text-emerald-400">{dr.created} new</b>, {dr.updated} updated, {dr.unchanged} unchanged{dr.held ? `, ${dr.held} edited here (kept)` : ""}{dr.missing ? `, ${dr.missing} not in sheet any more` : ""}</p>
                    {dr.ledger && <p className="mb-2 text-slate-600 dark:text-slate-300">Reports: <b>{dr.ledger.rows}</b> entries · credits <b className="text-emerald-700 dark:text-emerald-400">{inr(dr.ledger.credits)}</b> · debits <b className="text-red-600">{inr(dr.ledger.debits)}</b></p>}
=======
                    <p className="mb-2"><b>{dr.rows}</b> filled rows · <b>{dr.matched}</b> meet the conditions → <b className="text-emerald-700 dark:text-emerald-400">{dr.created} new</b>, {dr.updated} updated, {dr.unchanged} unchanged{dr.held ? `, ${dr.held} edited here (kept)` : ""}{dr.missing ? `, ${dr.missing} not in sheet any more` : ""}</p>
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
                    {dr.errors.length > 0 && (
                      <div className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                        <b>{dr.errors.length} row{dr.errors.length === 1 ? "" : "s"} can't be read and will be skipped:</b>
                        <ul className="mt-1 list-disc pl-5">{dr.errors.slice(0, 8).map((e) => <li key={e.row + e.message}>Row {e.row}: {e.message}</li>)}</ul>
                      </div>
                    )}
                    {dr.sample?.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#1F2533]">
                        <table className="w-full text-[12px]">
                          <thead className="bg-slate-50 text-left text-[10.5px] uppercase text-slate-500 dark:bg-[#141925]"><tr><th className="px-2 py-1.5">Row</th><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Head</th><th className="px-2 py-1.5">Details</th><th className="px-2 py-1.5">Paid by</th><th className="px-2 py-1.5 text-right">Amount</th></tr></thead>
                          <tbody>{dr.sample.map((s) => <tr key={s.row} className="border-t border-slate-100 dark:border-[#1F2533]"><td className="px-2 py-1.5">{s.row}</td><td className="px-2 py-1.5">{fmtDay(s.date)}</td><td className="px-2 py-1.5">{s.head}</td><td className="max-w-[200px] truncate px-2 py-1.5">{s.details}</td><td className="px-2 py-1.5 capitalize">{s.mode}</td><td className="px-2 py-1.5 text-right">{inr(s.amount)}</td></tr>)}</tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </Section>

              <Section n={5} title="Live sync">
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={!!f.enabled} onChange={(e) => set("enabled", e.target.checked)} />
                  <span className="text-[13px]"><b>Keep vouchers in sync with the sheet</b>
                    <span className="block text-[12px] text-slate-500">New rows become vouchers and changed rows update them. If a voucher was edited here, your edit is kept and the sheet change waits for you. Removed rows are flagged for you to cancel or keep.</span></span>
                </label>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
                  <span>Check the sheet every</span>
                  <select className={`${inputCls.replace("w-full", "w-auto")} py-1`} value={f.intervalMin} onChange={(e) => set("intervalMin", Number(e.target.value))}>
                    {[1, 2, 5, 10, 15, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
                  </select>
                </div>
                <div className="mt-3 rounded-lg border border-slate-200 dark:border-[#1F2533]">
                  <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium" onClick={() => setShowHook((x) => !x)}>
                    <Zap className="h-4 w-4 text-amber-500" />Instant: update within seconds of every edit (optional){!info.hook && <span className="text-[11px] text-slate-400">· save first</span>}
                  </button>
                  {showHook && info.hook && (
                    <div className="border-t border-slate-200 px-3 py-3 text-[12.5px] dark:border-[#1F2533]">
                      <ol className="mb-2 list-decimal space-y-0.5 pl-5">
                        <li>In the sheet: <b>Extensions → Apps Script</b>.</li>
                        <li>Replace everything there with the code below and save.</li>
                        <li>Pick <b>setup</b> at the top, click <b>▶ Run</b> and allow access (once).</li>
                      </ol>
                      <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 text-[11.5px] leading-relaxed text-slate-100">{script}</pre>
                      <button className={`${btnGhost} mt-2`} onClick={() => copy(script, "Code")}><Copy className="h-3.5 w-3.5" />Copy code</button>
                      <p className="mt-2 text-[11px] text-slate-400">The code holds a secret key: share it only with people who edit this sheet.</p>
                    </div>
                  )}
                </div>
              </Section>
            </>)}

            {cfg?.lastResult && (
              <p className="flex items-center gap-1.5 text-[12px] text-slate-500"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Last sync {ago(cfg.lastSyncAt)}: {cfg.lastResult.created} new, {cfg.lastResult.updated} updated{cfg.lastResult.errors?.length ? `, ${cfg.lastResult.errors.length} row problem(s)` : ""}
                {(info.review?.missing || info.review?.changed) ? ` · ${info.review.missing + info.review.changed} voucher(s) need a decision` : ""}
              </p>
            )}
          </div>
        )}

        {info && (
          <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 rounded-b-2xl border-t border-slate-200 bg-white px-5 py-3 dark:border-[#1F2533] dark:bg-[#0F141E]">
            <button className={btnGhost} onClick={onClose}>Close</button>
            <button className={btnGhost} disabled={!!busy || !sheet} onClick={() => save()}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save</button>
            <button className={btnPrimary} disabled={!!busy || !sheet || !f.mapping.amount} onClick={syncNow}>{busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Save &amp; sync now</button>
          </div>
        )}
      </div>
    </div>
  );
}
