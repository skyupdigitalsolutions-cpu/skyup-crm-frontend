// src/utils/workedTime.js
// ─────────────────────────────────────────────────────────────────────────────
// ONE shared "Time Worked" calculation for every attendance widget.
//
// FIX ("clicking Break reduces working hours"): break time used to be taken
// from totalBreakMinutes (each break rounded to whole minutes on the server)
// plus the running break rounded to minutes. Rounding made the worked clock
// jump DOWN by up to a minute when a break started or ended. Now every break
// is measured to the millisecond from its own start/end timestamps:
//   worked = (now − clock-in) − (all break time, incl. the running break)
// so the clock is frozen during a break and continues from the same value
// when the break ends. It never goes backwards.
// ─────────────────────────────────────────────────────────────────────────────

function toMs(v) {
  if (!v) return NaN;
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return t;
}

export function computeBreakMs(rec, nowMs = Date.now()) {
  if (!rec) return 0;
  const endAll  = rec.logoutTime ? toMs(rec.logoutTime) : nowMs;
  const loginMs = toMs(rec.loginTime);
  const breaks  = Array.isArray(rec.breaks) ? rec.breaks : [];
  if (!breaks.length) return (Number(rec.totalBreakMinutes) || 0) * 60000; // legacy payloads
  let ms = 0;
  breaks.forEach((b, i) => {
    if (!b?.startTime) return;
    // An open break only counts while it is the active one (or until clock-out).
    if (!b.endTime && i !== rec.activeBreakIndex && !rec.logoutTime) return;
    let s = toMs(b.startTime);
    let e = b.endTime ? toMs(b.endTime) : endAll;
    if (isNaN(s) || isNaN(e)) return;
    if (!isNaN(loginMs) && s < loginMs) s = loginMs;
    if (e > endAll) e = endAll;
    ms += Math.max(0, e - s);
  });
  return ms;
}

// For the employee's OWN live clock: never show less than already shown for the
// same session (tiny phone/server timing differences can't pull it back).
const _floors = new Map();
export function displayWorkedSecs(rec, nowMs = Date.now()) {
  const v = computeWorkedSecs(rec, nowMs);
  if (!rec?.loginTime) return v;
  const key = `${rec.user?._id || rec.user || ""}|${rec.date || ""}|${rec.loginTime}`;
  const shown = Math.max(v, _floors.get(key) || 0);
  _floors.set(key, shown);
  return shown;
}

export function computeWorkedSecs(rec, nowMs = Date.now()) {
  if (!rec?.loginTime) return 0;
  const loginMs = toMs(rec.loginTime);
  const endMs   = rec.logoutTime ? toMs(rec.logoutTime) : nowMs;
  if (isNaN(loginMs) || isNaN(endMs)) return 0;
  return Math.max(0, Math.floor((endMs - loginMs - computeBreakMs(rec, nowMs)) / 1000));
}
