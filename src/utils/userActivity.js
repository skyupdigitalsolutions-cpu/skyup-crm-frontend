// src/utils/userActivity.js
// ─────────────────────────────────────────────────────────────────────────────
// Last real user input (mouse / keyboard / touch / scroll) in THIS browser tab.
//
// FIX ("idle never works on the web"): the dashboards pinged /attendance/ping
// every 60 s for as long as the tab was open, whether or not anyone was at the
// computer. Each ping refreshed the server's lastActivity, so
//   • the tab's own "Auto Idle" request was rejected by the server's
//     cross-device guard (lastActivity < 5 min → "still active"), and
//   • the server's idle job never saw a stale lastActivity either.
// An employee who left the web open and walked away was never marked Idle.
// Pings are now sent only when someone actually used this tab recently.
// ─────────────────────────────────────────────────────────────────────────────
let lastInputAt = Date.now();
let installed = false;

function mark() { lastInputAt = Date.now(); }

export function installActivityTracking() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "wheel"].forEach((e) =>
    window.addEventListener(e, mark, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") mark(); });
}
installActivityTracking();

// Pings report activity only for input in the last ~70 s, so the server's
// 5-minute idle count starts from the last REAL input (same as the phone app).
export const PING_WINDOW_MS = 70 * 1000;

/** True when this tab had real user input within `ms` (default 5 min). */
export function recentlyActive(ms = 5 * 60 * 1000) {
  return Date.now() - lastInputAt < ms;
}
