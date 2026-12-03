import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { attendance as A } from './api.js';
import { getPosition } from './location.js';
import { useSocketEvent } from './socket.jsx';
import { displayWorkedSecs as sharedWorkedSecs } from '../utils/workedTime.js';
import { recentlyActive, PING_WINDOW_MS } from '../utils/userActivity.js';

const Ctx = createContext(null);

// Shared, millisecond-precise calculation — breaks pause the clock, never reduce it.
export function computeWorkedSecs(rec, now = Date.now()) {
  return sharedWorkedSecs(rec, now);
}

export function AttendanceProvider({ children }) {
  const [record, setRecord] = useState(null);
  const [state, setState] = useState('loading'); // loading | in | out | error
  const known = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const rec = await A.today();
      setRecord(rec || null);
      const isIn = !!rec?.loginTime && !rec?.logoutTime;
      known.current = isIn;
      setState(isIn ? 'in' : 'out');
    } catch {
      // Same rule as the app: never let someone through on an unknown state.
      setState(known.current === true ? 'in' : known.current === false ? 'out' : 'error');
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Server pushed a change (break auto-started, admin edit, other device…).
  useSocketEvent('attendance:updated', (rec) => {
    if (!rec || typeof rec !== 'object') return;
    setRecord(rec);
    const isIn = !!rec.loginTime && !rec.logoutTime;
    known.current = isIn;
    setState(isIn ? 'in' : 'out');
  });

  // Activity ping every 60s while the app is open and clocked in — this is
  // what the backend uses to tell "active" from "idle", same as the app.
  useEffect(() => {
    if (state !== 'in') return undefined;
    let timer = null;
    const ping = async () => {
      // A visible-but-unattended tab must not keep the employee "active".
      if (!recentlyActive(PING_WINDOW_MS)) return;
      try {
        const r = await A.ping();
        if (r?.status && r.status !== 'idle') {
          setRecord((p) => (p ? { ...p, status: r.status, activeBreakIndex: p.status === 'idle' ? null : p.activeBreakIndex } : p));
        }
      } catch { /* silent */ }
    };
    const start = () => { if (!timer) { ping(); timer = setInterval(ping, 60000); } };
    const stop = () => { clearInterval(timer); timer = null; };
    const onVis = () => {
      if (document.visibilityState === 'visible') { start(); refresh(); } else stop();
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [state, refresh]);

  const clockIn = useCallback(async () => {
    const pos = await getPosition();
    const payload = pos.coords || {};
    await A.clockIn(payload);
    await refresh();
    return pos;
  }, [refresh]);

  const clockOut = useCallback(async () => {
    const r = await A.clockOut();
    if (r) setRecord(r);
    known.current = false;
    setState('out');
  }, []);

  const startBreak = useCallback(async () => { const r = await A.breakStart(); if (r) setRecord(r); }, []);

  const endBreak = useCallback(async () => {
    if (record?.status === 'idle') {
      const r = await A.ping();
      setRecord((p) => {
        const breaks = Array.isArray(p?.breaks) ? p.breaks.slice() : [];
        const i = p?.activeBreakIndex;
        if (i != null && breaks[i] && !breaks[i].endTime) breaks[i] = { ...breaks[i], endTime: new Date().toISOString() };
        return { ...p, breaks, status: 'active', activeBreakIndex: null };
      });
    } else {
      const r = await A.breakEnd();
      if (r) setRecord(r);
    }
  }, [record?.status]);

  const value = useMemo(
    () => ({ record, state, refresh, clockIn, clockOut, startBreak, endBreak }),
    [record, state, refresh, clockIn, clockOut, startBreak, endBreak],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAttendance = () => useContext(Ctx);
