// src/finance/PmSyncBar.jsx — "Linked to project management" strip with the
// Sync from PM button. Renders nothing unless the PM link is on (Skyup only).
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { RefreshCw, Link2, AlertTriangle } from "lucide-react";
import { pmStatus, pmSync } from "./hrApi";

const when = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never");

export default function PmSyncBar({ onSynced, what = "employees, attendance and clients" }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pmStatus().then(setSt).catch(() => setSt({ enabled: false })); }, []);
  if (!st || !st.enabled) return null;

  const run = async () => {
    setBusy(true);
    try {
      const r = await pmSync();
      setSt(r);
      if (r.ok === false) toast.error(`Synced with problems — ${(r.errors || [])[0] || "see the note above"}`);
      else toast.success(r.summary ? `Synced — ${r.summary}` : "Synced from project management");
      onSynced?.(r);
    } catch (e) {
      const d = e?.response?.data;
      if (d && d.enabled) setSt(d);
      toast.error(d?.errors?.[0] || d?.message || "Sync failed — project management may be unreachable.");
      if (e?.response?.status === 207) onSynced?.(d);
    } finally { setBusy(false); }
  };

  return (
    <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[12.5px] ${st.lastOk === false ? "border-amber-300 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20" : "border-sky-200 bg-sky-50 dark:border-sky-900/40 dark:bg-sky-950/20"}`}>
      {st.lastOk === false ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" /> : <Link2 className="h-4 w-4 shrink-0 text-sky-600" />}
      <div className="min-w-0 flex-1">
        <b>Linked to project management</b> — {what} come from there.
        <span className="block text-[11.5px] text-slate-500">
          Last synced {when(st.lastSyncAt)}{st.lastBy ? ` (${st.lastBy})` : ""}{st.lastSummary ? ` · ${st.lastSummary}` : ""}. Syncs every night at 2:30 AM. Nothing is sent to project management automatically.
          {st.lastError ? <span className="block text-amber-700 dark:text-amber-300">{st.lastError}</span> : null}
        </span>
      </div>
      <button onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-sky-700 disabled:opacity-60">
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />{busy ? "Syncing…" : "Sync from PM"}
      </button>
    </div>
  );
}
