import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import api from "../data/axiosConfig";
import LeadJourneyDrawer from "./LeadJourneyDrawer";
import ClientMeetingTab from "./ClientMeetingTab";
import QualificationScore from "./QualificationScore";
import CRMEncryption from "../utils/CRMEncryption";
import { getRole } from "../data/dataService";
import useEntitlements from "../hooks/useEntitlements";
import { requestUpgrade, handlePlanError } from "../utils/upgrade";
import { normalizePhone } from "../utils/normalizePhone";
import { getLeadDisplayStatus, statusConfigFor, statusDisplayLabel, temperatureStyle, outcomeStyle } from "../utils/statusConfig";
// Company customization (Customize CRM): statuses, qualities, sources, fields, workflows.
import useCustomization from "../hooks/useCustomization";
import { ImportAssignmentChooser, UnassignedLeadsModal, AssignmentSettingsModal, useAssignmentOptions, EmployeePickerModal } from "./LeadAssignment";
import { AdminExportButton, ExportRequestsModal, usePendingExportCount } from "./LeadExport";
import { useLocation, useNavigate } from "react-router-dom";
import CustomFieldsEditor from "./CustomFieldsEditor";
import { missingRequiredCustomFields } from "../utils/customFields";
import {
  statusCategory, activeStatuses, activeTemperatures, getCustomization, list as custList,
  activeCustomFields, outcomeLabel,
} from "../data/customizationStore";
import { fetchAllPages } from "../utils/fetchAllPages";
import { LanguageFilter, LeadLanguageBadge } from "./LanguageControls";
import RecordingAudio from "./RecordingAudio";
import QuotationModal from "./QuotationModal";
import { scrollPageTop } from "../utils/scrollTop";
import {
  RefreshCw,
  Plus,
  Upload,
  Download,
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  AlertTriangle,
  AlertCircle,
  Mic,
  Sparkles,
  Loader2,
  Eye,
  User,
  Clock,
  RotateCcw,
  Filter,
  Megaphone,
  Lock,
  FileText,
} from "lucide-react";

const crm = new CRMEncryption();

const BACKEND_ROOT = import.meta.env.VITE_API_URL.replace(/\/api$/, "")
   

// ── Phone masking utility ─────────────────────────────────────────────────────
function maskPhone(phone, isSuperAdmin) {
  if (!phone) return "—";
  if (isSuperAdmin) return phone;
  const str = String(phone);
  if (str.length <= 2) return "••••••••";
  return "•".repeat(str.length - 2) + str.slice(-2);
}

// ── Email masking utility ──────────────────────────────────────────────────────
function maskEmail(email, isSuperAdmin) {
  if (!email) return null;
  if (isSuperAdmin) return email;
  const atIdx = email.indexOf("@");
  if (atIdx < 0) return "•".repeat(8);
  const local  = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  let maskedLocal;
  if (local.length <= 2) {
    maskedLocal = "•".repeat(local.length);
  } else {
    const mid = Math.max(1, local.length - 4);
    maskedLocal = local.slice(0, 2) + "•".repeat(mid) + local.slice(-2);
  }
  const dotIdx = domain.lastIndexOf(".");
  const maskedDomain = dotIdx > 0
    ? "•".repeat(dotIdx) + domain.slice(dotIdx)
    : "•".repeat(domain.length);
  return `${maskedLocal}@${maskedDomain}`;
}

const SENTIMENT_STYLE = {
  Positive: { bg: "bg-emerald-50 dark:bg-emerald-900/20", text: "text-emerald-600 dark:text-emerald-400" },
  Neutral:  { bg: "bg-slate-100 dark:bg-slate-800",       text: "text-slate-500 dark:text-slate-400" },
  Negative: { bg: "bg-red-50 dark:bg-red-900/20",         text: "text-red-500 dark:text-red-400" },
};
const TEMP_STYLE = {
  Hot:  { bg: "bg-orange-50 dark:bg-orange-900/20", text: "text-orange-600 dark:text-orange-400", dot: "bg-orange-500" },
  Warm: { bg: "bg-yellow-50 dark:bg-yellow-900/20", text: "text-yellow-600 dark:text-yellow-500", dot: "bg-yellow-400" },
  Cold: { bg: "bg-blue-50 dark:bg-blue-900/20",     text: "text-blue-500 dark:text-blue-400",     dot: "bg-blue-400" },
};

// Lead sources come from Customize CRM → Dropdown Lists ("Other" always allows a custom value).
const allSources = () => { const l = custList("sources"); return l.includes("Other") ? l : [...l, "Other"]; };

function normalizeMobile(val) {
  return normalizePhone(val);
}
function canonicalPhone(val) {
  let n = String(val || "").replace(/\D/g, "");
  if (n.startsWith("0")) n = n.slice(1);
  if (n.startsWith("91") && n.length > 10) n = n.slice(2);
  return n;
}
function daysSince(iso) {
  if (!iso) return null;
  const days = Math.floor((Date.now() - new Date(iso)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "1d ago";
  if (days < 30)  return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

// ── Badges ────────────────────────────────────────────────────────────────────
function StatusBadge({ lead, status }) {
  let label, config;
  if (lead) {
    ({ label, config } = getLeadDisplayStatus(lead));
  } else {
    config = statusConfigFor(status);
    label  = statusDisplayLabel(status || "New");
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[13px] font-semibold ${config.bg} ${config.text}`}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: config.dot }} />
      {label}
    </span>
  );
}
function TempBadge({ temp }) {
  if (!temp) return null;
  const s = temperatureStyle(temp); // company colour + renamed label
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[13px] font-semibold ${s.bg} ${s.text}`}>
      {s.label || temp}
    </span>
  );
}

// ── TranscriptionPanel ────────────────────────────────────────────────────────
// Flow:
//   not in plan        → locked button → "Upgrade to unlock" popup
//   pending            → "AI Transcribe & Summarize"
//   processing         → spinner (polls)
//   done + summary     → AI summary card (+ full transcript)
//   done, no summary   → transcript + "Generate AI summary" (or unlock / limit prompt)
//   monthly limit hit  → popup explaining the limit (upgrade / buy add-on)
function TranscriptionPanel({ callLogId, recording, contactName }) {
  const { hasFeature } = useEntitlements();
  const canTranscribe = hasFeature("call-transcription");
  const canSummarize  = hasFeature("ai-summary");
  const [status,     setStatus]     = useState(recording.transcribeStatus || "pending");
  const [transcript, setTranscript] = useState(recording.transcript || null);
  const [summary,    setSummary]    = useState(recording.summary    || null);
  const [skipReason, setSkipReason] = useState(null);
  const [summarizing, setSummarizing] = useState(false);
  const [expanded,   setExpanded]   = useState(false);
  const [error,      setError]      = useState(null);
  const recId = recording._id;
  const TX = { featureKey: "callTranscription", label: "Call Transcription" };
  const SUM = { featureKey: "aiSummary", label: "AI Call Summary" };

  useEffect(() => {
    if (status !== "processing") return;
    const interval = setInterval(async () => {
      try {
        const res = await api.get(`/transcription/mobile/${callLogId}/${recId}`);
        const s = res.data.transcribeStatus;
        setStatus(s);
        if (s === "done") {
          setTranscript(res.data.transcript);
          setSummary(res.data.summary);
          clearInterval(interval);
        } else if (s === "failed") {
          setError("Transcription failed. Please try again, or contact support if it persists.");
          clearInterval(interval);
        }
      } catch (e) {
        if (e?.response?.status === 403) { setStatus("pending"); clearInterval(interval); }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [status, callLogId, recId]);

  const handleTranscribe = async () => {
    if (!canTranscribe) { requestUpgrade(TX); return; }
    setStatus("processing");
    setError(null);
    try {
      const res = await api.post(`/transcription/mobile/${callLogId}/${recId}`, {
        contactName: contactName || "the customer",
      });
      setStatus("done");
      setTranscript(res.data.transcript);
      setSummary(res.data.summary);
      setSkipReason(res.data.summarySkippedReason || null);
    } catch (e) {
      if (handlePlanError(e, TX)) { setStatus("pending"); return; }
      setStatus("failed");
      setError(e.response?.data?.message || "Transcription failed.");
    }
  };

  // Transcript exists, summary missing → summary-only run (audio isn't re-billed).
  const handleSummarize = async () => {
    if (!canSummarize) { requestUpgrade(SUM); return; }
    setSummarizing(true);
    setError(null);
    try {
      const res = await api.post(`/transcription/mobile/${callLogId}/${recId}`, { contactName: contactName || "the customer" });
      setSummary(res.data.summary || null);
      if (!res.data.summary) setError("Summary could not be generated. Try again.");
      else setExpanded(true);
    } catch (e) {
      if (!handlePlanError(e, SUM)) setError(e.response?.data?.message || "Summary failed.");
    } finally {
      setSummarizing(false);
    }
  };

  if (status === "pending") {
    return (
      <div className="mt-2">
        <button
          onClick={handleTranscribe}
          title={canTranscribe ? undefined : "Not in your plan — upgrade to unlock"}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition ${canTranscribe
            ? "bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB] hover:bg-[#DBEAFE]"
            : "bg-[#F1F4FF] dark:bg-[#1A1D27] text-[#8B92A9] border border-dashed border-amber-300 hover:text-amber-600"}`}
        >
          {canTranscribe ? <Sparkles className="w-3 h-3" /> : <Lock className="w-3 h-3 text-amber-500" />}
          AI Transcribe &amp; Summarize
          {!canTranscribe && <span className="text-[10px] font-bold uppercase tracking-wide text-amber-600 ml-1">Upgrade</span>}
        </button>
      </div>
    );
  }

  if (status === "processing") {
    return (
      <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F1F4FF] dark:bg-[#1A2540]">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
        <span className="text-[13px] text-[#2563EB] font-medium">Transcribing &amp; summarizing…</span>
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className="mt-2 space-y-1.5">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-900/20">
          <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
          <span className="text-[13px] text-red-500">{error || "Transcription failed."}</span>
        </div>
        <button onClick={handleTranscribe} className="text-[13px] text-[#2563EB] underline pl-1">Retry</button>
      </div>
    );
  }

  // ── Done, but no AI summary (not in plan / quota used / failed) ───────────
  if (!summary) {
    const limitHit = skipReason === "limit_reached";
    return (
      <div className="mt-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-[#F8F9FC] dark:bg-[#13161E]">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#4B5168] dark:text-[#9DA3BB]">
            <Check className="w-3.5 h-3.5 text-emerald-500" /> Transcript ready
          </span>
          <button
            onClick={handleSummarize}
            disabled={summarizing}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition disabled:opacity-60 ${canSummarize
              ? "bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB] hover:bg-[#DBEAFE]"
              : "bg-white dark:bg-[#1A1D27] text-[#8B92A9] border border-dashed border-amber-300 hover:text-amber-600"}`}
          >
            {summarizing ? <Loader2 className="w-3 h-3 animate-spin" /> : canSummarize ? <Sparkles className="w-3 h-3" /> : <Lock className="w-3 h-3 text-amber-500" />}
            {summarizing ? "Summarizing…" : canSummarize ? (limitHit ? "Generate AI summary (limit reached)" : "Generate AI summary") : "Unlock AI summary"}
          </button>
        </div>
        {error && <p className="px-3 pt-2 text-[12px] text-red-500">{error}</p>}
        {transcript && (
          <div className="px-3 py-2.5 bg-white dark:bg-[#13161E]">
            <details className="group">
              <summary className="cursor-pointer text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest select-none list-none flex items-center gap-1">
                <ChevronRight className="w-3 h-3 group-open:rotate-90 transition-transform" />
                Full Transcript
              </summary>
              <div className="mt-2 max-h-40 overflow-y-auto">
                <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed whitespace-pre-wrap font-mono bg-[#F8F9FC] dark:bg-[#0D0F14] rounded-lg px-3 py-2">{transcript}</p>
              </div>
            </details>
          </div>
        )}
      </div>
    );
  }

  const sent      = summary?.sentiment;
  const temp      = summary?.suggestedTemp;
  const sentStyle = SENTIMENT_STYLE[sent] || SENTIMENT_STYLE.Neutral;
  const tempStyle = TEMP_STYLE[temp];

  return (
    <div className="mt-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] overflow-hidden">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center justify-between px-3 py-2.5 bg-[#F1F4FF] dark:bg-[#1A2540] hover:bg-[#EEF3FF] transition"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
          <span className="text-[13px] font-bold text-[#2563EB]">AI Summary</span>
          {sent && (
            <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full ${sentStyle.bg} ${sentStyle.text}`}>{sent}</span>
          )}
          {temp && tempStyle && (
            <span className={`flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full ${tempStyle.bg} ${tempStyle.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${tempStyle.dot}`} />
              {temp}
            </span>
          )}
        </div>
        <ChevronDown className={`w-3.5 h-3.5 text-[#8B92A9] transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <div className="px-3 py-3 space-y-3 bg-white dark:bg-[#13161E]">
          {summary?.summary && (
            <div>
              <p className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1">Summary</p>
              <p className="text-[14px] text-[#4B5168] dark:text-white leading-relaxed">{summary.summary}</p>
            </div>
          )}
          {Array.isArray(summary?.keyPoints) && summary.keyPoints.length > 0 && (
            <div>
              <p className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1">Key Points</p>
              <ul className="space-y-1">
                {summary.keyPoints.map((pt, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[14px] text-[#4B5168] dark:text-white">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#2563EB] shrink-0" />
                    {pt}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {summary?.nextAction && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[#F0FDF4] dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/30">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-[12px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide mb-0.5">Next Action</p>
                <p className="text-[14px] text-emerald-700 dark:text-emerald-300">{summary.nextAction}</p>
              </div>
            </div>
          )}
          {transcript && (
            <details className="group">
              <summary className="cursor-pointer text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest select-none list-none flex items-center gap-1">
                <ChevronRight className="w-3 h-3 group-open:rotate-90 transition-transform" />
                Full Transcript
              </summary>
              <div className="mt-2 max-h-40 overflow-y-auto">
                <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed whitespace-pre-wrap font-mono bg-[#F8F9FC] dark:bg-[#0D0F14] rounded-lg px-3 py-2">
                  {transcript}
                </p>
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ── LeadCombinedSummaryPanel ──────────────────────────────────────────────────
function LeadCombinedSummaryPanel({ leadId }) {
  const [open,    setOpen]    = useState(false);
  const [loading, setLoading] = useState(false);
  const [data,    setData]    = useState(null);
  const [error,   setError]   = useState(null);

  const { hasFeature } = useEntitlements();
  const canSummarize = hasFeature("ai-summary");
  const SUM = { featureKey: "aiSummary", label: "Lead AI Summary" };

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/transcription/lead/${leadId}/summary`);
      setData(res.data);
    } catch (e) {
      if (handlePlanError(e, { featureKey: "aiSummary", label: "Lead AI Summary" })) { setOpen(false); return; }
      setError(e.response?.data?.message || "Failed to generate combined summary.");
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  const handleToggle = () => {
    if (!canSummarize) { requestUpgrade(SUM); return; }
    const next = !open;
    setOpen(next);
    if (next && !data && !loading) fetchSummary();
  };

  const cs        = data?.combinedSummary;
  const sent      = cs?.overallSentiment;
  const temp      = cs?.suggestedTemp;
  const sentStyle = SENTIMENT_STYLE[sent] || SENTIMENT_STYLE.Neutral;
  const tempStyle = TEMP_STYLE[temp];

  return (
    <div className="rounded-xl border border-violet-200 dark:border-violet-800/50 overflow-hidden">
      <button
        onClick={handleToggle}
        className="w-full flex items-center justify-between px-4 py-3 bg-violet-50 dark:bg-violet-950/30 hover:bg-violet-100 dark:hover:bg-violet-950/50 transition"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
          <span className="text-[14px] font-bold text-violet-700 dark:text-violet-300">Lead AI Summary</span>
          {!canSummarize && (
            <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/10 text-amber-600">
              <Lock className="w-2.5 h-2.5" /> Upgrade
            </span>
          )}
          <span className="text-[12px] text-violet-500 dark:text-violet-400">
            {data ? `${data.summarizedCalls} call${data.summarizedCalls !== 1 ? "s" : ""} combined` : "All transcribed calls combined"}
          </span>
          {sent && (
            <span className={`text-[12px] font-semibold px-2 py-0.5 rounded-full ${sentStyle.bg} ${sentStyle.text}`}>{sent}</span>
          )}
          {temp && tempStyle && (
            <span className={`flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-full ${tempStyle.bg} ${tempStyle.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${tempStyle.dot}`} />
              {temp}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {open && !loading && (
            <button
              onClick={e => { e.stopPropagation(); fetchSummary(); }}
              className="w-5 h-5 flex items-center justify-center rounded text-violet-500 hover:bg-violet-200 dark:hover:bg-violet-900/40 transition"
              title="Refresh summary"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-violet-400 transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
      </button>

      {open && (
        <div className="px-4 py-4 bg-white dark:bg-[#1A1D27] space-y-3">
          {loading && (
            <div className="flex items-center gap-2 py-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-500" />
              <span className="text-[14px] text-violet-500 font-medium">Generating combined summary…</span>
            </div>
          )}
          {error && !loading && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 dark:bg-red-900/20">
                <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span className="text-[14px] text-red-500">{error}</span>
              </div>
              <button onClick={fetchSummary} className="text-[14px] text-violet-600 underline pl-1">Retry</button>
            </div>
          )}
          {data && !cs && !loading && !error && (
            <div className="flex items-start gap-2 px-3 py-3 rounded-lg bg-[#F8F9FC] dark:bg-[#13161E] border border-[#E4E7EF] dark:border-[#262A38]">
              <Mic className="w-3.5 h-3.5 text-[#8B92A9] shrink-0 mt-0.5" />
              <div>
                <p className="text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">{data.message}</p>
                <p className="text-[12px] text-[#8B92A9] mt-1">
                  {data.totalCalls} call{data.totalCalls !== 1 ? "s" : ""} logged · 0 transcribed
                </p>
              </div>
            </div>
          )}
          {cs && !loading && !error && (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12px] font-semibold px-2.5 py-1 rounded-lg bg-[#F1F4FF] dark:bg-[#1E2130] text-[#4B5168] dark:text-[#9DA3BB]">
                  {data.totalCalls} total call{data.totalCalls !== 1 ? "s" : ""}
                </span>
                <span className="text-[12px] font-semibold px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-violet-950/30 text-violet-600 dark:text-violet-400">
                  {data.summarizedCalls} transcribed &amp; summarised
                </span>
              </div>
              {cs.overallSummary && (
                <div>
                  <p className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Overall Summary</p>
                  <p className="text-[15px] text-[#4B5168] dark:text-[#9DA3BB] leading-relaxed">{cs.overallSummary}</p>
                </div>
              )}
              {cs.relationshipStatus && (
                <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-[#EEF3FF] dark:bg-[#1A2540]">
                  <User className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[12px] font-bold text-[#2563EB] dark:text-[#4F8EF7] uppercase tracking-wide mb-0.5">Relationship Status</p>
                    <p className="text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">{cs.relationshipStatus}</p>
                  </div>
                </div>
              )}
              {Array.isArray(cs.keyInsights) && cs.keyInsights.length > 0 && (
                <div>
                  <p className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Key Insights</p>
                  <ul className="space-y-1.5">
                    {cs.keyInsights.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2 text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0" />
                        {pt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {cs.recommendedNextAction && (
                <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-[#F0FDF4] dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/30">
                  <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-[12px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide mb-0.5">Recommended Next Action</p>
                    <p className="text-[14px] text-emerald-700 dark:text-emerald-300">{cs.recommendedNextAction}</p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── RecordingsTab ─────────────────────────────────────────────────────────────
function RecordingsTab({ lead }) {
  const [callLogs, setCallLogs] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState(null);

  const fetchCallLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/call-logs/recordings?page=1&limit=200");
      const all = res.data.recordings || [];
      const phone6 = lead.phone ? lead.phone.replace(/\D/g, "").slice(-6) : null;
      const matched = all.filter(r => {
        const byId    = r.matchedLead && String(r.matchedLead._id) === String(lead.id);
        const byPhone = phone6 && r.phoneNumber &&
          r.phoneNumber.replace(/\D/g, "").endsWith(phone6);
        return byId || byPhone;
      });
      setCallLogs(matched);
    } catch (e) {
      setError(e.response?.data?.message || "Failed to load recordings.");
    } finally {
      setLoading(false);
    }
  }, [lead.id, lead.phone]);

  useEffect(() => { fetchCallLogs(); }, [fetchCallLogs]);

  const audioUrl = (url) => {
    if (!url) return null;
    if (url.startsWith("http")) return url;
    return `${BACKEND_ROOT}${url}`;
  };
  const fmtDuration = (sec) => {
    if (!sec) return "—";
    const m = Math.floor(sec / 60), s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };
  const callTypeColor = (type) => ({
    incoming: "#059669",
    outgoing: "#2563EB",
    missed:   "#EF4444",
    rejected: "#F59E0B",
    blocked:  "#64748B",
  }[type] || "#8B92A9");

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-[#8B92A9]">
        <Loader2 className="w-5 h-5 animate-spin text-[#2563EB]" />
        <span className="text-[15px]">Loading recordings…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-12 gap-3">
        <p className="text-[15px] text-red-500">{error}</p>
        <button onClick={fetchCallLogs} className="text-[14px] text-[#2563EB] underline">Retry</button>
      </div>
    );
  }
  if (callLogs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 px-6 text-center">
        <Mic className="w-10 h-10 text-[#E4E7EF] dark:text-[#262A38]" />
        <p className="text-[15px] font-semibold text-[#4B5168] dark:text-white">No recordings found</p>
        <p className="text-[13px] text-[#8B92A9]">
          Recordings upload automatically from the mobile app after calls.
        </p>
        <button
          onClick={fetchCallLogs}
          className="mt-1 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7EF] dark:border-[#262A38] text-[14px] font-semibold text-[#4B5168] dark:text-white hover:border-[#2563EB] hover:text-[#2563EB] transition"
        >
          <RotateCcw className="w-3 h-3" />
          Refresh
        </button>
      </div>
    );
  }

  return (
    <div className="px-6 py-4 space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-bold text-[#8B92A9] dark:text-gray-400 uppercase tracking-widest">
          {callLogs.length} Call Log{callLogs.length > 1 ? "s" : ""} with Recordings
        </p>
        <button
          onClick={fetchCallLogs}
          className="w-6 h-6 flex items-center justify-center rounded-lg bg-[#F1F4FF] dark:bg-[#1E2130] text-[#2563EB] hover:bg-[#EEF3FF] transition"
          title="Refresh"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {callLogs.map((log, li) => (
        <div key={log._id || li} className="rounded-xl border border-[#E4E7EF] dark:border-[#262A38] overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2.5 bg-[#F8F9FC] dark:bg-[#13161E] border-b border-[#E4E7EF] dark:border-[#262A38]">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-md bg-violet-100 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 flex items-center justify-center text-[12px] font-black shrink-0">
                {li + 1}
              </span>
              <div>
                <p className="text-[14px] font-semibold text-[#0F1117] dark:text-white leading-none">
                  {new Date(log.timestamp).toLocaleString("en-IN", {
                    day: "2-digit", month: "short", year: "numeric",
                    hour: "2-digit", minute: "2-digit",
                  })}
                </p>
                {log.user?.name && (
                  <p className="text-[12px] text-[#8B92A9] mt-0.5">Employee: {log.user.name}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="px-2 py-0.5 rounded-full text-[12px] font-semibold capitalize"
                style={{ backgroundColor: callTypeColor(log.callType) + "20", color: callTypeColor(log.callType) }}
              >
                {log.callType || "call"}
              </span>
              <span className="flex items-center gap-1 text-[13px] font-semibold text-[#4B5168] dark:text-white">
                <Clock className="w-3 h-3" />
                {fmtDuration(log.duration)}
              </span>
            </div>
          </div>

          {log.remark && (
            <div className="px-3 py-2 border-b border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27]">
              <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] italic">"{log.remark}"</p>
            </div>
          )}

          <div className="p-3 space-y-3 bg-white dark:bg-[#1A1D27]">
            {Array.isArray(log.recordings) && log.recordings.length > 0 ? (
              log.recordings.map((r, ri) => (
                <div
                  key={r._id || ri}
                  className="rounded-lg border border-[#E4E7EF] dark:border-[#262A38] overflow-hidden bg-[#F8F9FC] dark:bg-[#13161E]"
                >
                  <div className="flex items-center justify-between px-3 py-2 border-b border-[#E4E7EF] dark:border-[#262A38]">
                    <span className="text-[13px] font-semibold text-[#4B5168] dark:text-white">
                      Recording {ri + 1}
                    </span>
                    {r.transcribeStatus === "done" ? (
                      <span className="flex items-center gap-1 text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/30 px-2 py-0.5 rounded-full">
                        <Check className="w-2.5 h-2.5" />
                        Transcribed
                      </span>
                    ) : r.transcribeStatus === "processing" ? (
                      <span className="text-[12px] font-semibold text-amber-600 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-full">Processing…</span>
                    ) : (
                      <span className="text-[12px] font-semibold text-[#8B92A9] bg-[#F1F4FF] dark:bg-[#1E2130] px-2 py-0.5 rounded-full">Not transcribed</span>
                    )}
                  </div>
                  <div className="px-3 pt-2.5 pb-1">
                    {r.url ? (
                      <RecordingAudio src={audioUrl(r.url)} className="w-full h-8 rounded-xl" />
                    ) : (
                      <p className="text-[13px] text-[#8B92A9] italic py-1">Audio file not available</p>
                    )}
                  </div>
                  <div className="px-3 pb-3">
                    <TranscriptionPanel
                      callLogId={log._id}
                      recording={r}
                      contactName={lead.name}
                    />
                  </div>
                </div>
              ))
            ) : log.recordingUrl ? (
              <div className="rounded-lg border border-[#E4E7EF] dark:border-[#262A38] p-3 bg-[#F8F9FC] dark:bg-[#13161E]">
                <RecordingAudio src={audioUrl(log.recordingUrl)} className="w-full h-8 rounded-xl" />
              </div>
            ) : (
              <p className="text-[13px] text-[#8B92A9] italic">Recording file not available</p>
            )}
          </div>
        </div>
      ))}
      {lead.id && (
        <LeadCombinedSummaryPanel leadId={lead.id} />
      )}
    </div>
  );
}

// ── RecordingsDrawer — standalone side panel for admin ────────────────────────
function RecordingsDrawer({ lead, onClose, isSuperAdmin, onLeadUpdated, onToast }) {
  const { config: sc } = getLeadDisplayStatus(lead);
  const [drawerTab, setDrawerTab] = useState("recordings");

  return (
    <div className="fixed inset-0 z-[60] flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white dark:bg-[#1A1D27] h-full shadow-2xl overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E4E7EF] dark:border-[#262A38] flex items-start justify-between shrink-0">
          <div className="min-w-0 flex-1 pr-3">
            <div className="flex items-center gap-2 mb-1">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-black shrink-0"
                style={{ background: (sc.dot || "#2563EB") + "20", color: sc.dot || "#2563EB" }}
              >
                {lead.name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                {/* MOBILE CHANGE: truncate long names with ellipsis */}
                <p className="text-[17px] font-bold text-[#0F1117] dark:text-white leading-none truncate max-w-[200px] sm:max-w-none" title={lead.name}>{lead.name}</p>
                <p className="text-[14px] text-[#8B92A9] mt-0.5 truncate">{lead.agent || "Unassigned"}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <StatusBadge lead={lead} />
              {lead.Quality && <TempBadge temp={lead.Quality} />}
              <span className="text-[12px] text-[#8B92A9] truncate">{lead.source}</span>
            </div>
            {lead.leadScore != null && (
              <div className="mt-2">
                <QualificationScore lead={lead} size="md" />
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-lg border border-[#E4E7EF] dark:border-[#262A38] flex items-center justify-center text-[#8B92A9] hover:text-[#0F1117] dark:hover:text-white transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Tab bar */}
        <div className="px-6 shrink-0 flex border-b border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27]">
          <button
            onClick={() => setDrawerTab("recordings")}
            className={`flex items-center gap-1.5 px-3 py-3 text-[14px] font-semibold border-b-2 transition -mb-px ${
              drawerTab === "recordings"
                ? "border-[#2563EB] text-[#2563EB]"
                : "border-transparent text-[#8B92A9] hover:text-[#4B5168] dark:hover:text-white"
            }`}
          >
            <Mic className="w-3 h-3" />
            Recordings &amp; AI
          </button>
          <button
            onClick={() => setDrawerTab("meeting")}
            className={`flex items-center gap-1.5 px-3 py-3 text-[14px] font-semibold border-b-2 transition -mb-px ${
              drawerTab === "meeting"
                ? "border-[#2563EB] text-[#2563EB]"
                : "border-transparent text-[#8B92A9] hover:text-[#4B5168] dark:hover:text-white"
            }`}
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            Client Meeting History
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {drawerTab === "recordings" ? (
            <>
              <div className="px-6 py-4">
                <PhoneActionsPanel
                  lead={lead}
                  isSuperAdmin={isSuperAdmin}
                  onLeadUpdated={onLeadUpdated}
                  onToast={onToast}
                />
              </div>
              <RecordingsTab lead={lead} />
            </>
          ) : (
            <ClientMeetingTab lead={lead} isAdmin={true} onSaved={onLeadUpdated} />
          )}
        </div>
      </div>
    </div>
  );
}

// ── Searchable Employee Select ───────────────────────────────────────────────────
function AgentSelect({ value, onChange, agents, className }) {
  const [open,  setOpen]  = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef(null);
  const inputRef     = useRef(null);

  const options  = ["All", ...agents];
  const filtered = query.trim()
    ? options.filter(a => a.toLowerCase().includes(query.toLowerCase()))
    : options;

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);
  useEffect(() => {
    const handler = (e) => {
      if (!containerRef.current?.contains(e.target)) { setOpen(false); setQuery(""); }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const select = (agent) => { onChange(agent); setOpen(false); setQuery(""); };
  const label  = value === "All" ? "All employees" : value;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`${className} flex items-center justify-between gap-2 min-w-[140px]`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className={`w-3 h-3 shrink-0 text-[#8B92A9] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute z-50 top-full mt-1.5 right-0 w-56 max-w-[calc(100vw-2rem)] bg-white dark:bg-[#1A1D27] border border-[#E4E7EF] dark:border-[#262A38] rounded-xl shadow-lg overflow-hidden">
          <div className="p-2 border-b border-[#E4E7EF] dark:border-[#262A38]">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8B92A9] pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search employee…"
                className="w-full pl-7 pr-3 py-1.5 rounded-lg border border-[#E4E7EF] dark:border-[#262A38] bg-[#F8F9FC] dark:bg-[#13161E] text-[14px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB] transition"
              />
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-2.5 text-[14px] text-[#8B92A9] italic">No employees found</p>
            ) : filtered.map(agent => {
              const isSelected  = agent === value;
              const displayName = agent === "All" ? "All employees" : agent;
              return (
                <button
                  key={agent}
                  type="button"
                  onClick={() => select(agent)}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-[14px] text-left transition ${
                    isSelected
                      ? "bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB] dark:text-[#4F8EF7] font-semibold"
                      : "text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#21253A]"
                  }`}
                >
                  <span className="w-4 shrink-0">
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span className="truncate">{displayName}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Spinner ───────────────────────────────────────────────────────────────────
function Spinner() {
  return <Loader2 className="w-3.5 h-3.5 animate-spin" />;
}

// ── Toast Notification ────────────────────────────────────────────────────────
function Toast({ message, type = "success", onDismiss }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 3500);
    return () => clearTimeout(t);
  }, [onDismiss]);
  return (
    <div className={`fixed bottom-6 right-6 z-[100] flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-[15px] font-semibold animate-fade-in
      ${type === "success"
        ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
        : "bg-red-50 dark:bg-red-950/80 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"}`}>
      {type === "success"
        ? <Check className="w-4 h-4 shrink-0" />
        : <AlertCircle className="w-4 h-4 shrink-0" />}
      {message}
      <button onClick={onDismiss} className="ml-2 opacity-60 hover:opacity-100 transition">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// ── PhoneActionsPanel ─────────────────────────────────────────────────────────
function PhoneActionsPanel({ lead, isSuperAdmin, onLeadUpdated, onToast }) {
 const [mode, setMode]         = useState(null);
const [secInput, setSecInput] = useState("");
const [loading, setLoading]   = useState(false);
const [error, setError]       = useState("");
const [swapConfirm, setSwapConfirm] = useState(false);
const [mergeLead,  setMergeLead]    = useState(null);
const [merging,    setMerging]      = useState(false);

  const primaryPhone   = lead.primaryPhone   || lead.phone || "";
  const secondaryPhone = lead.secondaryPhone || null;

  const reset = () => { setMode(null); setSecInput(""); setError(""); setSwapConfirm(false); setMergeLead(null); setMerging(false); };

  const handleAddSecondary = async () => {
    const norm = normalizeMobile(secInput);
    if (!norm) { setError("Enter a valid 10-digit mobile number."); return; }
    if (norm === normalizeMobile(primaryPhone)) { setError("Secondary cannot match the primary number."); return; }
    setLoading(true); setError("");
    try {
      const res = await api.put(`/lead/${lead.id}/secondary-phone`, { secondaryPhone: norm });
      const savedLead = res.data?.lead || res.data;
      onLeadUpdated({ ...lead, secondaryPhone: savedLead.secondaryPhone ?? norm });
      onToast("Secondary number saved successfully.");
      reset();
    } catch (e) {
      const status = e.response?.status;
      const data   = e.response?.data;
      if (status === 409 && data?.existingLead) {
        setMergeLead(data.existingLead);
        setMode("merge");
        setError("");
      } else {
        setError(data?.message || "Failed to save secondary number.");
      }
    } finally { setLoading(false); }
  };

  const handleRemoveSecondary = async () => {
    setLoading(true); setError("");
    try {
      await api.delete(`/lead/${lead.id}/secondary-phone`);
      onLeadUpdated({ ...lead, secondaryPhone: null });
      onToast("Secondary number removed.");
      reset();
    } catch (e) {
      setError(e.response?.data?.message || "Failed to remove secondary number.");
    } finally { setLoading(false); }
  };

  const handleSwap = async () => {
    setLoading(true); setError("");
    try {
      const res = await api.put(`/lead/${lead.id}/swap-phones`);
      const updated = res.data?.lead || res.data;
      onLeadUpdated({
        ...lead,
        primaryPhone:   updated.primaryPhone   || secondaryPhone,
        phone:          updated.primaryPhone   || secondaryPhone,
        mobile:         updated.primaryPhone   || secondaryPhone,
        secondaryPhone: updated.secondaryPhone || primaryPhone,
      });
      onToast("Phone numbers swapped successfully.");
      reset();
    } catch (e) {
      setError(e.response?.data?.message || "Failed to swap numbers.");
    } finally { setLoading(false); }
  };

  const handleMergeFromPanel = async () => {
    if (!mergeLead) return;
    const survivorId  = lead.id;
    const numberToAdd = normalizeMobile(secInput) ||
                        normalizeMobile(mergeLead.primaryPhone || mergeLead.mobile || "");
    if (!survivorId)  { setError("Cannot determine the current lead."); return; }
    if (!numberToAdd) { setError("Cannot determine the number to add."); return; }
    setMerging(true); setError("");
    try {
      const role     = getRole();
      const endpoint = role === "superadmin"
        ? `/lead/superadmin/${survivorId}/merge`
        : role === "admin"
          ? `/lead/admin/${survivorId}/merge`
          : `/lead/${survivorId}/merge`;
      const res = await api.post(endpoint, {
        secondaryPhone: numberToAdd,
        sourceName:     mergeLead.name,
        sourceMobile:   numberToAdd,
        sourceLeadId:   mergeLead._id || mergeLead.id,
      });
      const updated = res.data?.lead || res.data;
      onToast(`Merged "${mergeLead.name}" in — both numbers and all history now live on this lead.`);
      reset();
      onLeadUpdated({
        ...lead,
        ...updated,
        id:              String(updated?._id || lead.id),
        secondaryPhone:  updated?.secondaryPhone ?? numberToAdd,
        callHistory:     updated?.callHistory    || lead.callHistory    || [],
        scheduledCalls:  updated?.scheduledCalls || lead.scheduledCalls || [],
        _absorbedLeadId: res.data?.absorbedLeadId || mergeLead._id || mergeLead.id,
      });
    } catch (e) {
      setError(e.response?.data?.message || "Merge failed. Please try again.");
    } finally { setMerging(false); }
  };

  return (
    <div className="rounded-xl border border-[#E4E7EF] dark:border-[#262A38] overflow-hidden">
      <div className="px-4 py-3 bg-[#F8F9FC] dark:bg-[#13161E] border-b border-[#E4E7EF] dark:border-[#262A38]">
        <p className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest mb-2">Phone Numbers</p>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">Primary</span>
            <span className="font-mono text-[15px] font-semibold text-[#0F1117] dark:text-[#F0F2FA]">
              {maskPhone(primaryPhone, isSuperAdmin)}
            </span>
          </div>
          {secondaryPhone ? (
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400">Secondary</span>
              <span className="font-mono text-[15px] text-[#4B5168] dark:text-[#9DA3BB]">
                {maskPhone(secondaryPhone, isSuperAdmin)}
              </span>
            </div>
          ) : (
            <p className="text-[13px] text-[#8B92A9] italic">No secondary number</p>
          )}
        </div>
      </div>

      <div className="px-4 py-3 bg-white dark:bg-[#1A1D27] flex flex-wrap gap-2">
        <button
          onClick={() => setMode(mode === "add" ? null : "add")}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB] hover:bg-blue-100 dark:hover:bg-[#1E2D4D] transition"
        >
          <Plus className="w-3 h-3" />
          {secondaryPhone ? "Update Secondary" : "Add Secondary"}
        </button>
        {secondaryPhone && (
          <>
            <button
              onClick={() => setMode(mode === "remove" ? null : "remove")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50 transition"
            >
              <X className="w-3 h-3" />
              Remove Secondary
            </button>
            <button
              onClick={() => { setMode("swap"); setSwapConfirm(true); }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-950/50 transition"
            >
              <RotateCcw className="w-3 h-3" />
              Swap Numbers
            </button>
          </>
        )}
      </div>

      {mode === "add" && (
        <div className="px-4 pb-4 pt-1 bg-white dark:bg-[#1A1D27] border-t border-[#E4E7EF] dark:border-[#262A38] space-y-2">
          <label className="text-[12px] font-bold text-[#8B92A9] uppercase tracking-widest">
            {secondaryPhone ? "New Secondary Number" : "Secondary Number"}
          </label>
          <input
            type="tel"
            placeholder="9876543210 or +91..."
            value={secInput}
            onChange={e => { setSecInput(e.target.value); setError(""); }}
            className="w-full px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-[#F8F9FC] dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB] transition"
          />
          {error && (
            <p className="text-[13px] text-red-500 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />{error}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={reset} className="flex-1 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] transition">Cancel</button>
            <button onClick={handleAddSecondary} disabled={loading}
              className="flex-1 py-2 rounded-xl bg-[#2563EB] text-white text-[14px] font-semibold hover:bg-blue-700 disabled:opacity-50 transition flex items-center justify-center gap-1.5">
              {loading ? <><Loader2 className="w-3 h-3 animate-spin" /> Saving…</> : "Save"}
            </button>
          </div>
        </div>
      )}

      {mode === "merge" && mergeLead && (() => {
        const numberToAdd = normalizeMobile(secInput) ||
                            normalizeMobile(mergeLead.primaryPhone || mergeLead.mobile || "");
        return (
          <div className="px-4 pb-4 pt-1 bg-white dark:bg-[#1A1D27] border-t border-[#E4E7EF] dark:border-[#262A38] space-y-2">
            <p className="text-[14px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Number belongs to &quot;{mergeLead.name}&quot;
            </p>
            <p className="text-[13px] text-[#4B5168] dark:text-[#9DA3BB]">
              Add <span className="font-mono font-semibold">{numberToAdd}</span> as the secondary number of <span className="font-semibold">this lead</span> and fold in &quot;{mergeLead.name}&quot;? All of its call logs, WhatsApp, notes and history move here, and &quot;{mergeLead.name}&quot; is hidden.
            </p>
            {error && (
              <p className="text-[13px] text-red-500 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />{error}
              </p>
            )}
            <div className="flex gap-2">
              <button onClick={reset} className="flex-1 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] transition">Cancel</button>
              <button onClick={handleMergeFromPanel} disabled={merging}
                className="flex-1 py-2 rounded-xl bg-amber-500 text-white text-[14px] font-semibold hover:bg-amber-600 disabled:opacity-50 transition flex items-center justify-center gap-1.5">
                {merging
                  ? <><Loader2 className="w-3 h-3 animate-spin" /> Merging…</>
                  : "Add as Secondary & Merge"
                }
              </button>
            </div>
          </div>
        );
      })()}

      {mode === "remove" && (
        <div className="px-4 pb-4 pt-1 bg-white dark:bg-[#1A1D27] border-t border-[#E4E7EF] dark:border-[#262A38] space-y-2">
          <p className="text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">
            Remove <span className="font-mono font-semibold">{maskPhone(secondaryPhone, isSuperAdmin)}</span> as secondary number?
          </p>
          {error && (
            <p className="text-[13px] text-red-500 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />{error}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={reset} className="flex-1 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] transition">Cancel</button>
            <button onClick={handleRemoveSecondary} disabled={loading}
              className="flex-1 py-2 rounded-xl bg-red-600 text-white text-[14px] font-semibold hover:bg-red-700 disabled:opacity-50 transition flex items-center justify-center gap-1.5">
              {loading ? <><Loader2 className="w-3 h-3 animate-spin" /> Removing…</> : "Remove"}
            </button>
          </div>
        </div>
      )}

      {mode === "swap" && swapConfirm && (
        <div className="px-4 pb-4 pt-1 bg-white dark:bg-[#1A1D27] border-t border-[#E4E7EF] dark:border-[#262A38] space-y-3">
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-[14px] text-amber-700 dark:text-amber-300 font-semibold">Confirm phone swap</p>
          </div>
          <div className="space-y-1 px-1">
            <p className="text-[13px] text-[#8B92A9]">After swap:</p>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 shrink-0">New Primary</span>
              <span className="font-mono text-[14px] text-[#0F1117] dark:text-[#F0F2FA]">{maskPhone(secondaryPhone, isSuperAdmin)}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 shrink-0">New Secondary</span>
              <span className="font-mono text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">{maskPhone(primaryPhone, isSuperAdmin)}</span>
            </div>
          </div>
          {error && (
            <p className="text-[13px] text-red-500 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" />{error}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={reset} className="flex-1 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] transition">Cancel</button>
            <button onClick={handleSwap} disabled={loading}
              className="flex-1 py-2 rounded-xl bg-amber-500 text-white text-[14px] font-semibold hover:bg-amber-600 disabled:opacity-50 transition flex items-center justify-center gap-1.5">
              {loading ? <><Loader2 className="w-3 h-3 animate-spin" /> Swapping…</> : "Confirm Swap"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Add Lead Modal ────────────────────────────────────────────────────────────
function AddLeadModal({ onClose, onAdd, isSuperAdmin }) {
  const [users,   setUsers]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [customSource, setCustomSource] = useState("");
  const _cust = getCustomization();
  const manualAssign = _cust.workflows?.assignment?.strategy === "manual";
  const [customValues, setCustomValues] = useState({});
  const [form, setForm] = useState({
    name: "", mobile: "", secondaryPhone: "", email: "", source: allSources()[0] || "Manual", campaign: "",
    userId: "", status: "", remark: "",
  });
  const [errors,     setErrors]     = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [dupCheck,   setDupCheck]   = useState({ state: "idle", lead: null });
  const [merging,    setMerging]    = useState(false);
  const [mergeError, setMergeError] = useState("");
  const dupTimerRef = useRef(null);

  const checkDuplicate = useCallback((mobile) => {
    const norm = normalizePhone(mobile);
    if (!norm) { setDupCheck({ state: "idle", lead: null }); return; }
    setDupCheck({ state: "checking", lead: null });
    clearTimeout(dupTimerRef.current);
    dupTimerRef.current = setTimeout(async () => {
      try {
        const res = await api.get(`/lead/admin/check-duplicate?mobile=${norm}`);
        if (res.data.duplicate) {
          setDupCheck({ state: "duplicate", lead: res.data.existingLead });
        } else {
          setDupCheck({ state: "ok", lead: null });
        }
      } catch {
        setDupCheck({ state: "idle", lead: null });
      }
    }, 600);
  }, []);

  useEffect(() => () => clearTimeout(dupTimerRef.current), []);

  useEffect(() => {
    api.get("/admin/company/users")
      .then(r => {
        const list = Array.isArray(r.data) ? r.data : (r.data?.users || []);
        setUsers(list);
        if (list.length > 0) setForm(f => ({ ...f, userId: list[0]._id }));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: "", submit: "" }));
    if (k === "mobile") checkDuplicate(v);
  };

  const runSyncDupCheck = async (mob) => {
    const norm = normalizePhone(mob);
    if (!norm) return false;
    setDupCheck({ state: "checking", lead: null });
    try {
      const res = await api.get(`/lead/admin/check-duplicate?mobile=${norm}`);
      if (res.data.duplicate) {
        setDupCheck({ state: "duplicate", lead: res.data.existingLead });
        return true;
      }
      setDupCheck({ state: "ok", lead: null });
      return false;
    } catch {
      setDupCheck({ state: "idle", lead: null });
      return false;
    }
  };

  const validate = (currentDupState) => {
    const e = {};
    const name = form.name.trim();
    const mob  = normalizeMobile(form.mobile);
    if (!name || name.length < 2) e.name = "Name must be at least 2 characters.";
    if (!mob) e.mobile = "Mobile number is required.";
    else if (mob.length < 7 || mob.length > 15) e.mobile = "Enter a valid mobile number (7–15 digits).";
    else if (currentDupState === "duplicate") e.mobile = "This number belongs to an existing lead. Use the merge option above.";
    if (form.secondaryPhone) {
      const secMob = normalizeMobile(form.secondaryPhone);
      if (secMob.length > 0 && secMob.length < 7) e.secondaryPhone = "Enter a valid secondary number.";
      else if (secMob === mob) e.secondaryPhone = "Secondary phone cannot be the same as primary.";
    }
    // Employee is optional unless the company assigns leads manually —
    // otherwise an empty pick auto-assigns (Customize CRM → Workflows).
    if (form.source === "Other" && !customSource.trim()) e.source = "Please enter custom source.";
    const lf = _cust.leadFields || {};
    if (lf.email?.visible !== false && lf.email?.required && !form.email.trim()) e.email = `${lf.email.label || "Email"} is required.`;
    if (lf.campaign?.visible !== false && lf.campaign?.required && !form.campaign.trim()) e.campaign = `${lf.campaign.label || "Campaign"} is required.`;
    const missing = missingRequiredCustomFields(activeCustomFields(_cust), customValues);
    if (missing.length) e.submit = `Required: ${missing.join(", ")}`;
    return e;
  };

  const handleSubmit = async () => {
    const mob = normalizeMobile(form.mobile);
    let resolvedDupState = dupCheck.state;
    if (mob && dupCheck.state === "checking") {
      setErrors({ submit: "Please wait — checking for duplicate number…" });
      return;
    }
    if (mob && dupCheck.state === "idle") {
      clearTimeout(dupTimerRef.current);
      const isDup = await runSyncDupCheck(mob);
      resolvedDupState = isDup ? "duplicate" : "ok";
      if (isDup) { setErrors({ mobile: "This number belongs to an existing lead. Use the merge option above." }); return; }
    }
    const newErrors = validate(resolvedDupState);
    if (Object.keys(newErrors).length > 0) { setErrors(newErrors); return; }
    if (resolvedDupState === "duplicate") {
      setErrors({ mobile: "This number belongs to an existing lead. Use the merge option above." });
      return;
    }
    setSubmitting(true);
    const basePayload = {
      name:           form.name.trim(),
      mobile:         mob,
      primaryPhone:   mob,
      secondaryPhone: form.secondaryPhone ? normalizeMobile(form.secondaryPhone) || null : null,
      email:    form.email.trim() || "",
      source:   form.source === "Other" ? customSource : form.source,
      campaign: form.campaign.trim() || null,
      status:   form.status,
      remark:   form.remark.trim() || _cust.workflows?.leadCreation?.defaultRemark || "Manually added",
      user:     form.userId || null,
      date:     new Date(),
      customFields: customValues,
    };
    let payload = basePayload;
    const keyString = crm.getLocalKey();
    if (keyString) {
      try {
        const encryptedData = await crm.encrypt(
          { name: basePayload.name, mobile: basePayload.mobile, email: basePayload.email, remark: basePayload.remark },
          keyString
        );
        payload = { ...basePayload, encryptedData };
      } catch { /* send plain */ }
    }
    try {
      const role     = getRole();
      const endpoint = role === "superadmin" ? "/lead/superadmin/create" : "/lead/admin/create";
      const res      = await api.post(endpoint, payload);
      const saved    = res.data;
      onAdd({
        ...saved,
        id:             String(saved._id),
        name:           saved.name,
        phone:          saved.primaryPhone || saved.mobile,
        mobile:         saved.primaryPhone || saved.mobile,
        primaryPhone:   saved.primaryPhone || saved.mobile,
        secondaryPhone: saved.secondaryPhone || null,
        source:         saved.source   || "Manual",
        campaign:       saved.campaign || "—",
        status:         saved.status,
        date:           saved.date
          ? new Date(saved.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
          : "—",
        remark:         saved.remark,
        agent:          saved.user?.name || users.find(u => u._id === form.userId)?.name || "—",
        callHistory:    saved.callHistory    || [],
        scheduledCalls: saved.scheduledCalls || [],
        previousAgents: saved.previousAgents || [],
        reassignCount:  saved.reassignCount  || 0,
        _raw_date:      saved.date,
        Quality:        saved.temperature ?? null,
        temperature:    saved.temperature ?? null,
        createdAt:      saved.createdAt,
      });
      onClose();
    } catch (err) {
      const msg   = err.response?.data?.message || "Failed to save lead.";
      const isDup = err.response?.status === 409 || err.response?.data?.duplicate;
      if (isDup) {
        setDupCheck({ state: "duplicate", lead: err.response?.data?.existingLead || null });
        setErrors({ mobile: msg, submit: msg });
      } else {
        setErrors({ submit: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMerge = async () => {
    if (!dupCheck.lead) return;
    const existingId   = dupCheck.lead._id || dupCheck.lead.id;
    const currentMob   = normalizeMobile(form.mobile);
    setMerging(true);
    setMergeError("");
    try {
      const role     = getRole();
      const endpoint = role === "superadmin"
        ? `/lead/superadmin/${existingId}/merge`
        : role === "admin"
          ? `/lead/admin/${existingId}/merge`
          : `/lead/${existingId}/merge`;
      const res = await api.post(endpoint, {
        secondaryPhone: currentMob,
        sourceName:   form.name.trim(),
        sourceMobile: currentMob,
      });
      const merged = res.data?.lead || res.data;
      onAdd({
        ...merged,
        id:             String(merged._id),
        name:           merged.name,
        phone:          merged.primaryPhone || merged.mobile,
        mobile:         merged.primaryPhone || merged.mobile,
        primaryPhone:   merged.primaryPhone || merged.mobile,
        secondaryPhone: merged.secondaryPhone || null,
        source:         merged.source   || "Manual",
        campaign:       merged.campaign || "—",
        status:         merged.status,
        date:           merged.date
          ? new Date(merged.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
          : "—",
        remark:         merged.remark,
        agent:          merged.user?.name || "—",
        callHistory:    merged.callHistory    || [],
        scheduledCalls: merged.scheduledCalls || [],
        previousAgents: merged.previousAgents || [],
        reassignCount:  merged.reassignCount  || 0,
        _raw_date:      merged.date,
        Quality:        merged.temperature ?? null,
        temperature:    merged.temperature ?? null,
        createdAt:      merged.createdAt,
      }, true);
      onClose();
    } catch (e) {
      setMergeError(e.response?.data?.message || "Merge failed. Please try again.");
    } finally {
      setMerging(false);
    }
  };

  const canSubmit =
    !submitting && !loading && !merging && users.length > 0 &&
    dupCheck.state !== "duplicate" && dupCheck.state !== "checking";

  const inp = (key) =>
    `w-full px-3 py-2.5 rounded-xl border text-[15px] bg-white dark:bg-[#13161E] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none transition
    ${errors[key] ? "border-red-400 dark:border-red-500 focus:border-red-500" : "border-[#E4E7EF] dark:border-[#262A38] focus:border-[#2563EB]"}`;

  const ErrMsg = ({ k }) => errors[k]
    ? <span className="text-[13px] text-red-500 flex items-center gap-1 mt-0.5">
        <AlertCircle className="w-3 h-3 shrink-0" />
        {errors[k]}
      </span>
    : null;

  const btnLabel = () => {
    if (submitting)                    return <><Spinner /> Saving…</>;
    if (dupCheck.state === "checking") return <><Spinner /> Checking…</>;
    return "Add Lead";
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-[#1A1D27] border border-[#E4E7EF] dark:border-[#262A38] rounded-2xl p-6 w-full max-w-lg shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-[18px] font-bold text-[#0F1117] dark:text-[#F0F2FA]">Add New Lead</h2>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] text-[#8B92A9]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Lead Name <span className="text-red-500">*</span></label>
            <input type="text" placeholder="Full name" value={form.name} onChange={e => set("name", e.target.value)} className={inp("name")} />
            <ErrMsg k="name" />
          </div>
          <div>
            <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">
              Mobile Number <span className="text-red-500">*</span>
              <span className="ml-1 normal-case text-[12px] font-normal text-[#8B92A9]">(with or without +91 prefix)</span>
            </label>
            <input type="tel" placeholder="9876543210 or +919876543210" value={form.mobile} onChange={e => set("mobile", e.target.value)} className={inp("mobile")} />
            <ErrMsg k="mobile" />
            {dupCheck.state === "checking" && (
              <p className="text-[13px] text-[#9DA3BB] mt-1 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" /> Checking for duplicates…
              </p>
            )}
            {dupCheck.state === "ok" && (
              <p className="text-[13px] text-emerald-500 mt-1 flex items-center gap-1">
                <Check className="w-3 h-3" /> Number is available
              </p>
            )}
            {dupCheck.state === "duplicate" && dupCheck.lead && (() => {
              const existingLead    = dupCheck.lead;
              const alreadyHasSec   = !!existingLead.secondaryPhone;
              const canMerge        = !alreadyHasSec;
              return (
                <div className="mt-2 rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-600 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-amber-200 dark:border-amber-800">
                    <p className="text-[14px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      This number belongs to existing lead &quot;{existingLead.name}&quot;
                    </p>
                  </div>
                  <div className="px-3 py-2 text-[13px] text-amber-700 dark:text-amber-300 space-y-0.5">
                    <p><span className="font-semibold">Primary:</span>{" "}
                      <span className="font-mono">{maskPhone(existingLead.primaryPhone || existingLead.mobile, isSuperAdmin)}</span>
                    </p>
                    {existingLead.secondaryPhone && (
                      <p><span className="font-semibold">Secondary:</span>{" "}
                        <span className="font-mono">{maskPhone(existingLead.secondaryPhone, isSuperAdmin)}</span>
                      </p>
                    )}
                    <p><span className="font-semibold">Status:</span> {existingLead.status}</p>
                    {existingLead.createdAt && (
                      <p><span className="font-semibold">Added:</span> {new Date(existingLead.createdAt).toLocaleDateString()}</p>
                    )}
                  </div>
                  <div className="px-3 pb-3 space-y-2">
                    {canMerge ? (
                      <>
                        <p className="text-[12px] text-amber-600 dark:text-amber-400 font-semibold uppercase tracking-wide">Choose an action:</p>
                        {mergeError && (
                          <p className="text-[13px] text-red-500 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3 shrink-0" />{mergeError}
                          </p>
                        )}
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setDupCheck({ state: "idle", lead: null }); setMergeError(""); }}
                            className="flex-1 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-[14px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={handleMerge}
                            disabled={merging}
                            className="flex-1 py-2 rounded-xl bg-amber-500 text-white text-[14px] font-semibold hover:bg-amber-600 disabled:opacity-50 transition flex items-center justify-center gap-1.5"
                          >
                            {merging
                              ? <><Loader2 className="w-3 h-3 animate-spin" /> Merging…</>
                              : "Add as Secondary & Merge Leads"}
                          </button>
                        </div>
                        <p className="text-[12px] text-amber-600/80 dark:text-amber-500/70 leading-snug">
                          This will add <span className="font-mono font-semibold">{normalizeMobile(form.mobile)}</span> as the secondary number of &quot;{existingLead.name}&quot; and transfer all call logs, WhatsApp, notes, tasks, and timeline entries.
                        </p>
                      </>
                    ) : (
                      <p className="text-[13px] text-red-500 flex items-center gap-1.5 pb-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Cannot merge — &quot;{existingLead.name}&quot; already has two numbers (max limit). Open that lead to manage its numbers.
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}
            {dupCheck.state === "duplicate" && !dupCheck.lead && (
              <div className="mt-2 p-3 rounded-xl border border-amber-400 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-600">
                <p className="text-[14px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> This number is already registered as a lead.
                </p>
                <p className="text-[13px] text-amber-600 dark:text-amber-400 mt-1">
                  Search for the existing lead to update or merge it.
                </p>
              </div>
            )}
          </div>
          <div>
            <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">
              Secondary Phone <span className="normal-case font-normal text-[12px]">(optional)</span>
            </label>
            <input
              type="tel"
              placeholder="Alternate number (optional)"
              value={form.secondaryPhone || ""}
              onChange={e => set("secondaryPhone", e.target.value)}
              className={inp("secondaryPhone")}
            />
            <ErrMsg k="secondaryPhone" />
          </div>
          <div>
            <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Assign to Employee <span className="text-red-500">*</span></label>
            {loading ? (
              <div className={`${inp("userId")} flex items-center gap-2 text-[#8B92A9]`}><Spinner /> Loading employees…</div>
            ) : users.length === 0 ? (
              <div className={`${inp("userId")} text-red-500`}>No employees found. Add employees first.</div>
            ) : (
              <select value={form.userId} onChange={e => set("userId", e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl border text-[15px] bg-white dark:bg-[#13161E] text-[#0F1117] dark:text-[#F0F2FA] focus:outline-none transition ${errors.userId ? "border-red-400 dark:border-red-500" : "border-[#E4E7EF] dark:border-[#262A38] focus:border-[#2563EB]"}`}>
                <option value="">{manualAssign ? "— Leave unassigned —" : "— Auto-assign —"}</option>
                {users.map(u => <option key={u._id} value={u._id}>{u.name} ({u.email})</option>)}
              </select>
            )}
            <ErrMsg k="userId" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Source</label>
              <select value={form.source} onChange={e => set("source", e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] focus:outline-none focus:border-[#2563EB]">
                {allSources().map(o => <option key={o} value={o}>{o}</option>)}
              </select>
              {form.source === "Other" && (
                <input type="text" placeholder="Enter custom source" value={customSource} onChange={e => setCustomSource(e.target.value)}
                  className="mt-2 w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB]" />
              )}
              <ErrMsg k="source" />
            </div>
            <div>
              <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Status</label>
              <select value={form.status} onChange={e => set("status", e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] focus:outline-none focus:border-[#2563EB]">
                <option value="">{statusDisplayLabel(activeStatuses().find(x => x.isDefault)?.key || "New")} (default)</option>
                {activeStatuses().filter(x => !x.isDefault).map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Email</label>
              <input type="email" placeholder="email@example.com" value={form.email} onChange={e => set("email", e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB]" />
            </div>
            <div>
              <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Campaign</label>
              <input type="text" placeholder="Campaign name" value={form.campaign} onChange={e => set("campaign", e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB]" />
            </div>
            <div>
              <label className="text-[13px] font-semibold text-[#8B92A9] uppercase tracking-wide">Remark</label>
              <input type="text" placeholder="Notes" value={form.remark} onChange={e => set("remark", e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[15px] text-[#0F1117] dark:text-[#F0F2FA] placeholder:text-[#8B92A9] focus:outline-none focus:border-[#2563EB]" />
            </div>
          </div>
          {/* Company custom fields (Customize CRM → Lead Fields) */}
          <CustomFieldsEditor values={customValues} onChange={setCustomValues} role="admin" onlyForm title="" />
        </div>
        {errors.submit && (
          <div className="mt-3 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[14px] text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {errors.submit}
          </div>
        )}
        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[15px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] transition">Cancel</button>
          <button onClick={handleSubmit} disabled={!canSubmit}
            className="flex-1 py-2.5 rounded-xl bg-[#2563EB] text-white text-[15px] font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center gap-2">
            {btnLabel()}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Import CSV Modal ──────────────────────────────────────────────────────────
function ImportCSVModal({ onClose, onImported, existingLeads = [], isSuperAdmin = false }) {
  const importRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [result,    setResult]    = useState(null);
  // Assignment: Automatic (company default) or Manual (shared pool of admins).
  const { options: asgOptions, error: asgError } = useAssignmentOptions();
  const [asg, setAsg] = useState({ mode: "auto", admins: [] });
  useEffect(() => {
    if (asgOptions?.importStrategy === "manual") setAsg((a) => ({ ...a, mode: "manual" }));
  }, [asgOptions]);
  const autoMode = asgOptions?.importStrategy && asgOptions.importStrategy !== "manual" ? asgOptions.importStrategy : "round_robin";
  const chooseFile = () => {
    if (asg.mode === "manual" && isSuperAdmin && asg.admins.length === 0) {
      setResult({ savedCount: 0, errorCount: 1, errors: [{ message: "Tick at least one admin for manual assignment." }], message: "Nothing imported." });
      return;
    }
    importRef.current?.click();
  };

  const downloadTemplate = () => {
    const headers = "Name,Primary Number,Secondary Number,Email,Source,Campaign,Status,Remark";
    const example = "Rahul Sharma,9876543210,9123456780,rahul@example.com,Google Ads,Summer2025,New,Imported";
    const blob = new Blob([[headers, example].join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: "leads_import_template.csv",
    });
    a.click(); URL.revokeObjectURL(a.href);
  };

  const parseCSVLine = (line) => {
    const values = []; let current = "", inQuotes = false;
    for (const ch of line) {
      if (ch === '"') { inQuotes = !inQuotes; }
      else if (ch === "," && !inQuotes) { values.push(current.trim()); current = ""; }
      else { current += ch; }
    }
    values.push(current.trim()); return values;
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setImporting(true);
    setResult(null);
    try {
      const text  = await file.text();
      const lines = text.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length < 2) throw new Error("CSV must have a header row and at least one data row.");
      const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().trim());
      const existingPhoneSet = new Set(
        (existingLeads || []).map(l => canonicalPhone(l.phone || l.mobile)).filter(Boolean)
      );
      const seenInFile    = new Set();
      const leadsToImport = [];
      const clientErrors  = [];
      for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i]);
        const row    = {};
        headers.forEach((h, idx) => { row[h] = (values[idx] || "").trim(); });
        const rawName      = row.name || row["full name"] || row["fullname"] || "";
        const rawMobile    = row["primary number"] || row.mobile || row.phone || row["phone number"] || row["mobile number"] || "";
        const rawSecondary = row["secondary number"] || row["secondaryphone"] || row["secondary phone"] || "";
        // FIX (audit): status/source previously only recognized a column
        // literally named "status"/"source" — a very common alternative
        // naming ("Lead Status", "Stage", "Lead Source") silently fell
        // through to the hardcoded default ("New" / "Excel Import"),
        // discarding the file's real value with no visible error.
        const rawStatus = row.status || row["lead status"] || row.stage || "";
        const rawSource = row.source || row["lead source"] || "";
        const normalized   = normalizeMobile(rawMobile);
        if (!normalized) { clientErrors.push({ index: i, row: rawName || i, message: "Missing mobile number — row skipped." }); continue; }
        const normSecondary = rawSecondary ? normalizeMobile(rawSecondary) : null;
        if (normSecondary && normSecondary === normalized) { clientErrors.push({ index: i, row: rawName || i, message: `Secondary phone same as primary — row skipped.` }); continue; }
        const dupKey = canonicalPhone(normalized);
        if (existingPhoneSet.has(dupKey)) { clientErrors.push({ index: i, row: rawName || i, message: `Already exists in CRM: ${rawMobile} is already a lead. Skipped.` }); continue; }
        if (seenInFile.has(dupKey)) { clientErrors.push({ index: i, row: rawName || i, message: `Duplicate in CSV: ${rawMobile} appears more than once.` }); continue; }
        seenInFile.add(dupKey);
        leadsToImport.push({
          name:           rawName || "Unknown",
          mobile:         normalized,
          primaryPhone:   normalized,
          secondaryPhone: normSecondary || null,
          email:          row.email || "",
          source:         rawSource || "Excel Import",
          campaign:       row.campaign || "",
          status:         rawStatus || "New",
          remark:         row.remark || row.remarks || row.notes || row.note || row.comment || row.comments || "Imported via CSV",
        });
      }
      if (!leadsToImport.length && clientErrors.length > 0) {
        setResult({ savedCount: 0, errorCount: clientErrors.length, errors: clientErrors, message: "No valid rows found." });
        return;
      }
      // Super admins have their own route (protectSuperAdmin), admins use /admin/.
      const importUrl = isSuperAdmin ? "/lead/superadmin/import-csv" : "/lead/admin/import-csv";
      const { data } = await api.post(importUrl, {
        leads: leadsToImport,
        assignMode: asg.mode === "manual" ? "manual" : autoMode,
        poolAdmins: asg.mode === "manual" ? asg.admins : [],
      });
      const allErrors = [...clientErrors, ...(data.errors || [])];
      setResult({ savedCount: data.savedCount, errorCount: (data.errorCount || 0) + clientErrors.length, errors: allErrors, message: data.message });
      if (data.savedCount > 0) onImported();
    } catch (err) {
      setResult({ savedCount: 0, errorCount: 1, errors: [{ message: err.response?.data?.message || err.message }], message: "Import failed." });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-[#1A1D27] border border-[#E4E7EF] dark:border-[#262A38] rounded-2xl p-6 w-full max-w-lg shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-[18px] font-bold text-[#0F1117] dark:text-[#F0F2FA]">Import CSV</h2>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F1F4FF] dark:hover:bg-[#262A38] text-[#8B92A9]">
            <X className="w-4 h-4" />
          </button>
        </div>
        {!result ? (
          <>
            <div className="bg-[#EFF6FF] dark:bg-[#1A2540] border border-blue-100 dark:border-blue-900/40 rounded-xl p-4 mb-5">
              <p className="text-[14px] font-semibold text-[#1D4ED8] dark:text-[#4F8EF7] mb-2">CSV Format</p>
              <p className="text-[14px] text-[#4B5168] dark:text-[#9DA3BB] mb-1">
                Required: <code className="font-mono bg-white dark:bg-[#0D0F14] px-1 rounded">Name</code>,{" "}
                <code className="font-mono bg-white dark:bg-[#0D0F14] px-1 rounded">Primary Number</code>
              </p>
              <p className="text-[14px] text-[#4B5168] dark:text-[#9DA3BB]">
                Optional: <code className="font-mono bg-white dark:bg-[#0D0F14] px-1 rounded">Secondary Number</code>, Email, Source, Campaign, Status, Remark
              </p>
              <p className="text-[13px] text-[#8B92A9] mt-2">
                Duplicate numbers (primary or secondary, with or without +91) are automatically skipped.
              </p>
            </div>
            <ImportAssignmentChooser options={asgOptions} error={asgError} value={asg} onChange={setAsg} />
            {asg.mode === "manual" && !isSuperAdmin && asg.admins.length === 0 && (
              <p className="-mt-3 mb-4 text-[12px] text-[#8B92A9]">No admin ticked: the leads stay unassigned for you to assign.</p>
            )}
            <div className="flex gap-2">
              <button onClick={downloadTemplate}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[15px] font-semibold text-[#7C3AED] dark:text-[#A78BFA] hover:bg-purple-50 dark:hover:bg-purple-950/30 transition">
                <Download className="w-4 h-4" /> Download Template
              </button>
              <input ref={importRef} type="file" accept=".csv" className="hidden" onChange={handleFile} />
              <button onClick={chooseFile} disabled={importing}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#7C3AED] text-white text-[15px] font-semibold hover:bg-violet-700 disabled:opacity-50 transition">
                {importing ? <><Spinner /> Importing…</> : <><Upload className="w-4 h-4" /> Choose CSV File</>}
              </button>
            </div>
          </>
        ) : (
          <div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40 rounded-xl p-3 text-center">
                <p className="text-[26px] font-bold text-emerald-600 dark:text-emerald-400">{result.savedCount}</p>
                <p className="text-[14px] text-emerald-600 dark:text-emerald-400 font-semibold">Imported</p>
              </div>
              <div className={`border rounded-xl p-3 text-center ${result.errorCount > 0 ? "bg-red-50 dark:bg-red-950/30 border-red-100 dark:border-red-900/40" : "bg-gray-50 dark:bg-gray-900/20 border-gray-100 dark:border-gray-800"}`}>
                <p className={`text-[26px] font-bold ${result.errorCount > 0 ? "text-red-600 dark:text-red-400" : "text-[#8B92A9]"}`}>{result.errorCount}</p>
                <p className={`text-[14px] font-semibold ${result.errorCount > 0 ? "text-red-600 dark:text-red-400" : "text-[#8B92A9]"}`}>Skipped</p>
              </div>
            </div>
            {result.errors?.length > 0 && (
              <div className="bg-[#F8F9FC] dark:bg-[#13161E] border border-[#E4E7EF] dark:border-[#262A38] rounded-xl p-3 mb-4 max-h-48 overflow-y-auto">
                <p className="text-[13px] font-bold text-[#8B92A9] uppercase tracking-widest mb-2">Skipped rows</p>
                <div className="space-y-1.5">
                  {result.errors.map((e, i) => (
                    <div key={i} className="flex items-start gap-2 text-[14px]">
                      <X className="w-3 h-3 text-red-400 shrink-0 mt-0.5" />
                      <span className="text-[#4B5168] dark:text-[#9DA3BB]">{e.row ? `Row "${e.row}": ` : ""}{e.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              {result.savedCount === 0 && (
                <button onClick={() => { setResult(null); }}
                  className="flex-1 py-2.5 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] text-[15px] font-semibold text-[#4B5168] hover:bg-[#F1F4FF] transition">
                  Try Again
                </button>
              )}
              <button onClick={onClose} className="flex-1 py-2.5 rounded-xl bg-[#2563EB] text-white text-[15px] font-semibold hover:bg-blue-700 transition">
                {result.savedCount > 0 ? "Done" : "Close"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── mapLead ───────────────────────────────────────────────────────────────────
function mapLead(l) {
  const callHistory = Array.isArray(l.callHistory) ? l.callHistory : [];
  const sortedCalls = [...callHistory].sort((a, b) => new Date(b.calledAt) - new Date(a.calledAt));
  const lastCall    = sortedCalls[0] || null;

  function strip91(raw) {
    if (!raw) return raw || "";
    const d = String(raw).replace(/\D/g, "");
    if (d.startsWith("9191") && d.length === 14) return d.slice(4);
    if (d.startsWith("91")   && d.length === 12) return d.slice(2);
    return d.slice(-10) || raw;
  }

  const primaryPhone   = strip91(l.primaryPhone || l.mobile || l.phone || "");
  const secondaryPhone = l.secondaryPhone ? strip91(l.secondaryPhone) : null;

  return {
    customFields:   (l.customFields && typeof l.customFields === "object") ? l.customFields : {},
    id:             String(l._id),
    _id:            l._id,
    name:           l.name           || "Unknown",
    phone:          primaryPhone,
    mobile:         primaryPhone,
    primaryPhone,
    secondaryPhone,
    email:          l.email          || "",
    source:         l.source         || "—",
    campaign:       l.campaign       || "—",
    adSetName:      l.adSetName      || "",
    industry:       l.industry       || "",
    service:        l.service        || "",
    services:       Array.isArray(l.services) ? l.services : [],
    agent:          l.user?.name || l.assignedTo?.name || l.agent || "Unassigned",
    // Bulk assign: only open leads with no employee can be ticked.
    unassigned:     !l.user && !l.assignedTo && !l.mergedInto && !l.isClosed,
    language:       l.language       || "",
    status:         l.status         || "New",
    Quality:        l.temperature || l.Quality || null,
    // ── Qualification scoring (Meta ad-set leads) ──────────────────────────
    leadScore:               l.leadScore               ?? null,
    maxScore:                l.maxScore                ?? null,
    qualificationPercentage: l.qualificationPercentage ?? null,
    leadCategory:            l.leadCategory            ?? null,
    qualificationBreakdown:  Array.isArray(l.qualificationBreakdown) ? l.qualificationBreakdown : [],
    remark:         l.remark         || "",
    date:           l.date
      ? new Date(l.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
      : "—",
    createdAt:      l.createdAt      || l.date || null,
    _raw_date:      l.date           || l.createdAt || null,
    callHistory,
    // The list only carries each meeting's proposal markers — derive the
    // flag + latest date, and don't pass the partial meetings on (the
    // Client Meeting tab loads the full history itself).
    ...(() => {
      const mrs = Array.isArray(l.meetingRemarks) ? l.meetingRemarks : [];
      const sent = mrs.filter((m) => m && (m.proposalSent || (m.documents || []).some((d) => d && d.type === "proposal")));
      const last = sent.map((m) => m.proposalSentAt || m.metAt).filter(Boolean).sort().pop() || null;
      return { proposalSent: sent.length > 0, proposalSentAt: last, proposalCount: sent.length };
    })(),
    meetingRemarks: [],
    whatsappScreenshots: Array.isArray(l.whatsappScreenshots) ? l.whatsappScreenshots : [],
    initialRemark:  l.initialRemark || "",
    scheduledCalls: Array.isArray(l.scheduledCalls) ? l.scheduledCalls : [],
    previousAgents: Array.isArray(l.previousAgents) ? l.previousAgents : [],
    reassignCount:  l.reassignCount  || 0,
    // latest call entry that HAS an outcome (an automatic call-log entry after it has none)
    lastOutcome:    ([...(Array.isArray(l.callHistory) ? l.callHistory : [])].reverse().find((h) => h && h.outcome) || {}).outcome || null,
    lastCalledAt:   lastCall?.calledAt || null,
    lastRemark:     lastCall?.remark   || null,
    isClosed:         l.isClosed        || false,
    mergedInto:       l.mergedInto      || null,
    closeReason:      l.closeReason     || "",
    closedAt:         l.closedAt         || null,
    mergedSourceName: l.mergedSourceName || "",
    projects:         Array.isArray(l.projects) ? l.projects : [],
  };
}

const PER_PAGE = 15;

// ── Main component ────────────────────────────────────────────────────────────
// Used by Call monitoring to open a lead in the same details drawer.
export { mapLead, maskPhone, maskEmail, RecordingsDrawer };

export default function AdminLeadsPage() {
  const navigate = useNavigate();   // Quote → /quotations with this lead linked
  const cz = useCustomization(); // re-render when the company customization loads / changes
  const catLabel = (cat, fallback) => {
    const l = cz.c.statuses.filter(x => x.category === cat && x.active);
    return l.length === 1 ? l[0].label : fallback;
  };
  const [allLeads,   setAllLeads]   = useState([]);
  const [agents,     setAgents]     = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState("");
  const [selected,   setSelected]   = useState(null);
  const [showAdd,    setShowAdd]    = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showUnassigned, setShowUnassigned] = useState(false);
  const [showAsgSettings, setShowAsgSettings] = useState(false);
  const [showExportReqs, setShowExportReqs] = useState(false);
  const [unassignedCount, setUnassignedCount] = useState(null);
  const refreshUnassigned = useCallback(() => {
    api.get("/lead/assignment/unassigned")
      .then((r) => setUnassignedCount(r.data?.total ?? 0))
      .catch(() => setUnassignedCount(null));
  }, []);
  useEffect(() => { refreshUnassigned(); }, [refreshUnassigned]);

  // ── Bulk assign (unassigned leads) ─────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [showPicker, setShowPicker] = useState(false);
  const toggleSelected = useCallback((id) => {
    setSelectedIds((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }, []);
  const clearSelected = useCallback(() => setSelectedIds(new Set()), []);

  const [recordingsLead, setRecordingsLead] = useState(null);
  const [quotationLead,  setQuotationLead]  = useState(null);

  // ── Feature gate — show Industry/Service only when leadNurtureSequence is enabled
  const { hasFeature } = useEntitlements();
  const showNurtureFields = hasFeature('leadNurtureSequence');

  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
  }, []);

  const [search,      setSearch]      = useState("");
  const [filterSt,    setFilterSt]    = useState("All");
  const [filterAgent, setFilterAgent] = useState("All");
  const [filterSrc,   setFilterSrc]   = useState("All");
  const [filterTemp,  setFilterTemp]  = useState("All");
  const [filterProject, setFilterProject] = useState("All");
  const [filterLang,    setFilterLang]    = useState("");
  const [filterProposal, setFilterProposal] = useState("All"); // All | sent | not_sent
  const [filterOutcome, setFilterOutcome] = useState("All");   // last call outcome | "none" = never called
  const [filterCustom,  setFilterCustom]  = useState({});      // Customize CRM → Lead Filters: { key: value }
  const [projects,      setProjects]      = useState([]);
  const [dateFrom,    setDateFrom]    = useState("");
  const [dateTo,      setDateTo]      = useState("");
  const [sortBy,      setSortBy]      = useState("date_desc");
  const [page,        setPage]        = useState(1);

  // MOBILE CHANGE: collapsible secondary filter panel (date + source)
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const role         = getRole();
  const isSuperAdmin = role === "superadmin";
  // Export approvals: super admin badge + open from the bell (?exportRequests=1).
  const { count: pendingExports, refresh: refreshPendingExports } = usePendingExportCount(isSuperAdmin);
  const location = useLocation();
  useEffect(() => {
    if (isSuperAdmin && new URLSearchParams(location.search).get("exportRequests") === "1") setShowExportReqs(true);
  }, [isSuperAdmin, location.search]);

  const [revealedPhone, setRevealedPhone] = useState(null);
  const [revealedEmail, setRevealedEmail] = useState(null);
  const [emailViewCounts, setEmailViewCounts] = useState(() => {
    try {
      const stored = sessionStorage.getItem("leadEmailViewCounts");
      return stored ? JSON.parse(stored) : {};
    } catch { return {}; }
  });

  const [viewCounts, setViewCounts] = useState(() => {
    try {
      const stored = sessionStorage.getItem("leadViewCounts");
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem("leadViewCounts", JSON.stringify(viewCounts));
    } catch { }
  }, [viewCounts]);

  useEffect(() => {
    try {
      sessionStorage.setItem("leadEmailViewCounts", JSON.stringify(emailViewCounts));
    } catch { }
  }, [emailViewCounts]);

  const revealTimerRef = useRef(null);

  const handleRevealPhone = async (e, leadId) => {
    e.stopPropagation();
    clearTimeout(revealTimerRef.current);
    setViewCounts(prev => ({ ...prev, [leadId]: (prev[leadId] || 0) + 1 }));
    setRevealedPhone(leadId);
    revealTimerRef.current = setTimeout(() => setRevealedPhone(null), 4000);
    try { await api.post(`/lead/admin/${leadId}/reveal-phone`); } catch { }
  };

  const emailRevealTimerRef = useRef(null);

  const handleRevealEmail = async (e, leadId) => {
    e.stopPropagation();
    clearTimeout(emailRevealTimerRef.current);
    setEmailViewCounts(prev => ({ ...prev, [leadId]: (prev[leadId] || 0) + 1 }));
    setRevealedEmail(leadId);
    emailRevealTimerRef.current = setTimeout(() => setRevealedEmail(null), 4000);
    try { await api.post(`/lead/admin/${leadId}/reveal-email`); } catch { }
  };

  useEffect(() => () => clearTimeout(revealTimerRef.current), []);
  useEffect(() => () => clearTimeout(emailRevealTimerRef.current), []);

  const handleLeadUpdated = useCallback((updatedLead) => {
    if (updatedLead._absorbedLeadId) {
      const absorbedId = updatedLead._absorbedLeadId;
      const survivorId = updatedLead.id;
      setAllLeads(prev =>
        prev
          .filter(l => l.id !== absorbedId && l._id !== absorbedId)
          .map(l => (l.id === survivorId || l._id === survivorId)
            ? { ...l, ...updatedLead }
            : l)
      );
      setSelected(prev =>
        prev && (prev.id === absorbedId)
          ? null
          : (prev && prev.id === survivorId ? { ...prev, ...updatedLead } : prev)
      );
      setRecordingsLead(prev =>
        prev && (prev.id === absorbedId)
          ? null
          : (prev && prev.id === survivorId ? { ...prev, ...updatedLead } : prev)
      );
      return;
    }

    if (updatedLead._merged) {
      setAllLeads(prev => prev.filter(l => l.id !== updatedLead.id));
      setSelected(prev => prev && prev.id === updatedLead.id ? null : prev);
      setRecordingsLead(prev => prev && prev.id === updatedLead.id ? null : prev);
      if (updatedLead._mergedTarget) {
        const target = updatedLead._mergedTarget;
        const targetId = target._id || target.id;
        setAllLeads(prev =>
          prev.map(l => (l.id === targetId || l._id === targetId)
            ? { ...l, ...mapLead(target) }
            : l
          )
        );
      }
      return;
    }

    setAllLeads(prev =>
      prev.map(l => l.id === updatedLead.id ? { ...l, ...updatedLead } : l)
    );
    setSelected(prev => prev && prev.id === updatedLead.id ? { ...prev, ...updatedLead } : prev);
    setRecordingsLead(prev => prev && prev.id === updatedLead.id ? { ...prev, ...updatedLead } : prev);
  }, []);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const PAGE_LIMIT = 500;

      // Fetch every lead page (in parallel once the total is known, via the
      // shared fetchAllPages helper — see src/utils/fetchAllPages.js) at the
      // same time as the users list, rather than sequencing them.
      // Page 1 is shown the moment it arrives; the rest fill in behind it.
      const [allRaw, usersRes] = await Promise.all([
        fetchAllPages(
          (page) => api.get(`/lead/admin/all?page=${page}&limit=${PAGE_LIMIT}`),
          {
            onFirstPage: (items, pages) => {
              if (pages > 1) { setAllLeads(items.map(mapLead)); setLoading(false); }
            },
          }
        ),
        api.get("/admin/company/users"),
      ]);

      setAllLeads(allRaw.map(mapLead));

      const userList = Array.isArray(usersRes.data)
        ? usersRes.data
        : (usersRes.data?.users || []);
      // "Unassigned" first so the employee filter can show only unassigned leads.
      setAgents(["Unassigned", ...userList.map(u => u.name).filter(Boolean)]);
    } catch {
      setError("Failed to load leads. Please refresh.");
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchLeads(); }, [fetchLeads]);

  useEffect(() => {
    api.get("/project/admin")
      .then(res => setProjects(Array.isArray(res.data) ? res.data : []))
      .catch(() => setProjects([]));
  }, []);

  const handleAdd = useCallback((newLead, isMerge = false) => {
    const mapped = mapLead({ ...newLead, _id: newLead.id || newLead._id });
    if (isMerge) {
      const absorbedId = String(newLead._absorbedLeadId || newLead.absorbedLeadId || "");
      setAllLeads(prev => {
        let updated = prev;
        if (absorbedId) {
          updated = updated.filter(l => l.id !== absorbedId && String(l._id || "") !== absorbedId);
        }
        const exists = updated.some(l => l.id === mapped.id || l._id === mapped._id);
        if (exists) {
          return updated.map(l => (l.id === mapped.id || l._id === mapped._id) ? { ...l, ...mapped } : l);
        }
        return [mapped, ...updated];
      });
    } else {
      setAllLeads(prev => [mapped, ...prev]);
      setPage(1);
    }
  }, []);

  // Last-call-outcome filter: the company's active outcomes + any outcome found on leads.
  const outcomeOptions = useMemo(() => {
    const fromCust = (getCustomization()?.outcomes || []).filter((o) => o && o.key && o.active !== false)
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map((o) => o.key);
    return [...new Set([...fromCust, ...allLeads.map((l) => l.lastOutcome).filter(Boolean)])];
  }, [allLeads]);
  // Customize CRM → Lead Filters (custom fields marked "Use as filter"): dropdown options, or values found on leads.
  const customFilterDefs = useMemo(() => activeCustomFields().filter((f) => f.filterable).slice(0, 6).map((f) => {
    const opts = (f.type === "select" || f.type === "multiselect") && Array.isArray(f.options) && f.options.length
      ? f.options
      : [...new Set(allLeads.flatMap((l) => { const v = l.customFields?.[f.key]; return Array.isArray(v) ? v : (v ? [v] : []); }).map(String))].sort();
    return { key: f.key, label: f.label, values: opts };
  }).filter((f) => f.values.length), [allLeads]);

  const uniqueSources = useMemo(() =>
    [...new Set(allLeads.map(l => l.source).filter(s => s && s !== "—"))],
  [allLeads]);

  // Counts per status TYPE (Customize CRM → Statuses) so renamed / custom
  // statuses land in the right pill.
  const kpi = useMemo(() => {
    const live = (l) => !l.isClosed && !l.mergedInto;
    const inCat = (cat) => (l) => live(l) && statusCategory(l.status) === cat;
    return {
      total:      allLeads.length,
      converted:  allLeads.filter(inCat("won")).length,
      inProgress: allLeads.filter(inCat("open")).length,
      notInt:     allLeads.filter(inCat("lost")).length,
      newLeads:   allLeads.filter(inCat("new")).length,
      merged:     allLeads.filter(l => !!l.mergedInto).length,
      closed:     allLeads.filter(l => l.isClosed && !l.mergedInto).length,
    };
  }, [allLeads, cz.c]); // eslint-disable-line react-hooks/exhaustive-deps

  const displayed = useMemo(() => {
    let res = allLeads.filter(l => {
      const q           = search.toLowerCase();
      const matchSearch = !q || l.name.toLowerCase().includes(q) || l.phone.includes(q) ||
        (l.email  && l.email.toLowerCase().includes(q)) ||
        (l.secondaryPhone && l.secondaryPhone.includes(q)) ||
        (l.mergedSourceName && l.mergedSourceName.toLowerCase().includes(q));

      const { label: displayLabel } = getLeadDisplayStatus(l);
      // filterSt: "All" | status key / label | "cat:<type>" (KPI pills) | Merged | Closed
      const matchSt     = filterSt    === "All" || displayLabel === filterSt ||
        (!l.isClosed && !l.mergedInto && (l.status === filterSt ||
          (filterSt.startsWith("cat:") && statusCategory(l.status) === filterSt.slice(4))));
      const matchAgent  = filterAgent === "All" || l.agent   === filterAgent;
      const matchSrc    = filterSrc   === "All" || l.source  === filterSrc;
      const matchTemp   = filterTemp  === "All" || l.Quality === filterTemp || l.leadCategory === filterTemp;
      const matchProject = filterProject === "All" ||
        (l.projects || []).some(p =>
          (p?._id ? String(p._id) : String(p)) === filterProject
        );

      const matchLang   = !filterLang ? true : (filterLang === "none" ? !l.language : l.language === filterLang);
      const matchProposal = filterProposal === "All" || (filterProposal === "sent" ? l.proposalSent : !l.proposalSent);
      const matchOutcome  = filterOutcome === "All" || (filterOutcome === "none" ? !l.lastOutcome : l.lastOutcome === filterOutcome);
      const matchCustom   = Object.entries(filterCustom).every(([k, want]) => {
        if (!want || want === "All") return true;
        const have = l.customFields?.[k];
        return Array.isArray(have) ? have.map(String).includes(want) : String(have ?? "") === want;
      });

      let matchDate = true;
      if (dateFrom) matchDate = matchDate && new Date(l._raw_date) >= new Date(dateFrom);
      if (dateTo)   matchDate = matchDate && new Date(l._raw_date) <= new Date(dateTo + "T23:59:59");

      return matchSearch && matchSt && matchAgent && matchSrc && matchTemp && matchDate && matchProject && matchLang && matchProposal && matchOutcome && matchCustom;
    });
    return res.slice().sort((a, b) => {
      if (sortBy === "date_desc") return new Date(b._raw_date || 0) - new Date(a._raw_date || 0);
      if (sortBy === "date_asc")  return new Date(a._raw_date || 0) - new Date(b._raw_date || 0);
      if (sortBy === "name_asc")  return a.name.localeCompare(b.name);
      if (sortBy === "status")    return a.status.localeCompare(b.status);
      return 0;
    });
  }, [allLeads, search, filterSt, filterAgent, filterSrc, filterTemp, dateFrom, dateTo, sortBy, filterProject, filterLang, filterProposal, filterOutcome, filterCustom]);
  const proposalCount = useMemo(() => allLeads.filter((l) => l.proposalSent).length, [allLeads]);

  const totalPages = Math.ceil(displayed.length / PER_PAGE);
  // Never get stuck on an empty page: when filters shrink the list below the
  // current page, go back to page 1. Every page change starts at the top.
  useEffect(() => { if (page > 1 && page > totalPages) setPage(1); }, [page, totalPages]);
  useEffect(() => { scrollPageTop(); }, [page]);
  const paged      = displayed.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  // Bulk-assign helpers — only unassigned leads are selectable.
  const unassignedInView = useMemo(() => displayed.filter((l) => l.unassigned), [displayed]);
  const unassignedOnPage = paged.filter((l) => l.unassigned);
  const pageAllSelected  = unassignedOnPage.length > 0 && unassignedOnPage.every((l) => selectedIds.has(l.id));
  const togglePage = () => setSelectedIds((prev) => {
    const n = new Set(prev);
    unassignedOnPage.forEach((l) => (pageAllSelected ? n.delete(l.id) : n.add(l.id)));
    return n;
  });
  // Drop selections for leads that are no longer unassigned (after a reload).
  useEffect(() => {
    setSelectedIds((prev) => {
      if (!prev.size) return prev;
      const still = new Set(allLeads.filter((l) => l.unassigned).map((l) => l.id));
      const n = new Set([...prev].filter((id) => still.has(id)));
      return n.size === prev.size ? prev : n;
    });
  }, [allLeads]);

  const clearFilters = () => {
    setSearch(""); setFilterSt("All"); setFilterAgent("All"); setFilterSrc("All");
    setFilterTemp("All"); setFilterProject("All"); setFilterLang(""); setFilterProposal("All"); setFilterOutcome("All"); setFilterCustom({}); setDateFrom(""); setDateTo(""); setPage(1);
    scrollPageTop();
    setShowMoreFilters(false);
  };

  // MOBILE CHANGE: track whether secondary filters are active to show badge on toggle button
  const hasSecondaryFilters = filterSrc !== "All" || !!dateFrom || !!dateTo;

  const showSourceCol = filterSrc  !== "All";
  const showStatusCol = filterSt   !== "All";
  const showTempCol   = filterTemp !== "All";
  const showDateCol   = !!dateFrom || !!dateTo;

  const exportToCSV = useCallback(() => {
    if (!displayed.length) return;
    const headers = ["Name","Phone","Email","Employee","Source","Campaign","Date","Status","Quality","Lead Score","Max Score","Qualification %","Lead Category","Calls","Last Outcome","Last Called","Remark"];
    const escape  = v => { const s = String(v ?? "").replace(/"/g, '""'); return /[",\n\r]/.test(s) ? `"${s}"` : s; };
    const rows    = displayed.map(l => {
      const pct =
        l.qualificationPercentage != null
          ? l.qualificationPercentage
          : (l.maxScore && l.leadScore != null)
          ? Math.round((l.leadScore / l.maxScore) * 10000) / 100
          : "";
      return [
        l.name, l.phone, l.email, l.agent, l.source, l.campaign, l.date, l.status,
        l.Quality || "",
        l.leadScore != null ? l.leadScore : "",
        l.maxScore != null ? l.maxScore : "",
        pct === "" ? "" : `${pct}%`,
        l.leadCategory || l.Quality || "",
        l.callHistory.length, l.lastOutcome || "",
        l.lastCalledAt ? new Date(l.lastCalledAt).toLocaleDateString("en-GB") : "", l.remark,
      ].map(escape).join(",");
    });
    const blob = new Blob([[headers.join(","), ...rows].join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `leads_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  }, [displayed]);

  const INP = "px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#13161E] text-[14px] text-[#0F1117] dark:text-[#F0F2FA] focus:outline-none focus:border-[#2563EB] transition";

  return (
    <div className="bg-[#F8F9FC] dark:bg-[#0D0F14] min-h-screen px-3 py-4 md:px-6 md:py-8 overflow-x-hidden">

      {showAdd    && <AddLeadModal   onClose={() => setShowAdd(false)}    onAdd={handleAdd}    isSuperAdmin={isSuperAdmin} />}
      {showImport && <ImportCSVModal onClose={() => { setShowImport(false); refreshUnassigned(); }} onImported={() => { fetchLeads(); refreshUnassigned(); }} existingLeads={allLeads} isSuperAdmin={isSuperAdmin} />}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-xl">
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#0F1117] dark:bg-[#F0F2FA] text-white dark:text-[#0F1117] shadow-2xl">
            <span className="text-[14px] font-semibold">{selectedIds.size} lead{selectedIds.size === 1 ? "" : "s"} selected</span>
            <button onClick={clearSelected} className="text-[13px] opacity-70 hover:opacity-100 underline">Clear</button>
            <button onClick={() => setShowPicker(true)}
              className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-[14px] font-semibold hover:bg-violet-700">
              Assign to employee
            </button>
          </div>
        </div>
      )}
      {showPicker && (
        <EmployeePickerModal
          leadIds={[...selectedIds]}
          onClose={() => setShowPicker(false)}
          onDone={({ claimed, skipped, employee }) => {
            setShowPicker(false);
            clearSelected();
            showToast(skipped
              ? `${claimed} assigned to ${employee.name}. ${skipped} were already assigned by someone else.`
              : `${claimed} lead${claimed === 1 ? "" : "s"} assigned to ${employee.name}.`);
            fetchLeads();
            refreshUnassigned();
          }}
        />
      )}
      {showUnassigned && <UnassignedLeadsModal onClose={() => { setShowUnassigned(false); refreshUnassigned(); }} onAssigned={() => { fetchLeads(); refreshUnassigned(); }} />}
      {showAsgSettings && <AssignmentSettingsModal onClose={() => setShowAsgSettings(false)} />}
      {showExportReqs && isSuperAdmin && <ExportRequestsModal onClose={() => { setShowExportReqs(false); refreshPendingExports(); }} onChanged={refreshPendingExports} />}

      {/* Header */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-[26px] font-bold text-[#0F1117] dark:text-[#F0F2FA]">Lead Management</h1>
          <p className="text-[15px] text-[#8B92A9] dark:text-[#565C75] mt-0.5">
            Full pipeline view — click any lead to see its complete journey
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!isSuperAdmin && (
            <button onClick={() => setShowAdd(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#059669] text-white text-[14px] font-semibold hover:bg-emerald-700 transition">
              <Plus className="w-3.5 h-3.5" /> Add Lead
            </button>
          )}
          <button onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#7C3AED] text-white text-[14px] font-semibold hover:bg-violet-700 transition">
            <Upload className="w-3.5 h-3.5" /> Import CSV
          </button>
          <button onClick={() => setShowUnassigned(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F8F9FC] dark:hover:bg-[#13161E] transition">
            Unassigned
            {unassignedCount > 0 && (
              <span className="min-w-[20px] px-1.5 py-0.5 rounded-full bg-[#7C3AED] text-white text-[11px] font-bold leading-none">{unassignedCount > 999 ? "999+" : unassignedCount}</span>
            )}
          </button>
          {isSuperAdmin && (
            <button onClick={() => setShowAsgSettings(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F8F9FC] dark:hover:bg-[#13161E] transition">
              Assignment settings
            </button>
          )}
          {!isSuperAdmin && <AdminExportButton />}
          {isSuperAdmin && (
            <button onClick={() => setShowExportReqs(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27] text-[14px] font-semibold text-[#4B5168] dark:text-[#9DA3BB] hover:bg-[#F8F9FC] dark:hover:bg-[#13161E] transition">
              Export requests
              {pendingExports > 0 && (
                <span className="min-w-[20px] px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold leading-none">{pendingExports}</span>
              )}
            </button>
          )}
          {isSuperAdmin && (
            <button onClick={exportToCSV} disabled={!displayed.length}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27] text-[14px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-40 disabled:cursor-not-allowed transition">
              <Download className="w-3.5 h-3.5" /> Export CSV
              {displayed.length > 0 && (
                <span className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[12px] font-bold px-1.5 py-0.5 rounded-full">
                  {displayed.length}
                </span>
              )}
            </button>
          )}
          <button onClick={fetchLeads} className="p-2 rounded-xl border border-[#E4E7EF] dark:border-[#262A38] bg-white dark:bg-[#1A1D27] text-[#8B92A9] hover:text-[#2563EB] transition" title="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI pills */}
      <div className="flex flex-wrap gap-3 mb-6">
        {[
          { label: "Total",          value: kpi.total,      color: "#2563EB", bg: "bg-blue-50 dark:bg-blue-950/30",       text: "text-blue-700 dark:text-blue-300",       filter: "All" },
          { label: catLabel("new", "New"),             value: kpi.newLeads,   color: "#2563EB", bg: "bg-blue-50 dark:bg-blue-950/30",       text: "text-blue-600 dark:text-blue-400",       filter: "cat:new" },
          { label: catLabel("open", "In Progress"),    value: kpi.inProgress, color: "#D97706", bg: "bg-amber-50 dark:bg-amber-950/30",     text: "text-amber-600 dark:text-amber-400",     filter: "cat:open" },
          { label: catLabel("won", "Converted"),       value: kpi.converted,  color: "#059669", bg: "bg-emerald-50 dark:bg-emerald-950/30", text: "text-emerald-600 dark:text-emerald-400", filter: "cat:won" },
          { label: catLabel("lost", "Not Interested"), value: kpi.notInt,     color: "#DC2626", bg: "bg-red-50 dark:bg-red-950/30",         text: "text-red-600 dark:text-red-400",         filter: "cat:lost" },
          { label: "Merged",         value: kpi.merged,     color: "#D97706", bg: "bg-yellow-50 dark:bg-yellow-950/30",   text: "text-yellow-700 dark:text-yellow-400",   filter: "Merged" },
          { label: "Closed",         value: kpi.closed,     color: "#DC2626", bg: "bg-red-50 dark:bg-red-950/30",         text: "text-red-700 dark:text-red-400",         filter: "Closed" },
        ].map(s => (
          <button key={s.label}
            onClick={() => { setFilterSt(filterSt === s.filter ? "All" : s.filter); setPage(1); }}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 transition font-semibold text-[15px] ${s.bg} ${s.text} ${filterSt === s.filter ? "" : "border-transparent"}`}
            style={{ borderColor: filterSt === s.filter ? s.color : undefined }}>
            <span className="text-[20px] font-black">{s.value}</span>
            {s.label}
          </button>
        ))}
      </div>

      {/* ── Filters ── */}
      <div className="bg-white dark:bg-[#1A1D27] border border-[#E4E7EF] dark:border-[#262A38] rounded-2xl p-4 mb-4">

        {/* Row 1 — always visible: search + employee + quality + sort */}
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8B92A9]" />
            <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, phone, email…" className={INP + " pl-9 w-full"} />
          </div>

          {/* Employee — always visible */}
          <AgentSelect value={filterAgent} onChange={(val) => { setFilterAgent(val); setPage(1); }} agents={agents} className={INP} />

          {/* Quality — always visible */}
          <select value={filterTemp} onChange={e => { setFilterTemp(e.target.value); setPage(1); }} className={INP}>
            <option value="All">All qualities</option>
            {activeTemperatures().map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>

          {/* Last call outcome */}
          <select value={filterOutcome} onChange={e => { setFilterOutcome(e.target.value); setPage(1); }} className={INP} title="Filter by the last call outcome">
            <option value="All">All outcomes</option>
            {outcomeOptions.map(o => <option key={o} value={o}>{outcomeLabel(o)}</option>)}
            <option value="none">Not called yet</option>
          </select>

          {/* Customize CRM → Lead Filters */}
          {customFilterDefs.map(cf => (
            <select key={cf.key} value={filterCustom[cf.key] || "All"} onChange={e => { const v = e.target.value; setFilterCustom(p => ({ ...p, [cf.key]: v })); setPage(1); }} className={INP} title={`Filter by ${cf.label}`}>
              <option value="All">All {cf.label.toLowerCase()}</option>
              {cf.values.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          ))}

          {/* Proposal — always visible */}
          <select value={filterProposal} onChange={e => { setFilterProposal(e.target.value); setPage(1); }} className={INP} title="Filter by whether a proposal was sent">
            <option value="All">All proposals</option>
            <option value="sent">Proposal sent ({proposalCount})</option>
            <option value="not_sent">No proposal yet ({Math.max(0, allLeads.length - proposalCount)})</option>
          </select>

          {/* Sort — always visible on desktop, hidden on mobile (in secondary panel) */}
          <select value={sortBy} onChange={e => setSortBy(e.target.value)} className={`${INP} hidden sm:block`}>
            <option value="date_desc">Newest first</option>
            <option value="date_asc">Oldest first</option>
            <option value="name_asc">Name A–Z</option>
            <option value="status">By status</option>
          </select>

          {/* Desktop-only: Project filter */}
          <span className="hidden sm:inline-flex"><LanguageFilter value={filterLang} onChange={v => { setFilterLang(v); setPage(1); }} /></span>
          <select value={filterProject} onChange={e => { setFilterProject(e.target.value); setPage(1); }} className={`${INP} hidden sm:block`}>
            <option value="All">All Projects</option>
            {projects.map(p => (
              <option key={String(p._id)} value={String(p._id)}>{p.name}</option>
            ))}
          </select>

          {/* Desktop-only: Source filter */}
          <select value={filterSrc} onChange={e => { setFilterSrc(e.target.value); setPage(1); }} className={`${INP} hidden sm:block`}>
            <option value="All">All sources</option>
            {uniqueSources.map(s => <option key={s}>{s}</option>)}
          </select>

          {/* Desktop-only: Date range */}
          <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(1); }} className={`${INP} hidden sm:block`} title="From date" />
          <input type="date" value={dateTo}   onChange={e => { setDateTo(e.target.value);   setPage(1); }} className={`${INP} hidden sm:block`} title="To date" />

          {/* MOBILE CHANGE: "More filters" toggle button — only visible on mobile */}
          <button
            onClick={() => setShowMoreFilters(v => !v)}
            className={`sm:hidden relative flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[14px] font-semibold transition
              ${showMoreFilters || hasSecondaryFilters
                ? "border-[#2563EB] text-[#2563EB] bg-[#EEF3FF] dark:bg-[#1A2540] dark:border-[#2563EB]"
                : "border-[#E4E7EF] dark:border-[#262A38] text-[#4B5168] dark:text-[#9DA3BB] bg-white dark:bg-[#13161E]"}`}
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
            {hasSecondaryFilters && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#2563EB] text-white text-[10px] font-black flex items-center justify-center leading-none">
                {(filterSrc !== "All" ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0)}
              </span>
            )}
          </button>

          {/* Clear button */}
          {(search || filterSt !== "All" || filterAgent !== "All" || filterSrc !== "All" || filterTemp !== "All" || filterProject !== "All" || filterProposal !== "All" || filterOutcome !== "All" || Object.values(filterCustom).some((v) => v && v !== "All") || dateFrom || dateTo) && (
            <button onClick={clearFilters}
              className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-800 text-red-500 text-[14px] font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 transition">
              <span className="flex items-center gap-1"><X className="w-3 h-3" /> Clear</span>
            </button>
          )}
        </div>

        {/* MOBILE CHANGE: expanded secondary filters — mobile only */}
        {showMoreFilters && (
          <div className="sm:hidden mt-3 pt-3 border-t border-[#E4E7EF] dark:border-[#262A38] flex flex-col gap-3">
            {/* Source */}
            <div>
              <p className="text-[11px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Source</p>
              <select value={filterSrc} onChange={e => { setFilterSrc(e.target.value); setPage(1); }} className={INP + " w-full"}>
                <option value="All">All sources</option>
                {uniqueSources.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>

            {/* Project */}
            <div>
              <p className="text-[11px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Project</p>
              <select value={filterProject} onChange={e => { setFilterProject(e.target.value); setPage(1); }} className={INP + " w-full"}>
                <option value="All">All Projects</option>
                {projects.map(p => (
                  <option key={String(p._id)} value={String(p._id)}>{p.name}</option>
                ))}
              </select>
            </div>

            {/* Date range — two inputs side by side on mobile */}
            <div>
              <p className="text-[11px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Date Range</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-[11px] text-[#8B92A9] mb-1">From</p>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={e => { setDateFrom(e.target.value); setPage(1); }}
                    className={INP + " w-full"}
                  />
                </div>
                <div>
                  <p className="text-[11px] text-[#8B92A9] mb-1">To</p>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={e => { setDateTo(e.target.value); setPage(1); }}
                    className={INP + " w-full"}
                  />
                </div>
              </div>
            </div>

            {/* Sort — mobile */}
            <div>
              <p className="text-[11px] font-bold text-[#8B92A9] uppercase tracking-widest mb-1.5">Sort</p>
              <select value={sortBy} onChange={e => setSortBy(e.target.value)} className={INP + " w-full"}>
                <option value="date_desc">Newest first</option>
                <option value="date_asc">Oldest first</option>
                <option value="name_asc">Name A–Z</option>
                <option value="status">By status</option>
              </select>
            </div>

            {/* Apply / close button */}
            <button
              onClick={() => setShowMoreFilters(false)}
              className="w-full py-2.5 rounded-xl bg-[#2563EB] text-white text-[14px] font-semibold hover:bg-blue-700 transition"
            >
              Apply Filters
            </button>
          </div>
        )}

        <p className="text-[13px] text-[#8B92A9] dark:text-[#565C75] mt-2">
          {displayed.length} leads found{displayed.length !== allLeads.length ? ` (filtered from ${allLeads.length})` : ""}
        </p>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 flex items-center gap-3 px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-[14px]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
          <button onClick={fetchLeads} className="ml-auto underline font-semibold">Retry</button>
        </div>
      )}

      {/* Bulk-assign hint / select-all for unassigned leads */}
      {!loading && unassignedInView.length > 0 && (filterAgent === "Unassigned" || selectedIds.size > 0) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F3FF] dark:bg-[#1E1B2E] border border-[#DDD6FE] dark:border-[#3B2F63] text-[13px] text-[#4C1D95] dark:text-[#DDD6FE]">
          <span>{selectedIds.size} of {unassignedInView.length} unassigned lead{unassignedInView.length === 1 ? "" : "s"} selected.</span>
          {selectedIds.size < unassignedInView.length && (
            <button onClick={() => setSelectedIds(new Set(unassignedInView.map((l) => l.id)))} className="font-semibold underline">
              Select all {unassignedInView.length}
            </button>
          )}
          {selectedIds.size > 0 && <button onClick={clearSelected} className="font-semibold underline">Clear selection</button>}
        </div>
      )}

      {/* Table */}
      <div className="bg-white dark:bg-[#1A1D27] border border-[#E4E7EF] dark:border-[#262A38] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-[#8B92A9]">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span className="text-[15px]">Loading leads…</span>
          </div>
        ) : paged.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Search className="w-12 h-12 text-[#E4E7EF] dark:text-[#262A38]" />
            <p className="text-[18px] font-semibold text-[#0F1117] dark:text-[#F0F2FA]">
              {allLeads.length === 0 ? "No leads yet" : "No leads match your filters"}
            </p>
            {allLeads.length === 0 ? (
              !isSuperAdmin && (
                <button onClick={() => setShowAdd(true)}
                  className="mt-1 flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] text-white text-[15px] font-semibold hover:bg-emerald-700 transition">
                  <Plus className="w-3.5 h-3.5" /> Add first lead
                </button>
              )
            ) : (
              <button onClick={clearFilters} className="mt-1 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-[14px] font-semibold hover:bg-blue-700 transition">
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[14px] table-fixed">
                <colgroup>
                  <col className="w-[40px]" />
                  <col className="w-[160px]" />
                  <col className="w-[140px]" />
                  <col className="w-[110px]" />
                  {showSourceCol && <col className="w-[120px]" />}
                  <col className="w-[100px]" />
                  {showDateCol   && <col className="w-[80px]" />}
                  {showStatusCol && <col className="w-[90px]" />}
                  {showTempCol   && <col className="w-[70px]" />}
                  <col className="w-[120px]" />
                  <col className="w-[100px]" />
                </colgroup>
                <thead>
                  <tr className="bg-[#F8F9FC] dark:bg-[#13161E] border-b border-[#E4E7EF] dark:border-[#262A38]">
                    <th className="pl-3 pr-1 py-2.5 text-left">
                      <input type="checkbox" checked={pageAllSelected} onChange={togglePage}
                        disabled={unassignedOnPage.length === 0}
                        title={unassignedOnPage.length ? "Select the unassigned leads on this page" : "No unassigned leads on this page"}
                        aria-label="Select unassigned leads on this page"
                        className="w-4 h-4 accent-[#7C3AED] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed" />
                    </th>
                    {[
                      "Lead",
                      "Contact",
                      "Employee",
                      ...(showSourceCol ? ["Source"] : []),
                      "Project",
                      ...(showDateCol ? ["Date"] : []),
                      ...(showStatusCol ? ["Status"] : []),
                      ...(showTempCol ? ["Quality"] : []),
                      "Last Outcome",
                      "",
                    ].map(h => (
                      <th key={h} className="px-2.5 py-2.5 text-left text-[11px] font-bold text-[#8B92A9] dark:text-[#565C75] uppercase tracking-widest whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2FA] dark:divide-[#1E2130]">
                  {paged.map(l => {
                    const { config: sc } = getLeadDisplayStatus(l);
                    const isRevealed = revealedPhone === l.id;
                    const viewCount  = viewCounts[l.id] || 0;
                    const maskedPhone = maskPhone(l.phone, isSuperAdmin);

                    return (
                      <tr key={l.id}
                        className={`${selectedIds.has(l.id) ? "bg-[#F5F3FF] dark:bg-[#1E1B2E]" : ""} hover:bg-[#F8F9FC] dark:hover:bg-[#13161E] transition cursor-pointer group`}
                        onClick={() => setSelected(l)}
                      >
                        <td className="pl-3 pr-1 py-2.5" onClick={(e) => e.stopPropagation()}>
                          {l.unassigned && (
                            <input type="checkbox" checked={selectedIds.has(l.id)} onChange={() => toggleSelected(l.id)}
                              aria-label={`Select ${l.name}`} className="w-4 h-4 accent-[#7C3AED] cursor-pointer" />
                          )}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black shrink-0"
                              style={{ background: (sc.dot || "#2563EB") + "20", color: sc.dot || "#2563EB" }}>
                              {l.name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-[#0F1117] dark:text-[#F0F2FA] truncate text-[14px]">{l.name}</p>
                              <p className="text-[11px] text-[#8B92A9]">{daysSince(l._raw_date) || "—"}</p>
                              {l.proposalSent && (
                                <span
                                  className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/30 text-[10px] font-semibold text-[#7C3AED]"
                                  title={l.proposalSentAt ? `Proposal sent ${new Date(l.proposalSentAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}` : "Proposal sent"}
                                >
                                  <FileText className="w-3 h-3" /> Proposal{l.proposalCount > 1 ? ` ×${l.proposalCount}` : ""}
                                </span>
                              )}
                              {l.leadScore != null && (
                                <div className="mt-0.5">
                                  <QualificationScore lead={l} showCategory={false} />
                                </div>
                              )}
                              <div className="mt-0.5" onClick={(e) => e.stopPropagation()}>
                                <LeadLanguageBadge lead={l} onChange={(id, lang) => setAllLeads(prev => prev.map(x => String(x._id) === String(id) ? { ...x, language: lang } : x))} />
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-1 flex-wrap">
                            {isSuperAdmin ? (
                              <span className="font-mono text-[#0F1117] dark:text-[#F0F2FA] text-[13px]">{l.phone || "—"}</span>
                            ) : isRevealed ? (
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[#0F1117] dark:text-[#F0F2FA] text-[13px] animate-pulse">{l.phone || "—"}</span>
                                <span className="inline-block w-6 h-1 rounded-full bg-[#E4E7EF] dark:bg-[#262A38] overflow-hidden">
                                  <span className="block h-full bg-[#2563EB] rounded-full" style={{ animation: "shrink 4s linear forwards" }} />
                                </span>
                              </div>
                            ) : (
                              <button onClick={(e) => handleRevealPhone(e, l.id)} className="flex items-center gap-1 group/phone" title="Click to reveal number">
                                <span className="font-mono text-[#8B92A9] dark:text-[#565C75] tracking-widest text-[13px] select-none">{maskedPhone}</span>
                                <Eye className="w-3 h-3 text-[#C4C9D9] dark:text-[#3E4257] group-hover/phone:text-[#2563EB] transition shrink-0" />
                              </button>
                            )}
                            {!isSuperAdmin && viewCount > 0 && (
                              <span title={`Viewed ${viewCount}x`}
                                className={`text-[11px] font-bold px-1 py-0.5 rounded-full leading-none flex items-center gap-0.5 shrink-0
                                  ${viewCount >= 5 ? "bg-red-100 dark:bg-red-950/40 text-red-600"
                                  : viewCount >= 3 ? "bg-amber-100 dark:bg-amber-950/40 text-amber-600"
                                  : "bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB]"}`}>
                                <Eye className="w-2 h-2" />{viewCount}
                              </span>
                            )}
                            {l.secondaryPhone && (
                              <span title="Has secondary number" className="text-[11px] font-bold px-1 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/40 text-blue-600 shrink-0">+1</span>
                            )}
                          </div>
                          {l.email && (
                            <div className="mt-0.5 flex items-center gap-1">
                              {isSuperAdmin ? (
                                <p className="text-[11px] text-[#0F1117] dark:text-[#F0F2FA] truncate font-mono" title={l.email}>{l.email}</p>
                              ) : revealedEmail === l.id ? (
                                <p className="text-[11px] text-[#0F1117] dark:text-[#F0F2FA] truncate font-mono animate-pulse">{l.email}</p>
                              ) : (
                                <button onClick={(e) => handleRevealEmail(e, l.id)} className="flex items-center gap-0.5 group/email" title="Reveal email">
                                  <p className="text-[11px] text-[#8B92A9] truncate font-mono select-none">{maskEmail(l.email, isSuperAdmin)}</p>
                                  <Eye className="w-2.5 h-2.5 text-[#C4C9D9] group-hover/email:text-[#2563EB] transition shrink-0" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-full bg-purple-100 dark:bg-purple-950/40 flex items-center justify-center text-[10px] font-black text-purple-600 dark:text-purple-400 shrink-0">
                              {(l.agent || "?").charAt(0).toUpperCase()}
                            </div>
                            <span className="text-[#0F1117] dark:text-[#F0F2FA] truncate text-[13px]">{l.agent || "Unassigned"}</span>
                          </div>
                          {l.reassignCount > 0 && (
                            <p className="text-[11px] text-purple-400 mt-0.5">{l.reassignCount}× reassigned</p>
                          )}
                        </td>

                        {showSourceCol && (
                          <td className="px-2.5 py-2.5">
                            <p className="text-[#0F1117] dark:text-[#F0F2FA] truncate text-[13px]">{l.source}</p>
                            {l.campaign !== "—" && (
                              <p className="text-[11px] text-[#8B92A9] truncate">{l.campaign}</p>
                            )}
                            {l.adSetName && (
                              <p className="text-[11px] text-[#E1306C] truncate flex items-center gap-1"><Megaphone className="w-3 h-3 shrink-0" /> {l.adSetName}</p>
                            )}
                          </td>
                        )}

                        <td className="px-2.5 py-2.5">
                          {l.projects && l.projects.length > 0 ? (
                            <div className="flex flex-col gap-0.5">
                              {l.projects.slice(0, 2).map((p, pi) => {
                                const pName  = p?.name  || "Project";
                                const pColor = p?.color || "#2563EB";
                                return (
                                  <span
                                    key={pi}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold truncate"
                                    style={{ background: pColor + "18", color: pColor }}
                                    title={pName}
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: pColor }} />
                                    {pName}
                                  </span>
                                );
                              })}
                              {l.projects.length > 2 && (
                                <span className="text-[11px] font-semibold text-[#2563EB] dark:text-[#4F8EF7]">+{l.projects.length - 2} more</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[13px] text-[#C4C9D9] dark:text-[#3E4257]">—</span>
                          )}
                        </td>

                        {showDateCol && (
                          <td className="px-2.5 py-2.5 text-[13px] text-[#0F1117] dark:text-[#F0F2FA] whitespace-nowrap">{l.date}</td>
                        )}
                        {showStatusCol && (
                          <td className="px-2.5 py-2.5"><StatusBadge lead={l} /></td>
                        )}
                        {showTempCol && (
                          <td className="px-2.5 py-2.5"><TempBadge temp={l.Quality} /></td>
                        )}

                        <td className="px-2.5 py-2.5">
                          {l.lastOutcome ? (
                            <div>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${outcomeStyle(l.lastOutcome).bg} ${outcomeStyle(l.lastOutcome).text}`}>{outcomeLabel(l.lastOutcome)}</span>
                              {l.lastCalledAt && <p className="text-[11px] text-[#8B92A9] mt-0.5">{daysSince(l.lastCalledAt)}</p>}
                              {l.lastRemark && <p className="text-[11px] text-[#8B92A9] truncate italic mt-0.5">"{l.lastRemark}"</p>}
                            </div>
                          ) : (
                            <span className="text-[12px] text-[#8B92A9]">No calls</span>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              title="Recordings & AI"
                              onClick={e => { e.stopPropagation(); setRecordingsLead(l); }}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[12px] font-semibold bg-violet-50 dark:bg-violet-950/30 text-violet-600 dark:text-violet-400 hover:bg-violet-100 dark:hover:bg-violet-900/40 border border-violet-100 dark:border-violet-900/50 transition whitespace-nowrap"
                            >
                              <Mic className="w-3 h-3" />
                              AI
                            </button>
                            <button
                              onClick={e => { e.stopPropagation(); setSelected(l); }}
                              className="w-6 h-6 rounded-lg bg-[#EEF3FF] dark:bg-[#1A2540] text-[#2563EB] dark:text-[#4F8EF7] opacity-0 group-hover:opacity-100 transition flex items-center justify-center"
                            >
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <style>{`
              @keyframes shrink {
                from { width: 100%; }
                to   { width: 0%; }
              }
              @keyframes fade-in {
                from { opacity: 0; transform: translateY(8px); }
                to   { opacity: 1; transform: translateY(0); }
              }
              .animate-fade-in { animation: fade-in 0.2s ease forwards; }
            `}</style>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-5 py-3 border-t border-[#E4E7EF] dark:border-[#262A38] flex items-center justify-between bg-[#F8F9FC] dark:bg-[#13161E]">
                <span className="text-[13px] text-[#8B92A9]">
                  Showing {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, displayed.length)} of {displayed.length}
                </span>
                <div className="flex items-center gap-1">
                  <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                    className="w-7 h-7 rounded-lg border border-[#E4E7EF] dark:border-[#262A38] flex items-center justify-center text-[#8B92A9] hover:bg-white dark:hover:bg-[#1A1D27] disabled:opacity-40 transition">
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                    const n = Math.max(1, Math.min(totalPages - 4, page - 2)) + i;
                    return (
                      <button key={n} onClick={() => setPage(n)}
                        className={`w-7 h-7 rounded-lg text-[13px] font-semibold transition ${page === n ? "bg-[#2563EB] text-white" : "border border-[#E4E7EF] dark:border-[#262A38] text-[#8B92A9] hover:bg-white dark:hover:bg-[#1A1D27]"}`}>
                        {n}
                      </button>
                    );
                  })}
                  <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                    className="w-7 h-7 rounded-lg border border-[#E4E7EF] dark:border-[#262A38] flex items-center justify-center text-[#8B92A9] hover:bg-white dark:hover:bg-[#1A1D27] disabled:opacity-40 transition">
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Journey drawer */}
      {selected && (
        <LeadJourneyDrawer
          lead={selected}
          onClose={() => setSelected(null)}
          isSuperAdmin={isSuperAdmin}
          maskPhone={maskPhone}
          maskEmail={maskEmail}
          onLeadUpdated={handleLeadUpdated}
          onToast={showToast}
          showNurtureFields={showNurtureFields}
        />
      )}

      {/* Recordings & AI drawer */}
      {recordingsLead && (
        <RecordingsDrawer
          lead={recordingsLead}
          onClose={() => setRecordingsLead(null)}
          isSuperAdmin={isSuperAdmin}
          onLeadUpdated={handleLeadUpdated}
          onToast={showToast}
        />
      )}

      {/* Quotations for one lead */}
      {quotationLead && (
        <QuotationModal
          lead={quotationLead}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setQuotationLead(null)}
          onToast={showToast}
        />
      )}

      {/* Toast */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onDismiss={() => setToast(null)}
        />
      )}
    </div>
  );
}
