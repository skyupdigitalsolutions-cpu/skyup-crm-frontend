// src/finance/SalaryPage.jsx — Finance Dashboard → Salary slips. Create a slip for an employee, net auto-calculated,
// print/save as PDF (browser-side). Saved slips can be viewed, printed, edited and marked as emailed. `prefill` lets the Employees page open this with an employee selected.
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Plus, X, Loader2, Printer, Receipt, Pencil, Mail, Eye } from "lucide-react";
import { listEmployees, listSalary, createSalary, updateSalary, markSalaryEmailed, getCompanyDetails, pmStatus, pmAttendance } from "./hrApi";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-medium hover:bg-slate-50 dark:border-[#2A3040] dark:hover:bg-[#1A2030]";
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const monthLabel = (m) => { if (!m) return ""; const [y, mo] = m.split("-"); return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }); };
// IST month, so a slip made early on the 1st doesn't default to last month.
const thisMonth = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);
const NUM_KEYS = ["payDays", "lopDays", "basicSalary", "incentivePay", "travelAllowance", "otherEarnings", "lossOfPay", "professionalTax", "otherDeductions"];

// Prints ONLY the slip: copies it with the app's styles into its own window
// (window.print() on the page printed the list and the dialog around it).
function printSlip(name) {
  const el = document.getElementById("salary-slip-print");
  if (!el) return;
  const w = window.open("", "_blank");
  if (!w) { toast.error("Allow pop-ups for this site to print the slip."); return; }
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join("");
  w.document.open();
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${String(name || "Salary slip").replace(/[<>&]/g, "")}</title><base href="${location.origin}/">${styles}
<style>@page{size:A4;margin:12mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{background:#fff;margin:0;padding:16px}#salary-slip-print{max-width:760px;margin:0 auto}</style></head>
<body>${el.outerHTML}<script>window.onload=function(){setTimeout(function(){window.print();},400);};<\/script></body></html>`);
  w.document.close();
}
function Field({ label, children }) { return <label className="block"><span className="mb-1 block text-[12px] font-medium text-slate-600 dark:text-slate-300">{label}</span>{children}</label>; }

function Slip({ s, companyName }) {
  const E = (s.basicSalary || 0) + (s.incentivePay || 0) + (s.travelAllowance || 0) + (s.otherEarnings || 0);
  const D = (s.lossOfPay || 0) + (s.professionalTax || 0) + (s.otherDeductions || 0);
  return (
    <div id="salary-slip-print" className="rounded-lg border border-slate-300 bg-white text-slate-900">
      <div className="flex items-center justify-between bg-[#0b2b4a] px-5 py-4 text-white"><div className="text-[17px] font-extrabold">{companyName || "Company"}</div><div className="text-right text-[12px]">Salary Slip<div className="text-[14px] font-bold">{monthLabel(s.payMonth)}</div></div></div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 border-b-2 border-slate-200 px-5 py-3 text-[12.5px]">
        {[["Employee", s.employeeName], ["Designation", s.designation || "—"], ["Department", s.department || "—"], ["Bank A/C", s.bankAcNo || "—"], ["Pay Days", s.payDays ?? "—"], ["LOP Days", s.lopDays ?? 0]].map(([k, v]) => <div key={k} className="flex justify-between border-b border-dashed border-slate-200 py-1"><span className="text-slate-500">{k}</span><span className="font-semibold">{v}</span></div>)}
      </div>
      <div className="grid grid-cols-2">
        <div className="border-r border-slate-200"><h4 className="bg-slate-50 px-5 py-2 text-[12px] font-semibold uppercase tracking-wide">Earnings</h4><div className="px-5 py-2 text-[13px]">
          <Row k="Basic Salary" v={inr(s.basicSalary)} /><Row k="Incentive Pay" v={inr(s.incentivePay)} /><Row k="Travel Allowance" v={inr(s.travelAllowance)} />{s.otherEarnings ? <Row k="Other Earnings" v={inr(s.otherEarnings)} /> : null}<Row k="Total Earnings" v={inr(E)} total /></div></div>
        <div><h4 className="bg-slate-50 px-5 py-2 text-[12px] font-semibold uppercase tracking-wide">Deductions</h4><div className="px-5 py-2 text-[13px]">
          <Row k="Loss of Pay" v={inr(s.lossOfPay)} /><Row k="Professional Tax" v={inr(s.professionalTax)} />{s.otherDeductions ? <Row k="Other Deductions" v={inr(s.otherDeductions)} /> : null}<Row k="Total Deductions" v={inr(D)} total /></div></div>
      </div>
      <div className="flex items-center justify-between border-t-2 border-emerald-500 bg-emerald-50 px-5 py-3"><span className="text-[13px] text-emerald-800">Net Salary Payable</span><span className="text-[22px] font-extrabold text-emerald-800">{inr(E - D)}</span></div>
      <div className="px-5 py-3 text-[11px] text-slate-400">This is a computer-generated slip and needs no signature.</div>
    </div>
  );
}
function Row({ k, v, total }) { return <div className={`flex justify-between py-1.5 ${total ? "mt-1 border-t-2 border-slate-800 pt-2 font-bold" : "border-b border-dashed border-slate-200"}`}><span>{k}</span><span>{v}</span></div>; }

function SalaryForm({ employees, prefill, existing, companyName, pmOn, onClose, onSaved }) {
  const [f, setF] = useState(() => existing
    ? { employee: String(existing.employee || ""), payMonth: existing.payMonth, transactionId: existing.transactionId || "", ...Object.fromEntries(NUM_KEYS.map((k) => [k, existing[k] ?? ""])) }
    : { employee: prefill?._id || "", payMonth: thisMonth(), payDays: 30, lopDays: 0, basicSalary: "", incentivePay: "", travelAllowance: "", otherEarnings: "", lossOfPay: "", professionalTax: "", otherDeductions: "", transactionId: "" });
  const [busy, setBusy] = useState(false); const [saved, setSaved] = useState(null);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const [att, setAtt] = useState(null);        // attendance used to fill the slip (project management)
  const [attBusy, setAttBusy] = useState(false);
  const fillFromAttendance = async () => {
    setAttBusy(true);
    try {
      const { attendance: a } = await pmAttendance(f.employee, f.payMonth);
      const basic = Math.max(0, +f.basicSalary || 0);
      setF((p) => ({ ...p, payDays: a.payDays, lopDays: a.lopDays, lossOfPay: basic && a.lopDays ? Math.round((basic / a.daysInMonth) * a.lopDays) : p.lossOfPay }));
      setAtt(a);
      toast.success(`Filled from attendance: ${a.payDays} pay days, ${a.lopDays} LOP`);
    } catch (e) { toast.error(e?.response?.data?.message || "Could not read attendance from project management."); }
    finally { setAttBusy(false); }
  };
  const emp = useMemo(() => employees.find((e) => e._id === f.employee), [employees, f.employee]);
  // Inactive staff stay out of the list, except the one this slip is for.
  const choices = useMemo(() => employees.filter((e) => e.active !== false || e._id === f.employee), [employees, f.employee]);
  const numbers = Object.fromEntries(NUM_KEYS.map((k) => [k, Math.max(0, +f[k] || 0)]));
  const preview = existing ? { ...existing, ...numbers, transactionId: f.transactionId }
    : { ...f, ...numbers, employeeName: emp?.name || "—", designation: emp?.designation, department: emp?.department, bankAcNo: emp?.bankAcNo };
  const net = (numbers.basicSalary + numbers.incentivePay + numbers.travelAllowance + numbers.otherEarnings) - (numbers.lossOfPay + numbers.professionalTax + numbers.otherDeductions);
  const save = async () => {
    if (!f.employee) { toast.error("Select an employee."); return; }
    if (!f.payMonth) { toast.error("Select the pay month."); return; }
    if (net < 0) { toast.error("Deductions are more than earnings — check the amounts."); return; }
    setBusy(true);
    try {
      const body = { ...numbers, transactionId: f.transactionId };
      const res = existing ? await updateSalary(existing._id, body) : await createSalary({ ...body, employee: f.employee, payMonth: f.payMonth });
      setSaved(res.salary); toast.success(existing ? "Salary slip updated" : "Salary slip created"); onSaved?.();
    } catch (e) { toast.error(e?.response?.data?.message || "Could not save."); } finally { setBusy(false); }
  };
  const nums = [["payDays", "Pay days"], ["lopDays", "LOP days"], ["basicSalary", "Basic Salary"], ["incentivePay", "Incentive Pay"], ["travelAllowance", "Travel Allowance"], ["otherEarnings", "Other Earnings"], ["lossOfPay", "Loss of Pay (₹)"], ["professionalTax", "Professional Tax"], ["otherDeductions", "Other Deductions"]];
  if (saved) return <SlipView slip={saved} companyName={companyName} onClose={onClose} onChanged={onSaved} />;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl dark:bg-[#0F141E]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><h3 className="text-[15px] font-semibold">{existing ? `Edit slip — ${existing.employeeName}, ${monthLabel(existing.payMonth)}` : "Generate salary slip"}</h3><button onClick={onClose} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]"><X className="h-4 w-4" /></button></div>
        {pmOn && emp?.pmUserId && (
          <div className="mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12.5px] dark:border-sky-900/40 dark:bg-sky-950/20">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1">Pay days and loss of pay can be filled from this employee's attendance in project management.</span>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-sky-700 disabled:opacity-60" disabled={attBusy || !f.payMonth} onClick={fillFromAttendance}>
                {attBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Fill from attendance
              </button>
            </div>
            {att && (
              <p className="mt-1.5 text-[11.5px] text-slate-600 dark:text-slate-300">
                {monthLabel(att.month)}: {att.workingDays} working days · {att.present} present{att.late ? ` (${att.late} late)` : ""} · {att.halfDay} half-day · {att.paidLeave} paid leave · {att.unpaidLeave} unpaid leave · {att.absent} absent.
                {" "}Loss of pay = absent + unpaid leave + ½ × half-days = <b>{att.lopDays}</b> day(s); pay days = {att.daysInMonth} − {att.lopDays} = <b>{att.payDays}</b>.
                {att.lopDays && +f.basicSalary ? <> Loss of pay amount = basic ÷ {att.daysInMonth} × {att.lopDays}.</> : null}
                {!att.complete && <span className="block text-amber-700 dark:text-amber-300">This month isn't over yet — the numbers only cover days up to today.</span>}
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Employee *"><select className={inputCls} value={f.employee} disabled={!!existing} onChange={(e) => set("employee", e.target.value)}><option value="">Select…</option>{choices.map((e) => <option key={e._id} value={e._id}>{e.name}{e.active === false ? " (inactive)" : ""}</option>)}</select></Field>
          <Field label="Pay month *"><input type="month" className={inputCls} value={f.payMonth} disabled={!!existing} onChange={(e) => set("payMonth", e.target.value)} /></Field>
          {nums.map(([k, label]) => <Field key={k} label={label}><input type="number" min="0" className={inputCls} value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>)}
          <Field label="Transaction ID"><input className={inputCls} value={f.transactionId} onChange={(e) => set("transactionId", e.target.value)} /></Field>
        </div>
        <div className="mt-4 rounded-lg border border-slate-200 p-2 dark:border-[#2A3040]"><p className="mb-1 px-1 text-[11px] text-slate-400">Live preview</p><Slip s={preview} companyName={companyName} /></div>
        <div className="mt-4 flex justify-end gap-2"><button className={btnGhost} onClick={onClose}>Cancel</button><button className={btnPrimary} disabled={busy} onClick={save}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}{existing ? "Save changes" : "Create slip"}</button></div>
      </div>
    </div>
  );
}

// A saved slip: print it, mark it emailed, or edit the amounts.
function SlipView({ slip, companyName, onClose, onEdit, onChanged }) {
  const [s, setS] = useState(slip);
  const [busy, setBusy] = useState(false);
  const markEmailed = async () => {
    setBusy(true);
    try { const r = await markSalaryEmailed(s._id); setS(r.salary); toast.success("Marked as emailed"); onChanged?.(); }
    catch (e) { toast.error(e?.response?.data?.message || "Could not update."); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl dark:bg-[#0F141E]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><h3 className="text-[15px] font-semibold">Salary slip — {s.employeeName}, {monthLabel(s.payMonth)}</h3><button onClick={onClose} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]"><X className="h-4 w-4" /></button></div>
        <Slip s={s} companyName={companyName} />
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-[12px] text-slate-500">{s.emailSent ? `Emailed${s.emailSentAt ? ` on ${new Date(s.emailSentAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}` : ""}` : "Not emailed yet"}</span>
          {onEdit && <button className={btnGhost} onClick={() => onEdit(s)}><Pencil className="h-4 w-4" />Edit</button>}
          {!s.emailSent && <button className={btnGhost} disabled={busy} onClick={markEmailed}><Mail className="h-4 w-4" />Mark as emailed</button>}
          <button className={btnPrimary} onClick={() => printSlip(`Salary slip - ${s.employeeName} - ${monthLabel(s.payMonth)}`)}><Printer className="h-4 w-4" />Print / Save as PDF</button>
        </div>
      </div>
    </div>
  );
}

export default function SalaryPage({ prefillEmployee, clearPrefill }) {
  const [employees, setEmployees] = useState([]);
  const [slips, setSlips] = useState(null);
  const [form, setForm] = useState(prefillEmployee || null);   // null | {} | employee (new slip for them)
  const [editing, setEditing] = useState(null);                 // saved slip being edited
  const [viewing, setViewing] = useState(null);                 // saved slip being viewed
  const [companyName, setCompanyName] = useState("");
  const [pmOn, setPmOn] = useState(false);
  const load = async () => { try { const [e, s] = await Promise.all([listEmployees(), listSalary()]); setEmployees(e.employees || []); setSlips(s.salaries || []); } catch { setSlips([]); toast.error("Could not load."); } };
  useEffect(() => { load(); getCompanyDetails().then((c) => setCompanyName(c.name || "")).catch(() => {}); pmStatus().then((s) => setPmOn(!!s.enabled)).catch(() => {}); }, []);
  useEffect(() => { if (prefillEmployee) setForm(prefillEmployee); }, [prefillEmployee]);
  return (
    <div>
      <div className="mb-3 flex items-center justify-between"><h3 className="text-[14px] font-semibold">Salary slips</h3><button className={btnPrimary} onClick={() => setForm({})}><Plus className="h-4 w-4" />Generate slip</button></div>
      {slips === null ? <div className="py-10 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
        : slips.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-[13px] text-slate-500 dark:border-[#2A3040]">No salary slips yet.</div>
        : (<div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#1F2533]"><table className="w-full text-[13px]"><thead className="bg-slate-50 text-left text-[12px] text-slate-500 dark:bg-[#141925]"><tr><th className="px-3 py-2">Employee</th><th className="px-3 py-2">Month</th><th className="px-3 py-2">Net</th><th className="px-3 py-2">Emailed</th><th className="px-3 py-2"></th></tr></thead><tbody>
          {slips.map((s) => <tr key={s._id} onClick={() => setViewing(s)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-[#1A2030] dark:hover:bg-[#141925]"><td className="px-3 py-2 font-semibold">{s.employeeName}</td><td className="px-3 py-2">{monthLabel(s.payMonth)}</td><td className="px-3 py-2 font-semibold">{inr(s.netSalary)}</td><td className="px-3 py-2">{s.emailSent ? "Yes" : "—"}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right"><button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="View / print" onClick={(e) => { e.stopPropagation(); setViewing(s); }}><Eye className="h-4 w-4" /></button><button className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Edit" onClick={(e) => { e.stopPropagation(); setEditing(s); }}><Pencil className="h-4 w-4" /></button></td></tr>)}
        </tbody></table></div>)}
      {form !== null && <SalaryForm employees={employees} prefill={form} companyName={companyName} pmOn={pmOn} onClose={() => { setForm(null); clearPrefill?.(); }} onSaved={load} />}
      {editing && <SalaryForm key={editing._id} employees={employees} existing={editing} companyName={companyName} pmOn={pmOn} onClose={() => setEditing(null)} onSaved={load} />}
      {viewing && <SlipView key={viewing._id} slip={viewing} companyName={companyName} onClose={() => setViewing(null)} onChanged={load} onEdit={(s) => { setViewing(null); setEditing(s); }} />}
    </div>
  );
}
