// src/finance/VouchersPage.jsx — Finance Dashboard → Payment vouchers.
// Fill in date, debit account head, expense lines, TDS % and payment mode; the
// software works out total, TDS, payable total and amount in words, numbers the
// voucher (PV/2026-27/0001) and prints it like the paper voucher book. The
// Particulars block (received by / prepared by / authorised) prints blank for
// names and signatures by hand.
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Trash2, Loader2, Printer, Eye, Pencil, Ban, Search, X, FileText, FileSpreadsheet, AlertTriangle, BarChart3, Files } from "lucide-react";
import { listVouchers, createVoucher, updateVoucher, cancelVoucher, getCompanyDetails, getVoucherSheet, reviewSheetVoucher } from "./hrApi";
import SheetSyncPanel from "./SheetSyncPanel";
import { printVoucher, printVouchers, autoNarration } from "./voucherPrint";
import VoucherReports from "./VoucherReports";
import { amountInWords } from "../utils/amountInWords";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:text-slate-200 dark:hover:bg-[#1A2030]";
const lbl = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const r2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const inr = (n) => "₹" + r2(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const toDay = (d) => (d ? new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10) : "");
const fmtDay = (d) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const errMsg = (e, f) => e?.response?.data?.message || f;

const DEFAULT_HEADS = ["Office Expenses", "Salary", "Professional Tax Returns Employer", "GST Payment", "TDS Payment", "Rent", "Electricity", "Internet & Phone", "Travel & Conveyance", "Printing & Stationery",
  "Marketing & Advertising", "Vendor / Freelancer Payment", "Software & Subscriptions", "Repairs & Maintenance", "Staff Welfare", "Petty Cash", "Professional Fees"];
const MODES = [["cash", "Cash"], ["cheque", "Cheque"], ["online", "Online payment"]];

const emptyLine = (date) => ({ date: date || today(), details: "", amount: "" });
const blankForm = () => ({ voucherDate: today(), debitAccountHead: "", paidTo: "", lines: [emptyLine(), emptyLine()], tdsPercent: 0, paymentMode: "cash", paymentRef: "", narration: "" });
const formFrom = (v) => ({
  voucherDate: toDay(v.voucherDate), debitAccountHead: v.debitAccountHead || "", paidTo: v.paidTo || "",
  lines: (v.lines || []).map((l) => ({ date: toDay(l.date), details: l.details, amount: l.amount })),
  tdsPercent: v.tdsPercent || 0, paymentMode: v.paymentMode || "cash", paymentRef: v.paymentRef || "",
  narration: v.narration || "",
});

// Same maths as the backend (financeVoucherController.voucherFrom).
function totalsOf(f) {
  const lines = f.lines.filter((l) => String(l.details).trim() || Number(l.amount));
  const total = r2(lines.reduce((a, l) => a + r2(Math.max(0, Number(l.amount) || 0)), 0));
  const tdsPercent = Math.min(100, Math.max(0, Number(f.tdsPercent) || 0));
  const tdsAmount = r2(total * tdsPercent / 100);
  const payableTotal = r2(total - tdsAmount);
  return { lines, total, tdsPercent, tdsAmount, payableTotal, amountInWords: amountInWords(payableTotal) };
}

export default function VouchersPage() {
  const [data, setData] = useState(null);
  const [company, setCompany] = useState({});
  const [filters, setFilters] = useState({ search: "", from: "", to: "" });
  const [editing, setEditing] = useState(null);   // null | "new" | voucher
  const [form, setForm] = useState(blankForm);
  const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState("one");    // "one" | "two" (Original + Duplicate)
  const [tab, setTab] = useState("list");          // "list" | "reports"
  // Print a whole month of vouchers in one window → one PDF
  const thisMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).slice(0, 7);
  const [printMonth, setPrintMonth] = useState(thisMonth);
  const [printingMonth, setPrintingMonth] = useState(false);
  const monthChoices = (() => { const out = []; let [y, m] = thisMonth.split("-").map(Number);
    for (let i = 0; i < 24; i++) { out.push(`${y}-${String(m).padStart(2, "0")}`); m--; if (!m) { m = 12; y--; } } return out; })();
  const monthLabel = (k) => new Date(`${k}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  // Excel file live sync: settings window, status + "needs a decision" counts, review filter
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [reviewOnly, setReviewOnly] = useState(false);
  const loadSheet = () => getVoucherSheet().then(setSheet).catch(() => {});
  useEffect(() => { loadSheet(); }, []);

  const load = async () => {
    try { setData(await listVouchers({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), ...(reviewOnly ? { review: "sheet" } : {}) })); }
    catch (e) { setData({ vouchers: [], heads: [], summary: { count: 0, payable: 0 } }); toast.error(errMsg(e, "Could not load vouchers.")); }
  };
  // Search filters as you type (debounced); clearing it shows every voucher again.
  useEffect(() => {
    const t = setTimeout(load, filters.search ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.from, filters.to, filters.search, reviewOnly]);
  // Live: while the sheet sync is on, refresh the list every minute (not while editing)
  const live = !!sheet?.config?.enabled;
  useEffect(() => {
    if (!live || editing) return;
    const t = setInterval(() => { load(); loadSheet(); }, 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, editing, filters.from, filters.to, filters.search, reviewOnly]);
  const decide = async (v, action, okMsg) => {
    try { const d = await reviewSheetVoucher(v._id, action); setSheet((p) => (p ? { ...p, review: d.review } : p)); toast.success(okMsg); load(); }
    catch (e) { toast.error(errMsg(e, "Could not update the voucher.")); }
  };
  const needs = (sheet?.review?.missing || 0) + (sheet?.review?.changed || 0);
  const printWholeMonth = async () => {
    const [y, m] = printMonth.split("-").map(Number);
    const from = `${printMonth}-01`, to = `${printMonth}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    const win = window.open("", "_blank");          // open now, so the pop-up isn't blocked after the wait
    setPrintingMonth(true);
    try {
      const d = await listVouchers({ from, to });
      const list = (d.vouchers || []).filter((v) => v.status !== "cancelled")
        .sort((a, b) => (new Date(a.voucherDate) - new Date(b.voucherDate)) || ((a.seq || 0) - (b.seq || 0)));
      if (!list.length) { if (win) win.close(); toast.error(`No vouchers in ${monthLabel(printMonth)}.`); return; }
      printVouchers(list, company, { copies: copyList, title: `Payment vouchers — ${monthLabel(printMonth)}` }, win);
      toast.success(`${list.length} voucher${list.length === 1 ? "" : "s"} ready. Choose "Save as PDF" in the print window for one PDF.`);
    } catch (e) { if (win) win.close(); toast.error(errMsg(e, "Could not load the vouchers.")); }
    finally { setPrintingMonth(false); }
  };
  const tabs = (
    <div className="mb-3 flex gap-1.5">
      {[["list", "Vouchers", FileText], ["reports", "Reports", BarChart3]].map(([k, l, Icon]) => (
        <button key={k} onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold ${tab === k ? "bg-emerald-600 text-white" : "border border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-[#2A3040] dark:text-slate-300 dark:hover:bg-[#1A2030]"}`}><Icon className="h-4 w-4" />{l}</button>
      ))}
    </div>
  );
  useEffect(() => { getCompanyDetails().then(setCompany).catch(() => {}); }, []);

  const t = useMemo(() => totalsOf(form), [form]);
  const heads = useMemo(() => [...new Set([...(data?.heads || []), ...DEFAULT_HEADS])], [data]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i, patch) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const copyList = copies === "two" ? ["", ""] : [""];

  const startNew = () => { setForm(blankForm()); setEditing("new"); };
  const startEdit = (v) => { setForm(formFrom(v)); setEditing(v); };
  const close = () => setEditing(null);

  const check = () => {
    if (!form.debitAccountHead.trim()) return "Enter the debit account head.";
    if (!t.lines.length) return "Add at least one expense line.";
    if (t.lines.some((l) => !String(l.details).trim())) return "Every line with an amount needs its details.";
    if (!(t.total > 0)) return "The total must be more than zero.";
    if (form.paymentMode === "cheque" && !form.paymentRef.trim()) return "Enter the cheque number.";
    if (form.paymentMode === "online" && !form.paymentRef.trim()) return "Enter the online payment reference (UTR / UPI ref).";
    return "";
  };

  const preview = () => {
    const msg = check(); if (msg) { toast.error(msg); return; }
    printVoucher({ ...form, ...t, voucherNo: editing && editing !== "new" ? editing.voucherNo : "", paymentModeText: editing && editing !== "new" ? editing.paymentModeText : "" }, company, { copies: copyList, preview: true });
  };

  const save = async (andPrint) => {
    const msg = check(); if (msg) { toast.error(msg); return; }
    const win = andPrint ? window.open("", "_blank") : null;
    setBusy(true);
    try {
      const body = { ...form, lines: t.lines.map((l) => ({ date: l.date || form.voucherDate, details: String(l.details).trim(), amount: Number(l.amount) || 0 })) };
      const { voucher } = editing === "new" ? await createVoucher(body) : await updateVoucher(editing._id, body);
      toast.success(editing === "new" ? `Voucher ${voucher.voucherNo} saved` : `Voucher ${voucher.voucherNo} updated`);
      if (andPrint) printVoucher(voucher, company, { copies: copyList }, win);
      close(); load();
    } catch (e) { win?.close(); toast.error(errMsg(e, "Could not save the voucher.")); }
    finally { setBusy(false); }
  };

  const cancel = async (v) => {
    const reason = window.prompt(`Cancel voucher ${v.voucherNo}? It stays in the register marked CANCELLED.\nReason (optional):`, "");
    if (reason === null) return;
    try { await cancelVoucher(v._id, reason); toast.success(`Voucher ${v.voucherNo} cancelled`); load(); }
    catch (e) { toast.error(errMsg(e, "Could not cancel.")); }
  };

  // ── form ──
  if (editing) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="mb-3 flex items-center gap-2">
          <FileText className="h-5 w-5 text-emerald-600" />
          <h2 className="flex-1 text-[16px] font-bold">{editing === "new" ? "New payment voucher" : `Edit ${editing.voucherNo}`}</h2>
          <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" onClick={close} title="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-[#1F2533] dark:bg-[#0F141E]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr_1fr]">
            <div><label className={lbl}>Date</label><input type="date" className={inputCls} value={form.voucherDate}
              onChange={(e) => { const d = e.target.value; setForm((f) => ({ ...f, voucherDate: d, lines: f.lines.map((l) => (l.date === f.voucherDate ? { ...l, date: d } : l)) })); }} /></div>
            <div><label className={lbl}>Debit account head *</label>
              <input className={inputCls} list="pv-heads" value={form.debitAccountHead} maxLength={120} onChange={(e) => set("debitAccountHead", e.target.value)} placeholder="Office Expenses" />
              <datalist id="pv-heads">{heads.map((h) => <option key={h} value={h} />)}</datalist></div>
            <div><label className={lbl}>Paid to <span className="font-normal normal-case">(for your records — not printed)</span></label>
              <input className={inputCls} value={form.paidTo} maxLength={120} onChange={(e) => set("paidTo", e.target.value)} placeholder="Vendor / person" /></div>
          </div>

          <div>
            <label className={lbl}>Details of expenditure</label>
            <div className="space-y-2">
              {form.lines.map((l, i) => (
                <div key={i} className="grid grid-cols-12 items-center gap-2">
                  <input type="date" className={`${inputCls} col-span-4 sm:col-span-3`} value={l.date} onChange={(e) => setLine(i, { date: e.target.value })} />
                  <input className={`${inputCls} col-span-8 sm:col-span-6`} value={l.details} maxLength={300} onChange={(e) => setLine(i, { details: e.target.value })} placeholder="e.g. Printer cartridges" />
                  <input type="number" min="0" step="0.01" className={`${inputCls} col-span-9 text-right sm:col-span-2`} value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} placeholder="0.00" />
                  <button className="col-span-3 flex justify-center rounded-lg p-2 hover:bg-red-50 disabled:opacity-30 sm:col-span-1 dark:hover:bg-[#2D0A0A]" disabled={form.lines.length === 1}
                          onClick={() => set("lines", form.lines.filter((_, j) => j !== i))} title="Remove line"><Trash2 className="h-4 w-4 text-red-600" /></button>
                </div>
              ))}
            </div>
            <button className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 hover:underline disabled:opacity-40" disabled={form.lines.length >= 30}
                    onClick={() => set("lines", [...form.lines, emptyLine(form.voucherDate)])}><Plus className="h-3.5 w-3.5" /> Add line</button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <div><label className={lbl}>Less TDS %</label>
                <input type="number" min="0" max="100" step="0.01" list="pv-tds" className={inputCls} value={form.tdsPercent} onChange={(e) => set("tdsPercent", e.target.value)} />
                <datalist id="pv-tds">{[0, 1, 2, 5, 10].map((x) => <option key={x} value={x} />)}</datalist></div>
              <div><label className={lbl}>Paid by</label>
                <div className="flex gap-1.5">
                  {MODES.map(([k, l]) => (
                    <button key={k} onClick={() => set("paymentMode", k)}
                            className={`flex-1 rounded-lg border px-2 py-2 text-[12px] font-semibold ${form.paymentMode === k ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 text-slate-600 dark:border-[#2A3040] dark:text-slate-300"}`}>{l}</button>
                  ))}
                </div></div>
              {form.paymentMode !== "cash" && (
                <div><label className={lbl}>{form.paymentMode === "cheque" ? "Cheque number *" : "Payment reference (UTR / UPI ref) *"}</label>
                  <input className={inputCls} value={form.paymentRef} maxLength={120} onChange={(e) => set("paymentRef", e.target.value)} placeholder={form.paymentMode === "cheque" ? "000123" : "UPI - 628399457014"} /></div>
              )}
              <div className="sm:col-span-2"><label className={lbl}>Narration (prints on the row under the details)</label>
                {(() => { const auto = autoNarration({ ...form, paymentModeText: editing && editing !== "new" ? editing.paymentModeText : "" }); return (<>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">(</span>
                    <input className={inputCls} value={form.narration} maxLength={200} onChange={(e) => set("narration", e.target.value)}
                      onFocus={() => { if (!form.narration && auto) set("narration", auto); }} placeholder={auto || "Being paid …"} />
                    <span className="text-slate-400">)</span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-slate-500">{form.narration
                    ? <>Your wording prints. <button type="button" className="font-semibold text-emerald-700 hover:underline" onClick={() => set("narration", "")}>Use automatic</button>{auto ? ` (“${auto}”)` : ""}</>
                    : "Empty: the automatic line prints, and follows the account head and payment mode. Click to change the wording."}</p>
                </>); })()}
              </div>
            </div>
            <div className="self-start rounded-xl bg-slate-50 p-3 text-[13px] dark:bg-[#141925]">
              <div className="flex justify-between"><span className="text-slate-500">Total</span><span>{inr(t.total)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Less TDS {t.tdsPercent ? `${t.tdsPercent}%` : ""}</span><span className="text-red-600">− {inr(t.tdsAmount)}</span></div>
              <div className="mt-1 flex justify-between border-t border-slate-200 pt-1.5 text-[15px] font-bold dark:border-[#2A3040]"><span>Payable total</span><span>{inr(t.payableTotal)}</span></div>
              <p className="mt-2 text-[12px] italic text-slate-500">{t.amountInWords}</p>
            </div>
          </div>

          <p className="text-[12px] text-slate-500">The printed voucher shows POOJA as "Voucher prepared by" and "Authorised person"; "Amount received by" and all signatures are left blank to fill by hand.</p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className={`${inputCls.replace("w-full", "w-auto")}`} value={copies} onChange={(e) => setCopies(e.target.value)} title="Copies to print">
            <option value="one">Print 1 copy</option><option value="two">Print 2 copies</option>
          </select>
          <div className="ml-auto flex gap-2">
            <button className={btnGhost} onClick={preview} disabled={busy}><Eye className="h-4 w-4" />Preview</button>
            <button className={btnGhost} onClick={() => save(false)} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save</button>
            <button className={btnPrimary} onClick={() => save(true)} disabled={busy}><Printer className="h-4 w-4" />Save &amp; print</button>
          </div>
        </div>
      </div>
    );
  }

  // ── reports ──
  if (tab === "reports") return <div>{tabs}<VoucherReports /></div>;

  // ── list ──
  const list = data?.vouchers;
  return (
    <div>
      {tabs}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls.replace("w-full", "w-60")} pl-8`} placeholder="Search no., head, details, ref…" value={filters.search}
                 onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") load(); }} />
        </div>
        <input type="date" className={`${inputCls.replace("w-full", "w-auto")}`} value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} title="From" />
        <input type="date" className={`${inputCls.replace("w-full", "w-auto")}`} value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} title="To" />
        <select className={`${inputCls.replace("w-full", "w-auto")}`} value={copies} onChange={(e) => setCopies(e.target.value)} title="Copies to print">
          <option value="one">1 copy</option><option value="two">2 copies</option>
        </select>
        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-300 p-0.5 dark:border-[#2A3040]" title="Print every voucher of a month in one go (save as one PDF)">
          <select className="rounded-md bg-transparent px-2 py-1.5 text-[13px] outline-none dark:text-slate-100" value={printMonth} onChange={(e) => setPrintMonth(e.target.value)}>
            {monthChoices.map((k) => <option key={k} value={k}>{monthLabel(k)}</option>)}
          </select>
          <button className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1.5 text-[13px] font-semibold hover:bg-slate-200 disabled:opacity-50 dark:bg-[#1A2030] dark:hover:bg-[#262A38]" disabled={printingMonth} onClick={printWholeMonth}>
            {printingMonth ? <Loader2 className="h-4 w-4 animate-spin" /> : <Files className="h-4 w-4" />}Print month
          </button>
        </span>
        <button className={`${btnGhost} ml-auto`} onClick={() => setSheetOpen(true)} title="Make vouchers from your Excel file">
          <FileSpreadsheet className="h-4 w-4 text-emerald-600" />Excel file
          {live ? <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />Live</span>
            : sheet?.config ? <span className="text-[11px] text-slate-400">off</span> : null}
        </button>
        <button className={btnPrimary} onClick={startNew}><Plus className="h-4 w-4" />New voucher</button>
      </div>
      {(needs > 0 || reviewOnly) && (
        <button onClick={() => setReviewOnly((x) => !x)} className="mb-3 flex w-full items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-[13px] text-amber-900 dark:border-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {reviewOnly ? "Showing only vouchers that need a decision. Click to show all vouchers."
            : `${needs} voucher${needs === 1 ? "" : "s"} from the Excel file need${needs === 1 ? "s" : ""} a decision${sheet.review.missing ? ` · ${sheet.review.missing} not in the Excel file any more` : ""}${sheet.review.changed ? ` · ${sheet.review.changed} changed in Excel after your edit` : ""}. Click to review.`}
        </button>
      )}
      {sheetOpen && <SheetSyncPanel onClose={() => { setSheetOpen(false); loadSheet(); load(); }} onSynced={() => { load(); loadSheet(); }} />}
      {data?.summary && (
        <p className="mb-2 text-[12px] text-slate-500">{data.summary.count} voucher{data.summary.count === 1 ? "" : "s"} · paid out {inr(data.summary.payable)} (cancelled not counted){data.summary.shown && data.summary.shown < data.summary.count ? ` · showing the latest ${data.summary.shown} — use the dates or search to narrow down` : ""}</p>
      )}
      {!list ? <div className="py-10 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
        : list.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-[13px] text-slate-500 dark:border-[#2A3040]">No vouchers yet. Click "New voucher" to make one.</div>
        : (<>
          {/* phones: one card per voucher, actions always in view */}
          <div className="space-y-2 sm:hidden">
            {list.map((v) => (
              <div key={v._id} className={`rounded-xl border border-slate-200 bg-white p-3 text-[13px] dark:border-[#1F2533] dark:bg-[#0F141E] ${v.status === "cancelled" ? "opacity-60" : ""}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{v.voucherNo}{v.status === "cancelled" && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">CANCELLED</span>}</p>
                    <p className="text-[12px] text-slate-500">{fmtDay(v.voucherDate)} · {v.debitAccountHead}</p>
                  </div>
                  <p className="whitespace-nowrap font-bold">{inr(v.payableTotal)}</p>
                </div>
                <p className="mt-1 line-clamp-2 text-[12px] text-slate-600 dark:text-slate-300">{(v.lines || []).map((l) => l.details).join(", ")}</p>
                <SheetFlag v={v} decide={decide} />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11.5px] capitalize text-slate-500">{v.paymentMode}{v.paymentRef ? ` · ${v.paymentRef}` : ""}{v.tdsAmount > 0 ? ` · TDS ${inr(v.tdsAmount)}` : ""}</span>
                  <span className="flex gap-0.5">
                    <button className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Print" onClick={() => printVoucher(v, company, { copies: copyList })}><Printer className="h-4 w-4" /></button>
                    {v.status !== "cancelled" && <>
                      <button className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Edit" onClick={() => startEdit(v)}><Pencil className="h-4 w-4" /></button>
                      <button className="rounded-lg p-2 hover:bg-red-50 dark:hover:bg-[#2D0A0A]" title="Cancel voucher" onClick={() => cancel(v)}><Ban className="h-4 w-4 text-red-600" /></button>
                    </>}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 sm:block dark:border-[#1F2533]">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500 dark:bg-[#141925]">
                <tr><th className="px-3 py-2">Voucher</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Debit account head</th><th className="px-3 py-2">Details</th><th className="px-3 py-2">Paid by</th><th className="px-3 py-2 text-right">Payable</th><th className="px-3 py-2"></th></tr>
              </thead>
              <tbody>
                {list.map((v) => (
                  <tr key={v._id} className={`border-t border-slate-100 dark:border-[#1F2533] ${v.status === "cancelled" ? "opacity-50" : ""}`}>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{v.voucherNo}{v.status === "cancelled" && <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">CANCELLED</span>}
                      {v.source === "sheet" && <div className="flex items-center gap-1 text-[11px] font-normal text-emerald-700 dark:text-emerald-400"><FileSpreadsheet className="h-3 w-3" />Excel row {v.sheetRow}{v.sheetEditedInCrm ? " · edited here" : ""}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2">{fmtDay(v.voucherDate)}</td>
                    <td className="px-3 py-2">{v.debitAccountHead}{v.paidTo && <div className="text-[11px] text-slate-500">to {v.paidTo}</div>}</td>
                    <td className="max-w-[260px] px-3 py-2 text-slate-600 dark:text-slate-300"><div className="truncate">{(v.lines || []).map((l) => l.details).join(", ")}</div><SheetFlag v={v} decide={decide} /></td>
                    <td className="whitespace-nowrap px-3 py-2 capitalize">{v.paymentMode}{v.paymentRef && <div className="text-[11px] text-slate-500">{v.paymentRef}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{inr(v.payableTotal)}{v.tdsAmount > 0 && <div className="text-[11px] font-normal text-slate-500">TDS {inr(v.tdsAmount)}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Print" onClick={() => printVoucher(v, company, { copies: copyList })}><Printer className="h-4 w-4" /></button>
                      {v.status !== "cancelled" && <>
                        <button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Edit" onClick={() => startEdit(v)}><Pencil className="h-4 w-4" /></button>
                        <button className="rounded-lg p-1.5 hover:bg-red-50 dark:hover:bg-[#2D0A0A]" title="Cancel voucher" onClick={() => cancel(v)}><Ban className="h-4 w-4 text-red-600" /></button>
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>)}
    </div>
  );
}

// A voucher from the Excel file that needs a decision.
function SheetFlag({ v, decide }) {
  if (v.source !== "sheet" || v.status === "cancelled") return null;
  const b = "rounded-md border px-2 py-0.5 text-[11.5px] font-semibold hover:bg-white/60 dark:hover:bg-white/10";
  if (v.sheetMissing) return (
    <div className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[11.5px] text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
      <span className="font-semibold">Not in Excel:</span> {v.sheetMissingReason}
      <span className="mt-1 flex flex-wrap gap-1.5">
        <button className={`${b} border-red-300 text-red-700 dark:text-red-300`} onClick={() => decide(v, "cancel", "Voucher cancelled")}>Cancel voucher</button>
        <button className={`${b} border-amber-300`} onClick={() => decide(v, "keep", "Voucher kept")}>Keep</button>
      </span>
    </div>
  );
  if (v.sheetChangedAfterEdit && v.sheetPending?.data) {
    const p = v.sheetPending.data;
    const diffs = [
      p.total !== v.total && `amount ${inr(v.total)} → ${inr(p.total)}`,
      p.debitAccountHead !== v.debitAccountHead && `head → ${p.debitAccountHead}`,
      (p.lines?.[0]?.details || "") !== (v.lines?.[0]?.details || "") && `details → ${p.lines?.[0]?.details}`,
      toDay(p.voucherDate) !== toDay(v.voucherDate) && `date → ${fmtDay(p.voucherDate)}`,
      p.paymentMode !== v.paymentMode && `paid by → ${p.paymentMode}`,
    ].filter(Boolean);
    return (
      <div className="mt-1.5 rounded-lg bg-sky-50 px-2 py-1.5 text-[11.5px] text-sky-900 dark:bg-sky-900/20 dark:text-sky-200">
        <span className="font-semibold">Excel changed after your edit</span>{diffs.length ? `: ${diffs.join(", ")}` : ""}
        <span className="mt-1 flex flex-wrap gap-1.5">
          <button className={`${b} border-sky-300`} onClick={() => decide(v, "use_sheet", "Updated from Excel")}>Use Excel version</button>
          <button className={`${b} border-sky-300`} onClick={() => decide(v, "keep_mine", "Your version kept")}>Keep mine</button>
        </span>
      </div>
    );
  }
  return null;
}
