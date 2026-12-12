// src/finance/SheetSyncPanel.jsx — Payment vouchers ← Excel file (live).
// The Excel file comes from a macro inside it (sent every time it's saved)
// or is uploaded here. Say which column is which voucher field, set the
// conditions a row must meet, check what would happen, and turn live sync on.
// One row = one voucher. Vouchers stay editable here; a dashboard edit wins.
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { X, Loader2, Plus, Trash2, RefreshCw, CheckCircle2, AlertTriangle, Upload, Copy, Zap, KeyRound, FileSpreadsheet as SheetIcon } from "lucide-react";
import { getVoucherSheet, saveVoucherSheet, previewVoucherSheet, syncVoucherSheet, uploadVoucherExcel, getExcelMacro, resetExcelKey } from "./hrApi";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:text-slate-200 dark:hover:bg-[#1A2030]";
const lbl = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const errMsg = (e, f) => e?.response?.data?.message || f;
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const ago = (d) => { if (!d) return "never"; const m = Math.round((Date.now() - new Date(d)) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");

const FIELDS = [
  ["key", "Row ID", "A column with a unique ID per row (entry no., voucher no.). Recommended: without it rows are matched by row number, so inserting or sorting rows mixes them up."],
  ["date", "Date", "Empty → today."],
  ["head", "Debit account head", "Or set a default below."],
  ["amount", "Debit (amount paid) *", "Only rows with a debit become vouchers."],
  ["credit", "Credit (amount received)", "For the revenue / investment reports. Never a voucher."],
  ["tdsPercent", "TDS %", ""],
  ["paymentMode", "Paid by", "Cash / cheque / UPI, NEFT, card… are recognised."],
  ["paymentRef", "Cheque no. / reference", ""],
  ["paidTo", "Paid to", "For your records (not printed)."],
  ["bank", "Bank", "For the reports."],
  ["balance", "Closing balance", "Gives the opening / closing balance in the reports."],
];
const OPS = [
  ["eq", "is"], ["ne", "is not"], ["contains", "contains"], ["not_contains", "doesn't contain"],
  ["in", "is one of (a, b, c)"], ["not_empty", "is filled"], ["empty", "is empty"],
  ["gt", "greater / after"], ["gte", "at least / on or after"], ["lt", "less / before"], ["lte", "at most / on or before"],
];
const NO_VALUE = ["empty", "not_empty"];
const blank = {
  tab: "", headerRow: 1,
  mapping: { key: "", date: "", head: "", details: [], amount: "", credit: "", tdsPercent: "", paymentMode: "", paymentRef: "", paidTo: "", bank: "", balance: "" },
  defaults: { head: "", paymentMode: "cash", tdsPercent: 0 },
  dateOrder: "DMY", conditions: [], matchAll: true, enabled: false,
};

// Fill the column settings from the sheet's own headings (DATE, DEBIT,
// HEAD OF ACCOUNT, Transaction ID's…). Each heading is used once; the person
// can still change any of them.
const norm = (h) => String(h || "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
const GUESS = [
  ["amount",      [/^debit\b/, /^dr\b/, /withdraw/, /amount paid/, /^paid amount/, /^payment amount/, /debit/]],
  ["credit",      [/^credit\b/, /^cr\b/, /deposit/, /amount received/, /^received/, /credit/]],
  ["balance",     [/closing balance/, /^balance/, /balance/]],
  ["date",        [/^date$/, /^(txn|transaction|value|payment|voucher) date/, /^dt$/, /\bdate\b/]],
  ["head",        [/head of account/, /account head/, /^head\b/, /ledger/, /^account$/, /expense head/, /category/]],
  ["details",     [/descr/, /narration/, /^details?\b/, /particular/, /purpose/, /remark/]],
  ["paymentRef",  [/transaction id/, /^txn id/, /\butr\b/, /cheque no/, /chq no/, /reference/, /\bref\b/]],
  ["paymentMode", [/mode of payment/, /payment mode/, /^mode\b/, /paid by/, /payment method/, /payment type/]],
  ["bank",        [/^bank\b/, /bank name/]],
  ["paidTo",      [/paid to/, /payee/, /vendor/, /beneficiary/, /^party/, /supplier/]],
  ["tdsPercent",  [/^tds\b/]],
  ["key",         [/^(sl|s|sr|serial)( no| number)?$/, /^(sl|s|sr) no\b/, /^entry no/, /^voucher no/, /^id$/]],
];
function guessColumns(headers) {
  const left = new Map(headers.map((h) => [h, norm(h)]));
  const mapping = { ...blank.mapping, details: [] };
  for (const [field, tests] of GUESS) {
    let hit = null;
    for (const re of tests) { for (const [h, n] of left) if (re.test(n)) { hit = h; break; } if (hit) break; }
    if (!hit) continue;
    left.delete(hit);
    if (field === "details") mapping.details = [hit]; else mapping[field] = hit;
  }
  // A "CREATE" / "Make voucher" column → only rows marked yes become vouchers
  const flag = headers.find((h) => /^(create|create voucher|make voucher|voucher)\??$/.test(norm(h)));
  return { mapping, conditions: flag ? [{ column: flag, op: "eq", value: "yes" }] : [] };
}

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
  const [info, setInfo] = useState(null);        // { config, file, pc, review }
  const [f, setF] = useState(blank);
  const [sheet, setSheet] = useState(null);      // preview: { title, tabs, tab, headers, rows, totalRows, dryRun }
  const [busy, setBusy] = useState("");
  const fileRef = useRef(null);
  const [macro, setMacro] = useState("");
  const [showMacro, setShowMacro] = useState(false);
  const headers = sheet?.headers || [];

  useEffect(() => {
    getVoucherSheet().then((d) => {
      setInfo(d);
      const c = d.config || {};
      const start = { ...blank, ...c, mapping: { ...blank.mapping, ...(c.mapping || {}) }, defaults: { ...blank.defaults, ...(c.defaults || {}) }, conditions: c.conditions || [] };
      setF(start);
      if (d.file) open(start, true);
    }).catch((e) => toast.error(errMsg(e, "Could not load the Excel settings.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // While open, see when a new copy arrives from the PC
  useEffect(() => {
    const t = setInterval(() => { getVoucherSheet().then((d) => setInfo((p) => ({ ...p, file: d.file, pc: d.pc, review: d.review, config: p?.config ? { ...p.config, lastSyncAt: d.config?.lastSyncAt, lastResult: d.config?.lastResult, lastError: d.config?.lastError } : d.config }))).catch(() => {}); }, 30000);
    return () => clearInterval(t);
  }, []);

  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const setMap = (k, v) => setF((p) => ({ ...p, mapping: { ...p.mapping, [k]: v } }));
  const setDef = (k, v) => setF((p) => ({ ...p, defaults: { ...p.defaults, [k]: v } }));
  const setCond = (i, patch) => setF((p) => ({ ...p, conditions: p.conditions.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const body = (extra = {}) => ({ tab: f.tab, headerRow: f.headerRow, mapping: f.mapping, defaults: f.defaults, dateOrder: f.dateOrder, conditions: f.conditions, matchAll: f.matchAll, ...extra });

  async function open(cfg = f, quiet = false) {
    setBusy("open");
    try {
      const d = await previewVoucherSheet({ tab: cfg.tab, headerRow: cfg.headerRow, mapping: cfg.mapping, defaults: cfg.defaults, dateOrder: cfg.dateOrder, conditions: cfg.conditions, matchAll: cfg.matchAll });
      setSheet(d);
      setF((p) => ({ ...p, tab: d.tab }));
      // Nothing chosen yet → fill the columns from the headings, then check
      if (!cfg.mapping?.amount && (d.headers || []).length) {
        const g = guessColumns(d.headers);
        if (g.mapping.amount) {
          const next = { ...cfg, tab: d.tab, mapping: g.mapping, conditions: cfg.conditions?.length ? cfg.conditions : g.conditions };
          setF((p) => ({ ...p, ...next }));
          setSheet(await previewVoucherSheet({ tab: next.tab, headerRow: next.headerRow, mapping: next.mapping, defaults: next.defaults, dateOrder: next.dateOrder, conditions: next.conditions, matchAll: next.matchAll }));
          toast.success("Columns filled in from your headings. Check them, then Save.");
        }
      }
    } catch (e) { setSheet(null); if (!quiet) toast.error(errMsg(e, "Could not read the Excel file.")); }
    finally { setBusy(""); }
  }
  async function upload(file) {
    if (!file) return;
    if (!/\.(xlsx|xlsm)$/i.test(file.name)) { toast.error(/\.xls$/i.test(file.name) ? "This is an old .xls file. In Excel use File → Save As → Excel Workbook (.xlsx)." : "Choose an Excel .xlsx file."); return; }
    setBusy("upload");
    try {
      const d = await uploadVoucherExcel(file);
      setInfo((p) => ({ ...p, file: d.file, ...(d.review ? { review: d.review } : {}) }));
      if (d.live && d.result) { toast.success(`Uploaded and synced: ${d.result.created} new, ${d.result.updated} updated`); onSynced?.(); }
      else if (d.error) toast.error(`Uploaded, but the sync failed: ${d.error}`);
      else toast.success("Excel file uploaded.");
      await open(f);
    } catch (e) { toast.error(errMsg(e, "Could not upload the Excel file.")); }
    finally { setBusy(""); if (fileRef.current) fileRef.current.value = ""; }
  }
  async function openMacro() {
    if (showMacro) { setShowMacro(false); return; }
    setBusy("macro");
    try { setMacro((await getExcelMacro()).content); setShowMacro(true); }
    catch (e) { toast.error(errMsg(e, "Could not load the macro.")); }
    finally { setBusy(""); }
  }
  const copyMacro = () => navigator.clipboard?.writeText(macro).then(() => toast.success("Macro copied")).catch(() => toast.error("Couldn't copy: select the code and copy it by hand."));
  async function resetKey() {
    if (!window.confirm("Make a new key? The macro already in your Excel file stops working until you paste the new one in its place.")) return;
    try { await resetExcelKey(); setShowMacro(false); setMacro(""); toast.success("New key made. Copy the macro again and replace the old one in Excel."); }
    catch (e) { toast.error(errMsg(e, "Could not reset the key.")); }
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
      const d = await saveVoucherSheet(body({ enabled: f.enabled, ...extra }));
      setInfo((p) => ({ ...p, config: d.config, pc: d.pc || p.pc }));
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
  const headerOpts = useMemo(() => [<option key="" value="">— Not in the file —</option>, ...headers.map((h) => <option key={h} value={h}>{h}</option>)], [headers]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl dark:bg-[#0F141E] dark:text-slate-100">
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-t-2xl border-b border-slate-200 bg-white px-5 py-4 dark:border-[#1F2533] dark:bg-[#0F141E]">
          <SheetIcon className="h-5 w-5 text-emerald-600" />
          <h3 className="text-[15px] font-semibold">Excel file → payment vouchers</h3>
          {cfg?.enabled ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">Live · synced {ago(cfg.lastSyncAt)}</span>
            : cfg ? <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Live sync off</span> : null}
          <button onClick={onClose} className="ml-auto rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>

        {!info ? <div className="py-16 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-emerald-600" /></div> : (
          <div className="space-y-4 p-5">
            {cfg?.lastError && <p className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] text-red-700 dark:bg-red-900/20 dark:text-red-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Last sync failed: {cfg.lastError}</p>}

            <Section n={1} title="Your Excel file">
              <input ref={fileRef} type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
              {info.file ? (
                <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200">
                  <SheetIcon className="h-5 w-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{info.file.fileName}</div>
                    <div className="text-[11.5px] opacity-80">
                      {info.file.via === "pc" ? `Sent from Excel when saved${info.pc?.name ? ` on ${info.pc.name}` : ""}` : `Uploaded${info.file.byName ? ` by ${info.file.byName}` : ""}`} {ago(info.file.receivedAt)}
                      {info.file.fileModifiedAt ? ` · saved in Excel ${when(info.file.fileModifiedAt)}` : ""}
                    </div>
                  </div>
                  <button className={btnGhost} disabled={busy === "upload"} onClick={() => fileRef.current?.click()}>{busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Upload a newer copy</button>
                </div>
              ) : (
                <div className="mb-3 rounded-lg border-2 border-dashed border-slate-300 px-4 py-6 text-center dark:border-[#2A3040]"
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files?.[0]); }}>
                  <SheetIcon className="mx-auto mb-2 h-7 w-7 text-emerald-600" />
                  <p className="text-[13px] font-medium">Drop your Excel file here, or</p>
                  <button className={`${btnPrimary} mt-2`} disabled={busy === "upload"} onClick={() => fileRef.current?.click()}>{busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Choose Excel file</button>
                  <p className="mt-2 text-[11.5px] text-slate-500">.xlsx / .xlsm · or add the macro below and it arrives by itself every time you save</p>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 dark:border-[#1F2533]">
                <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <Zap className="h-4 w-4 text-amber-500" />
                  <span className="text-[13px] font-medium">Live from Excel: send on every save</span>
                  {info.pc?.lastSeen
                    ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">Last sent {ago(info.pc.lastSeen)}{info.pc.name ? ` from ${info.pc.name}` : ""}</span>
                    : <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Not set up</span>}
                  <button className={`${btnGhost} ml-auto`} disabled={busy === "macro"} onClick={openMacro}>{busy === "macro" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}{showMacro ? "Hide macro" : "Set up"}</button>
                </div>
                {showMacro && (
                  <div className="border-t border-slate-200 px-3 py-3 text-[12.5px] text-slate-600 dark:border-[#1F2533] dark:text-slate-300">
                    <p className="mb-2">A small macro inside your Excel file sends it here every time you press <b>Save</b>. Nothing to install, and no Google or Microsoft account needed. Works in Excel 2013 or newer on Windows.</p>
                    <ol className="list-decimal space-y-1 pl-5">
                      <li>Open your Excel file. <b>File → Save As</b>, choose <b>Excel Macro-Enabled Workbook (*.xlsm)</b> and save. From now on use this .xlsm file.</li>
                      <li>Press <b>Alt + F11</b>. On the left, double-click <b>ThisWorkbook</b> (under your file's name).</li>
                      <li>Click <b>Copy macro</b> below. In the white code area press <b>Ctrl + A</b>, then <b>Ctrl + V</b>, so the whole macro replaces anything already there. Then close that window.</li>
                      <li>Press <b>Save</b> in Excel. The bottom bar of Excel shows <b>“Skyup CRM: sent at …”</b> and the new copy appears above.</li>
                      <li>If Excel says macros are disabled: click <b>Enable Content</b> on the yellow bar. No bar? <b>File → Options → Trust Center → Trust Center Settings → Macro Settings</b> → “Disable VBA macros with notification”, then reopen the file and click Enable Content.</li>
                    </ol>
                    <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{macro}</pre>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button className={btnPrimary} onClick={copyMacro}><Copy className="h-4 w-4" />Copy macro</button>
                      <span className="text-[11px] text-slate-400">The macro holds your company's secret key: only put it in your own file.</span>
                    </div>
                    {info.pc?.path && <p className="mt-2 text-[11.5px] text-slate-500">Last sent from: <code>{info.pc.path}</code></p>}
                    <button className="mt-2 inline-flex items-center gap-1 text-[11.5px] text-slate-500 hover:text-red-600" onClick={resetKey}><KeyRound className="h-3.5 w-3.5" />Shared the file with someone outside? Make a new key</button>
                  </div>
                )}
              </div>

              {sheet && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2"><label className={lbl}>Sheet in “{sheet.title}”</label>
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
              <Section n={2} title="Which column is which" right={
                <button className={btnGhost} disabled={!headers.length} onClick={() => { const g = guessColumns(headers); setF((p) => ({ ...p, mapping: g.mapping, conditions: p.conditions.length ? p.conditions : g.conditions })); toast.success("Filled in from your headings. Check them, then Save."); }}>
                  <RefreshCw className="h-4 w-4" />Fill in from headings</button>}>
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

              <Section n={3} title="Conditions: which debit rows become vouchers" right={f.conditions.length > 1 && (
                <select className={`${inputCls.replace("w-full", "w-auto")} py-1`} value={f.matchAll ? "all" : "any"} onChange={(e) => set("matchAll", e.target.value === "all")}>
                  <option value="all">Row meets ALL conditions</option><option value="any">Row meets ANY condition</option>
                </select>)}>
                {f.conditions.length === 0 && <p className="mb-2 text-[12.5px] text-slate-500">No conditions: every row with a debit becomes a voucher.</p>}
                <p className="mb-2 text-[11.5px] text-slate-400">Conditions only decide the vouchers. The reports always use every row with a debit or credit.</p>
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
                    <p className="mb-2"><b>{dr.rows}</b> filled rows · <b>{dr.matched}</b> debit rows meet the conditions → vouchers: <b className="text-emerald-700 dark:text-emerald-400">{dr.created} new</b>, {dr.updated} updated, {dr.unchanged} unchanged{dr.held ? `, ${dr.held} edited here (kept)` : ""}{dr.missing ? `, ${dr.missing} not in the Excel file any more` : ""}</p>
                    {dr.ledger && <p className="mb-2 text-slate-600 dark:text-slate-300">Reports: <b>{dr.ledger.rows}</b> entries · credits <b className="text-emerald-700 dark:text-emerald-400">{inr(dr.ledger.credits)}</b> · debits <b className="text-red-600">{inr(dr.ledger.debits)}</b></p>}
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
                  <span className="text-[13px]"><b>Keep vouchers in sync with the Excel file</b>
                    <span className="block text-[12px] text-slate-500">Each time the file arrives (saved in Excel, or uploaded here) new rows become vouchers and changed rows update them. If a voucher was edited here, your edit is kept and the Excel change waits for you. Removed rows are flagged for you to cancel or keep.</span></span>
                </label>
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
