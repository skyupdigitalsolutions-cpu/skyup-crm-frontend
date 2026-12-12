// src/finance/FinanceHome.jsx — the Finance Panel's tabbed home: Invoices, Recurring billing, Vouchers, Employees, Salary, Tools, Credentials, Notes.
// Keeps the working FinanceDashboard (invoices) untouched and adds the new HR pages as sibling tabs.
import { useEffect, useState } from "react";
import { Receipt, Users, Wallet, Wrench, StickyNote, FileText, KeyRound, Repeat } from "lucide-react";
import FinanceDashboard from "../components/FinanceDashboard";
import EmployeesPage from "./EmployeesPage";
import SalaryPage from "./SalaryPage";
import ToolsPage from "./ToolsPage";
import NotesPage from "./NotesPage";
import VouchersPage from "./VouchersPage";
import CredentialsPage from "./CredentialsPage";
import RecurringPage from "./RecurringPage";
import { listRecurring } from "./hrApi";
import financeApi from "./financeApi";

const TABS = [
  { key: "invoices", label: "Invoices", icon: Receipt },
  { key: "recurring", label: "Recurring billing", icon: Repeat },
  { key: "vouchers", label: "Payment vouchers", icon: FileText },
  { key: "employees", label: "Employees", icon: Users },
  { key: "salary", label: "Salary slips", icon: Wallet },
  { key: "tools", label: "Tools & Services", icon: Wrench },
  { key: "credentials", label: "Credentials", icon: KeyRound },
  { key: "notes", label: "Notes", icon: StickyNote },
];

export default function FinanceHome() {
  const [tab, setTab] = useState("invoices");
  const [salaryPrefill, setSalaryPrefill] = useState(null);   // employee → open salary form
  const goSalaryFor = (emp) => { setSalaryPrefill(emp); setTab("salary"); };
  // Badge on "Recurring billing": charges due / overdue / waiting for setup
  const [recurringCount, setRecurringCount] = useState(0);
  useEffect(() => {
    listRecurring().then((d) => { const x = d.summary || {}; setRecurringCount((x.overdue || 0) + (x.dueSoon || 0) + (x.setup || 0)); }).catch(() => {});
  }, []);

  return (
    <div>
      <nav className="mb-4 flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 dark:border-[#1F2533]">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${tab === key ? "bg-emerald-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1A2030]"}`}>
            <Icon className="h-4 w-4" />{label}
            {key === "recurring" && recurringCount > 0 && (
              <span className={`ml-0.5 rounded-full px-1.5 text-[11px] font-bold ${tab === key ? "bg-white/25 text-white" : "bg-amber-500 text-white"}`}>{recurringCount}</span>
            )}
          </button>
        ))}
      </nav>

      {tab === "invoices" && <FinanceDashboard embedded basePath="" client={financeApi} />}
      {tab === "employees" && <EmployeesPage onGenerateSalary={goSalaryFor} />}
      {tab === "salary" && <SalaryPage prefillEmployee={salaryPrefill} clearPrefill={() => setSalaryPrefill(null)} />}
      {tab === "tools" && <ToolsPage />}
      {tab === "notes" && <NotesPage />}
      {tab === "vouchers" && <VouchersPage />}
      {tab === "credentials" && <CredentialsPage />}
      {tab === "recurring" && <RecurringPage onCountChange={setRecurringCount} />}
    </div>
  );
}
