// src/finance/RecurringPage.jsx — Finance Dashboard → Recurring billing.
// Client charges that repeat (monthly SEO, hosting, AMC…). Each one is set up
// once; a reminder goes out before every due date; finance clicks "Create
// invoice" (typing the number from their own series). Nothing is invoiced
// automatically. Monthly/yearly lines of converted quotations arrive here in
// "Needs setup" so the amount and first due date can be checked first.
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Pencil, X, Loader2, Search, Repeat, FileText, Pause, Play, Square, History, AlertTriangle } from "lucide-react";
import {
  listRecurring, createRecurring, updateRecurring, deleteRecurring, setRecurringStatus,
  invoiceRecurring, financeClients, financeAssignees,
} from "./hrApi";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:hover:bg-[#1A2030]";
const btnSm = "inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 px-2 py-1 text-[12px] font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3040] dark:hover:bg-[#1A2030]";
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
const dayKey = (d) => (d ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(d)) : "");
const todayKey = () => dayKey(new Date());
const CYCLES = [
  { value: "monthly", label: "Monthly", short: "month" },
  { value: "quarterly", label: "Quarterly", short: "quarter" },
  { value: "half_yearly", label: "Half-yearly", short: "half-year" },
  { value: "yearly", label: "Yearly", short: "year" },
];
const cycleShort = (c) => CYCLES.find((x) => x.value === c)?.short || c;
const errMsg = (e, fallback) => e?.response?.data?.message || fallback;
const MONTHS = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };
// Same rule as the server: one cycle later, same day of month (clamped to short months).
function addCycle(key, cycle, day) {
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  const t = (m - 1) + (MONTHS[cycle] || 1);
  const ny = y + Math.floor(t / 12), nm = (t % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(day || d, last)).padStart(2, "0")}`;
}
const shortDate = (key) => (key ? new Date(`${key}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "");
function periodText(startKey, cycle) {
  if (!startKey) return "";
  const end = new Date(Date.parse(`${addCycle(startKey, cycle)}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return `${shortDate(startKey)} – ${shortDate(end)}`;
}
const addDays = (key, n) => (key ? new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10) : "");

const FILTERS = [
  { key: "live", label: "All" },
  { key: "due", label: "Due now" },
  { key: "setup", label: "Needs setup" },
  { key: "paused", label: "Paused" },
  { key: "closed", label: "Stopped / ended" },
];

function Field({ label, hint, children, className = "" }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[12px] font-medium text-slate-600 dark:text-slate-300">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-slate-400">{hint}</span> : null}
    </label>
  );
}

function Modal({ title, onClose, children, footer, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className={`w-full ${wide ? "max-w-2xl" : "max-w-md"} rounded-2xl bg-white p-5 shadow-xl dark:bg-[#0F141E]`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]"><X className="h-4 w-4" /></button>
        </div>
        {children}
        {footer ? <div className="mt-5 flex justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

function DueBadge({ row }) {
  if (row.status === "setup") return <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">Needs setup</span>;
  if (row.status === "paused") return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Paused</span>;
  if (row.status === "stopped") return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Stopped</span>;
  if (row.status === "ended") return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">Ended</span>;
  const d = row.daysToDue;
  if (row.dueState === "overdue") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-300">{-d} day{d === -1 ? "" : "s"} overdue</span>;
  if (row.dueState === "today") return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">Due today</span>;
  if (row.dueState === "soon") return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">Due in {d} day{d === 1 ? "" : "s"}</span>;
  return <span className="text-[11px] text-slate-400">in {d} days</span>;
}

// ── Add / edit / set up ──────────────────────────────────────────────────────
function ChargeForm({ initial, onClose, onSaved }) {
  const editing = !!initial?._id;
  const settingUp = initial?.status === "setup";
  const [f, setF] = useState(() => ({
    clientMode: "existing", clientId: "", clientLabel: "", customerName: "", businessName: "", clientGSTIN: "", clientAddress: "",
    name: "", amount: "", gstPercent: 18, cycle: "monthly", nextDueDate: "", endDate: "", reminderDays: 3, assignedTo: "", note: "",
    serviceStart: "", nextPeriodStart: "", paymentDueDays: 0,
    ...(initial || {}),
    amount: initial?.amount ?? "",
    nextDueDate: dayKey(initial?.nextDueDate),
    serviceStart: dayKey(initial?.serviceStart),
    nextPeriodStart: dayKey(initial?.nextPeriodStart),
    paymentDueDays: initial?.paymentDueDays ?? 0,
    endDate: dayKey(initial?.endDate),
    assignedTo: initial?.assignedTo ? String(initial.assignedTo) : "",
  }));
  const [busy, setBusy] = useState(false);
  const [clients, setClients] = useState([]);
  const [clientQ, setClientQ] = useState("");
  const [assignees, setAssignees] = useState([]);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => { financeAssignees().then((d) => setAssignees(d.assignees || [])).catch(() => {}); }, []);
  useEffect(() => {
    if (editing || f.clientMode !== "existing") return;
    const t = setTimeout(() => { financeClients(clientQ).then((d) => setClients(d.clients || [])).catch(() => setClients([])); }, 250);
    return () => clearTimeout(t);
  }, [clientQ, f.clientMode, editing]);

  const total = (Number(f.amount) || 0) * (1 + (Number(f.gstPercent) || 0) / 100);
  // Before the first invoice the service start decides the first period; after that, the next period start.
  const invoicedBefore = (initial?.history || []).some((h) => h.action === "invoiced");
  const periodStart = invoicedBefore ? f.nextPeriodStart : (f.serviceStart || f.nextDueDate);

  const save = async (activate) => {
    if (!editing) {
      if (f.clientMode === "existing" && !f.clientId) { toast.error("Choose a client, or switch to New client."); return; }
      if (f.clientMode === "new" && !f.customerName.trim()) { toast.error("Enter the client name."); return; }
    }
    if (!f.name.trim()) { toast.error("Enter what the charge is for."); return; }
    if (!(Number(f.amount) > 0)) { toast.error("Enter an amount greater than 0."); return; }
    if (!f.nextDueDate) { toast.error(invoicedBefore ? "Choose the next billing date." : "Choose the first billing date."); return; }
    setBusy(true);
    try {
      const body = {
        name: f.name.trim(), amount: Number(f.amount), gstPercent: Number(f.gstPercent) || 0, cycle: f.cycle,
        nextDueDate: f.nextDueDate, endDate: f.endDate || null, reminderDays: Number(f.reminderDays) || 0,
        assignedTo: f.assignedTo || "", note: f.note || "", paymentDueDays: Number(f.paymentDueDays) || 0,
      };
      if (invoicedBefore) { if (f.nextPeriodStart) body.nextPeriodStart = f.nextPeriodStart; }
      else body.serviceStart = f.serviceStart || f.nextDueDate;
      let res;
      if (editing) {
        Object.assign(body, { businessName: f.businessName, clientGSTIN: f.clientGSTIN, clientAddress: f.clientAddress });
        if (activate) body.activate = true;
        res = await updateRecurring(initial._id, body);
      } else {
        if (f.clientMode === "existing") body.clientId = f.clientId;
        else Object.assign(body, { customerName: f.customerName.trim(), businessName: f.businessName, clientGSTIN: f.clientGSTIN, clientAddress: f.clientAddress });
        res = await createRecurring(body);
      }
      toast.success(activate ? "Turned on. Reminders will start before the due date." : editing ? "Saved" : "Recurring charge added");
      onSaved(res.item); onClose();
    } catch (e) { toast.error(errMsg(e, "Could not save.")); } finally { setBusy(false); }
  };

  const title = settingUp ? "Set up recurring charge" : editing ? "Edit recurring charge" : "New recurring charge";
  return (
    <Modal wide title={title} onClose={onClose} footer={<>
      <button className={btnGhost} onClick={onClose}>Cancel</button>
      {settingUp && <button className={btnGhost} disabled={busy} onClick={() => save(false)}>Save for later</button>}
      <button className={btnPrimary} disabled={busy} onClick={() => save(settingUp)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{settingUp ? "Save & turn on" : "Save"}</button>
    </>}>
      {settingUp && (
        <p className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-[12px] text-sky-800 dark:bg-sky-900/20 dark:text-sky-200">
          Added from quotation {initial.quotationNumber}. Check the amount, when the service started and the first billing date. Reminders start only after you turn it on.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Client */}
        {editing ? (
          <>
            <Field label="Client"><input className={`${inputCls} bg-slate-50 dark:bg-[#10141D]`} value={f.customerName} disabled /></Field>
            <Field label="Business name"><input className={inputCls} value={f.businessName || ""} onChange={(e) => set("businessName", e.target.value)} /></Field>
          </>
        ) : (
          <div className="sm:col-span-2">
            <div className="mb-2 flex gap-2">
              {[["existing", "Existing client"], ["new", "New client"]].map(([k, l]) => (
                <button key={k} type="button" onClick={() => set("clientMode", k)}
                  className={`rounded-lg px-3 py-1.5 text-[13px] font-medium ${f.clientMode === k ? "bg-emerald-600 text-white" : "border border-slate-300 dark:border-[#2A3040]"}`}>{l}</button>
              ))}
            </div>
            {f.clientMode === "existing" ? (
              f.clientId ? (
                <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] dark:border-emerald-800 dark:bg-emerald-900/20">
                  <span className="font-medium">{f.clientLabel}</span>
                  <button type="button" className="text-[12px] text-emerald-700 underline dark:text-emerald-300" onClick={() => setF((p) => ({ ...p, clientId: "", clientLabel: "" }))}>Change</button>
                </div>
              ) : (
                <>
                  <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                    <input className={`${inputCls} pl-8`} placeholder="Search your invoice clients…" value={clientQ} onChange={(e) => setClientQ(e.target.value)} /></div>
                  <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#1F2533]">
                    {clients.length === 0 ? <p className="px-3 py-2 text-[12px] text-slate-400">No clients found. Use "New client" for someone without invoices yet.</p>
                      : clients.map((c) => (
                        <button key={c.clientId} type="button" className="block w-full border-b border-slate-100 px-3 py-2 text-left text-[13px] last:border-0 hover:bg-slate-50 dark:border-[#1A2030] dark:hover:bg-[#1A2030]"
                          onClick={() => setF((p) => ({ ...p, clientId: c.clientId, clientLabel: c.businessName ? `${c.businessName} (${c.customerName})` : c.customerName, assignedTo: p.assignedTo || (c.assignedTo ? String(c.assignedTo) : "") }))}>
                          <span className="font-medium">{c.businessName || c.customerName}</span>
                          {c.businessName ? <span className="text-slate-400"> · {c.customerName}</span> : null}
                          <span className="float-right text-[11px] text-slate-400">{c.invoices} invoice{c.invoices === 1 ? "" : "s"}</span>
                        </button>
                      ))}
                  </div>
                </>
              )
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Client name *"><input className={inputCls} value={f.customerName} onChange={(e) => set("customerName", e.target.value)} /></Field>
                <Field label="Business name"><input className={inputCls} value={f.businessName} onChange={(e) => set("businessName", e.target.value)} /></Field>
              </div>
            )}
          </div>
        )}
        {(editing || f.clientMode === "new") && (
          <>
            <Field label="Client GSTIN"><input className={inputCls} value={f.clientGSTIN || ""} onChange={(e) => set("clientGSTIN", e.target.value.toUpperCase())} /></Field>
            <Field label="Client address"><input className={inputCls} value={f.clientAddress || ""} onChange={(e) => set("clientAddress", e.target.value)} /></Field>
          </>
        )}

        {/* Charge */}
        <Field label="Charge for *" className="sm:col-span-2"><input className={inputCls} placeholder="e.g. SEO – monthly retainer" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Amount per cycle (before GST) *"><input type="number" min="0" className={inputCls} value={f.amount} onChange={(e) => set("amount", e.target.value)} /></Field>
        <Field label="GST %">
          <select className={inputCls} value={f.gstPercent} onChange={(e) => set("gstPercent", e.target.value)}>
            {[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g === 0 ? "No GST" : `${g}%`}</option>)}
          </select>
        </Field>
        <Field label="Billing cycle"><select className={inputCls} value={f.cycle} onChange={(e) => set("cycle", e.target.value)}>{CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <div className="flex items-end"><div className="w-full rounded-lg bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300">Invoice total <b>{inr(Math.round(total * 100) / 100)}</b> / {cycleShort(f.cycle)}</div></div>
        {invoicedBefore
          ? <Field label="Next service period starts" hint="Change it if the service was paused or moved."><input type="date" className={inputCls} value={f.nextPeriodStart} onChange={(e) => set("nextPeriodStart", e.target.value)} /></Field>
          : <Field label="Service start date" hint="When the service started or will start. Can be before or after the first bill."><input type="date" className={inputCls} value={f.serviceStart} onChange={(e) => set("serviceStart", e.target.value)} /></Field>}
        <Field label={invoicedBefore ? "Next billing date *" : "First billing date *"} hint="When to invoice. Later bills fall on the same day."><input type="date" className={inputCls} value={f.nextDueDate} onChange={(e) => set("nextDueDate", e.target.value)} /></Field>
        <Field label="Payment due in (days)" hint="Payment follow-up starts this many days after the invoice date. 0 = same day."><input type="number" min="0" max="90" className={inputCls} value={f.paymentDueDays} onChange={(e) => set("paymentDueDays", e.target.value)} /></Field>
        <Field label="Service end date (optional)" hint="Leave empty if it continues until you stop it."><input type="date" className={inputCls} value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></Field>
        {periodStart && f.nextDueDate && (
          <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600 dark:bg-[#141925] dark:text-slate-300">
            {invoicedBefore ? "Next invoice" : "First invoice"} covers <b>{periodText(periodStart, f.cycle)}</b>, billed on <b>{shortDate(f.nextDueDate)}</b>
            {Number(f.paymentDueDays) > 0 ? <>, payment due by <b>{shortDate(addDays(f.nextDueDate, Number(f.paymentDueDays)))}</b></> : null}.
            {" "}Then <b>{periodText(addCycle(periodStart, f.cycle), f.cycle)}</b> billed on {shortDate(addCycle(f.nextDueDate, f.cycle))}.
          </div>
        )}
        <Field label="Remind days before billing"><input type="number" min="0" max="30" className={inputCls} value={f.reminderDays} onChange={(e) => set("reminderDays", e.target.value)} /></Field>
        <Field label="Payment follow-up by">
          <select className={inputCls} value={f.assignedTo} onChange={(e) => set("assignedTo", e.target.value)}>
            <option value="">— Not assigned —</option>
            {assignees.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Note" className="sm:col-span-2"><textarea rows={2} className={inputCls} value={f.note || ""} onChange={(e) => set("note", e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

// ── Create this period's invoice ─────────────────────────────────────────────
function InvoiceForm({ row, onClose, onDone }) {
  const [number, setNumber] = useState("");
  // Billed early → dated on the due day; billed late → dated today.
  const [date, setDate] = useState(() => { const due = dayKey(row.nextDueDate); const t = todayKey(); return due > t ? due : t; });
  const [amount, setAmount] = useState(String(row.amount));
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const gst = Number(row.gstPercent) || 0;
  const base = Number(amount) || 0;
  const total = Math.round(base * (1 + gst / 100) * 100) / 100;
  const submit = async () => {
    if (!number.trim()) { toast.error("Enter the invoice number."); return; }
    if (!(base > 0)) { toast.error("Enter an amount greater than 0."); return; }
    setBusy(true);
    try {
      const d = await invoiceRecurring(row._id, { invoiceNumber: number.trim(), invoiceDate: date, amount: base });
      toast.success(`Invoice ${d.invoice.invoiceNumber} created. It's under Invoices with a payment follow-up.`);
      onDone(d.item); onClose();
    } catch (e) { toast.error(errMsg(e, "Could not create the invoice.")); } finally { setBusy(false); }
  };
  return (
    <Modal title="Create invoice" onClose={onClose} footer={<>
      <button className={btnGhost} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy} onClick={submit}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}Create invoice</button>
    </>}>
      <div className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[13px] dark:bg-[#141925]">
        <div className="font-semibold">{row.businessName || row.customerName}</div>
        <div className="text-slate-500">{row.name} · {row.periodLabel}</div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Invoice number *" hint="From your own invoice series." className="sm:col-span-2">
          <input ref={ref} className={inputCls} value={number} onChange={(e) => setNumber(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        </Field>
        <Field label="Invoice date"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Amount (before GST)" hint={base !== Number(row.amount) ? "Only for this invoice." : ""}><input type="number" min="0" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      <p className="mt-3 text-[13px] text-slate-600 dark:text-slate-300">
        {inr(base)}{gst ? ` + ${gst}% GST ${inr(Math.round(base * gst) / 100)}` : ""} = <b>{inr(total)}</b>
      </p>
      <p className="mt-1 text-[12px] text-slate-500">
        Payment follow-up starts {Number(row.paymentDueDays) > 0 ? <>on <b>{shortDate(addDays(date, Number(row.paymentDueDays)))}</b> ({row.paymentDueDays} days after the invoice date)</> : "on the invoice date"}{row.assignedToName ? ` · ${row.assignedToName}` : ""}.
      </p>
    </Modal>
  );
}

// ── Resume after a pause: when the service restarts and when to bill next ───
function ResumeForm({ row, onClose, onDone }) {
  const t = todayKey();
  const [service, setService] = useState(() => { const k = dayKey(row.nextPeriodStart); return k && k > t ? k : t; });
  const [bill, setBill] = useState(() => { const k = dayKey(row.nextDueDate); return k && k > t ? k : t; });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!service || !bill) { toast.error("Choose both dates."); return; }
    setBusy(true);
    try {
      await setRecurringStatus(row._id, "active", { nextPeriodStart: service, nextDueDate: bill });
      toast.success("Resumed"); onDone(); onClose();
    } catch (e) { toast.error(errMsg(e, "Could not resume.")); } finally { setBusy(false); }
  };
  return (
    <Modal title="Resume recurring charge" onClose={onClose} footer={<>
      <button className={btnGhost} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy} onClick={submit}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}Resume</button>
    </>}>
      <div className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-[13px] dark:bg-[#141925]">
        <div className="font-semibold">{row.businessName || row.customerName}</div>
        <div className="text-slate-500">{row.name}</div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Service restarts on"><input type="date" className={inputCls} value={service} onChange={(e) => setService(e.target.value)} /></Field>
        <Field label="Next billing date"><input type="date" className={inputCls} value={bill} onChange={(e) => setBill(e.target.value)} /></Field>
      </div>
      {service && bill && <p className="mt-3 text-[12px] text-slate-500">Next invoice covers <b>{periodText(service, row.cycle)}</b>, billed on <b>{shortDate(bill)}</b>. The paused time isn't billed.</p>}
    </Modal>
  );
}

function HistoryList({ row }) {
  if (!row.history?.length) return <p className="text-[12px] text-slate-400">No invoices yet.</p>;
  return (
    <ul className="space-y-1 text-[12px]">
      {row.history.map((h) => (
        <li key={h._id} className="flex flex-wrap gap-x-2">
          <span className="w-24 text-slate-500" title="Billing date">{fmtDate(h.period)}</span>
          {h.action === "invoiced"
            ? <span>Invoice <b>{h.invoiceNumber}</b> · {inr(h.amount)}{h.servicePeriod ? <span className="text-slate-500"> · {h.servicePeriod}</span> : null}</span>
            : <span className="text-slate-500">Skipped{h.note ? ` · ${h.note}` : ""}</span>}
          <span className="text-slate-400">· {h.byName}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function RecurringPage({ onCountChange }) {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("live");
  const [q, setQ] = useState("");
  const [qDeb, setQDeb] = useState("");
  const [form, setForm] = useState(null);
  const [invoicing, setInvoicing] = useState(null);
  const [open, setOpen] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [resuming, setResuming] = useState(null);

  useEffect(() => { const t = setTimeout(() => setQDeb(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const load = async () => {
    try {
      const params = { q: qDeb || undefined, status: filter === "closed" || filter === "all" ? "all" : filter === "setup" || filter === "paused" ? filter : undefined };
      const d = await listRecurring(params);
      setData(d);
      onCountChange?.((d.summary?.overdue || 0) + (d.summary?.dueSoon || 0) + (d.summary?.setup || 0));
    } catch (e) { setData({ items: [], summary: {} }); toast.error(errMsg(e, "Could not load recurring charges.")); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [filter, qDeb]);

  const rows = useMemo(() => {
    const all = data?.items || [];
    if (filter === "due") return all.filter((r) => ["overdue", "today", "soon"].includes(r.dueState));
    if (filter === "closed") return all.filter((r) => r.status === "stopped" || r.status === "ended");
    return all;
  }, [data, filter]);
  const s = data?.summary || {};

  const act = async (row, fn, okMsg) => {
    setBusyId(row._id);
    try { await fn(); if (okMsg) toast.success(okMsg); await load(); }
    catch (e) { toast.error(errMsg(e, "Could not update.")); }
    finally { setBusyId(null); }
  };
  const stop = (row) => {
    const unused = row.source === "manual" && !row.history?.length;
    if (!window.confirm(unused ? `Delete "${row.name}" for ${row.customerName}? It has no invoices yet.` : `Stop "${row.name}" for ${row.customerName}? No more reminders. Its invoice history is kept.`)) return;
    act(row, () => deleteRecurring(row._id), unused ? "Deleted" : "Stopped");
  };

  const Actions = ({ row }) => {
    const busy = busyId === row._id;
    return (
      <div className="flex flex-wrap gap-1 md:flex-nowrap md:justify-end">
        {row.status === "setup" && <button className={`${btnSm} border-sky-300 text-sky-700 dark:text-sky-300`} onClick={() => setForm(row)}><Pencil className="h-3.5 w-3.5" />Set up</button>}
        {row.status === "active" && <>
          {/* Bright only when it's time to bill; still available early */}
          <button className={["overdue", "today", "soon"].includes(row.dueState) ? `${btnSm} border-emerald-400 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-700` : btnSm} onClick={() => setInvoicing(row)}><FileText className="h-3.5 w-3.5" />Create invoice</button>
          <button className={btnSm} disabled={busy} title="Pause (service on hold — no reminders)" onClick={() => act(row, () => setRecurringStatus(row._id, "paused"), "Paused. Reminders stop until you resume.")}><Pause className="h-3.5 w-3.5" /><span className="hidden sm:inline">Pause</span></button>
        </>}
        {row.status === "paused" && <button className={btnSm} disabled={busy} onClick={() => setResuming(row)}><Play className="h-3.5 w-3.5" />Resume</button>}
        {(row.status === "stopped" || row.status === "ended") && <button className={btnSm} disabled={busy} onClick={() => setForm({ ...row, _restart: true })}><Play className="h-3.5 w-3.5" />Restart</button>}
        {row.status !== "setup" && row.status !== "stopped" && row.status !== "ended" && <button className={btnSm} title="Edit" onClick={() => setForm(row)}><Pencil className="h-3.5 w-3.5" /></button>}
        {row.status !== "stopped" && row.status !== "ended" && <button className={btnSm} disabled={busy} title={row.source === "manual" && !row.history?.length ? "Delete" : "Stop"} onClick={() => stop(row)}><Square className="h-3.5 w-3.5" /></button>}
        <button className={btnSm} title="History" onClick={() => setOpen(open === row._id ? null : row._id)}><History className="h-3.5 w-3.5" /></button>
      </div>
    );
  };

  // Restarting a stopped/ended charge: edit it (new due date), then turn it back on.
  const onFormSaved = async (item) => {
    if (form?._restart && item?._id) {
      try { await setRecurringStatus(item._id, "active"); toast.success("Restarted"); }
      catch (e) { toast.error(errMsg(e, "Saved, but could not restart.")); }
    }
    load();
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input className={`${inputCls} pl-8`} placeholder="Search client or charge…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <button className={btnPrimary} onClick={() => setForm({})}><Plus className="h-4 w-4" />Add recurring charge</button>
      </div>

      {data && (
        <p className="mb-2 text-[12px] text-slate-500">
          {s.active || 0} active · about <b className="text-slate-700 dark:text-slate-200">{inr(Math.round(s.perMonth || 0))}</b> a month before GST
          {s.overdue ? <span className="text-red-600"> · {s.overdue} overdue</span> : null}
          {s.dueSoon ? <span className="text-amber-600"> · {s.dueSoon} due soon</span> : null}
        </p>
      )}
      {s.setup > 0 && filter !== "setup" && (
        <button onClick={() => setFilter("setup")} className="mb-3 flex w-full items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-left text-[13px] text-sky-800 dark:border-sky-900 dark:bg-sky-900/20 dark:text-sky-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {s.setup} recurring charge{s.setup === 1 ? "" : "s"} from converted quotations need{s.setup === 1 ? "s" : ""} setting up. Reminders start once {s.setup === 1 ? "it's" : "they're"} turned on.
        </button>
      )}

      <div className="mb-3 flex flex-wrap gap-1.5">
        {FILTERS.map((x) => (
          <button key={x.key} onClick={() => setFilter(x.key)}
            className={`rounded-full px-3 py-1 text-[12px] font-medium ${filter === x.key ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "border border-slate-300 text-slate-600 dark:border-[#2A3040] dark:text-slate-300"}`}>
            {x.label}
            {x.key === "due" && (s.overdue || 0) + (s.dueSoon || 0) ? ` (${(s.overdue || 0) + (s.dueSoon || 0)})` : ""}
            {x.key === "setup" && s.setup ? ` (${s.setup})` : ""}
          </button>
        ))}
      </div>

      {data === null ? <div className="py-10 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
        : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-[13px] text-slate-500 dark:border-[#2A3040]">
            <Repeat className="mx-auto mb-2 h-5 w-5 text-slate-400" />
            {filter === "live" && !qDeb ? "No recurring charges yet. Add one for a client who pays every month, quarter or year. Monthly lines on converted quotations appear here by themselves." : "Nothing here."}
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={row._id} className={`rounded-xl border bg-white p-3 dark:bg-[#0F141E] ${row.dueState === "overdue" ? "border-red-200 dark:border-red-900/60" : "border-slate-200 dark:border-[#1F2533]"}`}>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 md:flex md:items-center">
                  <div className="col-span-2 min-w-0 md:w-[21%]">
                    <div className="truncate font-semibold">{row.businessName || row.customerName}</div>
                    <div className="truncate text-[12px] text-slate-500">{row.businessName ? row.customerName : ""}{row.assignedToName ? `${row.businessName ? " · " : ""}Follow-up: ${row.assignedToName}` : ""}</div>
                  </div>
                  <div className="col-span-2 min-w-0 md:w-[20%]">
                    <div className="truncate text-[13px]">{row.name}</div>
                    <div className="text-[11px] text-slate-400">{CYCLES.find((c) => c.value === row.cycle)?.label}{row.source === "quotation" ? ` · from ${row.quotationNumber}` : ""}</div>
                    {row.servicePeriod && row.status !== "stopped" && row.status !== "ended" ? <div className="text-[11px] text-slate-500">Next: {row.servicePeriod.label}</div> : null}
                  </div>
                  <div className="md:w-[15%]">
                    <div className="text-[13px] font-semibold">{inr(row.totalWithGst)}</div>
                    <div className="text-[11px] text-slate-400">{inr(row.amount)}{row.gstPercent ? ` + ${row.gstPercent}% GST` : ""} / {cycleShort(row.cycle)}</div>
                  </div>
                  <div className="md:w-[13%]">
                    {row.status === "stopped" || row.status === "ended" ? <DueBadge row={row} /> : <>
                      <div className="text-[13px]"><span className="text-[11px] text-slate-400">Bill on </span>{fmtDate(row.nextDueDate)}</div>
                      <DueBadge row={row} />
                    </>}
                  </div>
                  <div className="col-span-2 md:ml-auto"><Actions row={row} /></div>
                </div>
                {open === row._id && (
                  <div className="mt-3 border-t border-slate-100 pt-2 dark:border-[#1A2030]">
                    {row.note ? <p className="mb-2 text-[12px] text-slate-500">{row.note}</p> : null}
                    {row.endDate ? <p className="mb-2 text-[12px] text-slate-500">Ends {fmtDate(row.endDate)}</p> : null}
                    <HistoryList row={row} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

      {form !== null && <ChargeForm initial={form?._id ? form : null} onClose={() => setForm(null)} onSaved={onFormSaved} />}
      {invoicing && <InvoiceForm row={invoicing} onClose={() => setInvoicing(null)} onDone={() => load()} />}
      {resuming && <ResumeForm row={resuming} onClose={() => setResuming(null)} onDone={() => load()} />}
    </div>
  );
}
