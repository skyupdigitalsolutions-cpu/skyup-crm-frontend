// src/finance/NotesPage.jsx — Finance Dashboard → Notes (date-wise log with an Add button).
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Trash2, Loader2, Pencil, Check, X } from "lucide-react";
import { listNotes, createNote, updateNote, deleteNote } from "./hrApi";

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] outline-none focus:border-emerald-500 dark:border-[#2A3040] dark:bg-[#141925] dark:text-slate-100";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50";
const fmtDay = (d) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
// IST calendar day (toISOString alone gives yesterday before 5:30 AM IST).
const istDay = (d = new Date()) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10);

export default function NotesPage() {
  const [list, setList] = useState(null);
  const [date, setDate] = useState(() => istDay());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);   // { id, text, date }
  const load = async () => { try { const d = await listNotes(); setList(d.notes || []); } catch { setList([]); toast.error("Could not load notes."); } };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!text.trim()) { toast.error("Write something first."); return; }
    setBusy(true);
    try { await createNote({ noteDate: date, description: text.trim() }); setText(""); toast.success("Note added"); load(); }
    catch { toast.error("Could not add note."); } finally { setBusy(false); }
  };
  const remove = async (n) => { if (!window.confirm("Delete this note?")) return; try { await deleteNote(n._id); toast.success("Note deleted"); load(); } catch { toast.error("Could not delete."); } };
  const saveEdit = async () => {
    if (!edit.text.trim()) { toast.error("The note can't be empty."); return; }
    try { await updateNote(edit.id, { description: edit.text.trim(), noteDate: edit.date }); setEdit(null); toast.success("Note updated"); load(); }
    catch { toast.error("Could not update the note."); }
  };

  // group by day
  const groups = (list || []).reduce((m, n) => { const k = istDay(n.noteDate); (m[k] = m[k] || []).push(n); return m; }, {});
  const days = Object.keys(groups).sort((a, b) => b.localeCompare(a));

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 rounded-xl border border-slate-200 p-3 dark:border-[#1F2533]">
        <div className="mb-2 flex items-center gap-2">
          <input type="date" className={`${inputCls} w-auto`} value={date} onChange={(e) => setDate(e.target.value)} />
          <span className="text-[12px] text-slate-400">note date</span>
        </div>
        <textarea className={inputCls} rows={3} placeholder="Write a note…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add(); }} />
        <div className="mt-2 flex justify-end"><button className={btnPrimary} disabled={busy} onClick={add}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add</button></div>
      </div>

      {list === null ? <div className="py-10 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
        : days.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-[13px] text-slate-500 dark:border-[#2A3040]">No notes yet.</div>
        : days.map((day) => (
          <div key={day} className="mb-4">
            <p className="mb-1.5 text-[12px] font-semibold text-slate-500">{fmtDay(day)}</p>
            <div className="space-y-2">
              {groups[day].map((n) => (
                edit && edit.id === n._id ? (
                  <div key={n._id} className="rounded-xl border border-emerald-400 bg-white p-3 dark:bg-[#0F141E]">
                    <input type="date" className={`${inputCls} mb-2 w-auto`} value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} />
                    <textarea className={inputCls} rows={3} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} autoFocus />
                    <div className="mt-2 flex justify-end gap-2">
                      <button className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[12px] dark:border-[#2A3040]" onClick={() => setEdit(null)}><X className="h-3.5 w-3.5" />Cancel</button>
                      <button className={btnPrimary} onClick={saveEdit}><Check className="h-3.5 w-3.5" />Save</button>
                    </div>
                  </div>
                ) : (
                <div key={n._id} className="group flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[13px] dark:border-[#1F2533] dark:bg-[#0F141E]">
                  <div className="min-w-0">
                    <p className="whitespace-pre-wrap break-words">{n.description}</p>
                    {n.createdByName && <p className="mt-1 text-[11px] text-slate-400">{n.createdByName}</p>}
                  </div>
                  {/* always visible on touch screens; on hover elsewhere */}
                  <div className="flex shrink-0 gap-0.5 sm:opacity-0 sm:group-hover:opacity-100">
                    <button className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Edit" onClick={() => setEdit({ id: n._id, text: n.description, date: istDay(n.noteDate) })}><Pencil className="h-3.5 w-3.5" /></button>
                    <button className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-[#1A2030]" title="Delete" onClick={() => remove(n)}><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                )
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}
