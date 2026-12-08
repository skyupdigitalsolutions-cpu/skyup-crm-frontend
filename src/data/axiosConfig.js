import axios from "axios";
import { getToken, getUser, clearSession } from "./sessionStore";
import { redirectTo } from "./navigationService";
import { recordServerDate } from "../utils/serverTime";

// ── Base URL resolution ───────────────────────────────────────────────────────
// • Local dev  → Vite proxy handles /api → localhost:5000.
// • Production → VITE_API_URL is set in Cloudflare/Render environment variables.
const baseURL =
  import.meta.env.VITE_API_URL ||
  "/api";

const api = axios.create({
  baseURL,
  validateStatus: (status) => status >= 200 && status <= 207,
});

// ── In-memory GET cache (30 second TTL) ──────────────────────────────────────
// Prevents the same endpoint being hit multiple times in quick succession
// (Dashboard fires 5+ useEffect hooks on mount — this collapses duplicates).
const _cache = new Map();
const CACHE_TTL = 30_000; // 30 seconds

const NO_CACHE = [
  "/auth/", "/login", "/logout",
  "/razorpay/", "/subscription",
  "/socket", "/chat",
  // ── Realtime endpoints — MUST NOT be cached ────────────────────────────────
  // These back live UI counters. The 30-second cache meant a refetch triggered
  // by an incoming socket message was answered from the cache with the OLD
  // value, so the red unread badge never appeared until a full page reload
  // (which wipes this Map). The notification bell looked fine because it is
  // driven by the socket directly and never makes an HTTP call.
  "unread-counts",
  "/whatsapp/conversations",
  // Finance Dashboard — money data must always be fresh after a save
  "/finance",
  // Quotations — after Save / edit / status change / lead link / delete the
  // page re-loads the list, and the cache handed back the OLD list for 30 s:
  // a saved quotation looked missing (people saved it again), edits and new
  // statuses didn't show, totals were stale, and a changed number prefix or
  // letterhead (settings) kept showing the old one.
  "/quotations",
  // AI Intelligence status is live (pending → processing → done); a cached copy would keep showing "in progress"
  "/ai-analysis",
  // Screenshot reading is live too (pending → done), and the Lead Journey timeline shows it
  "/whatsapp-screenshots",
  "/timeline",
];

function isCacheable(url = "") {
  return !NO_CACHE.some((p) => url.includes(p));
}

// ── Cache invalidation helper ─────────────────────────────────────────────────
// Call after any mutation so the next GET fetches fresh data.
// Usage: import { clearCache } from "./axiosConfig";
//        clearCache("/admin/company/leads");
export function clearCache(fragment) {
  for (const key of _cache.keys()) {
    if (!fragment || key.includes(fragment)) _cache.delete(key);
  }
}

// Wipe the entire cache outright. MUST be called on every login/logout —
// otherwise responses cached under one admin's session can be served to the
// next admin who logs in on the same tab (SPA navigation never reloads this
// module, so the Map survives the swap).
export function clearAllCache() {
  _cache.clear();
}

// ── Request interceptor — inject token + serve from cache ────────────────────
api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;

  // ── Explicit tenant context for super admins (ISO A.8.3) ───────────────────
  // A super-admin token is not bound to one company, so the server previously
  // had to GUESS which tenant a request meant — it defaulted to the oldest
  // active company, meaning writes could land on the wrong tenant. Sending the
  // company explicitly removes the guesswork.
  //
  // Safe to always send: the backend only reads this header for super-admin
  // tokens and ignores it for everyone else. If no company is known we send
  // nothing, and the server falls back to its existing behaviour (and logs a
  // [TENANT-WARN]) rather than failing.
  try {
    const u = getUser();
    if (u) {
      const role = String(u?.role || "").toLowerCase();
      if (role === "super_admin" || role === "superadmin") {
        const companyId = u.companyId || u.company?._id || u.company;
        if (companyId) config.headers["x-company-id"] = String(companyId);
      }
    }
  } catch (_) { /* fall through without the header */ }

  if (config.method === "get" && isCacheable(config.url)) {
    // IMPORTANT: the cache key includes the current token. Two different
    // admins/companies hitting the exact same URL+params must never share a
    // cache entry — keying on the token guarantees that even if a
    // clearCache()/clearAllCache() call is ever missed somewhere, one
    // session's data cannot leak into another session's dashboard.
    //
    // The tenant is also part of the key: a super-admin token stays the SAME
    // while they switch between companies, so without this a cached response
    // from Company A could be served while viewing Company B.
    const tenant = config.headers["x-company-id"] || "";
    const key   = (token || "anon") + "|" + tenant + "|" + (config.url || "") + JSON.stringify(config.params || {});
    const entry = _cache.get(key);
    if (entry && Date.now() - entry.ts < CACHE_TTL) {
      config.adapter = () => Promise.resolve(entry.response);
    }
    config.__cacheKey = key;
  }

  return config;
});

// ── Response interceptor — cache GETs + handle auth errors ───────────────────
api.interceptors.response.use(
  (response) => {
    // Keep the server-time offset fresh — see src/utils/serverTime.js for why
    // this matters (attendance live-timer clock-skew fix). Costs nothing:
    // the Date header is already present on every response.
    try { recordServerDate(response.headers?.date); } catch (_) { /* never break a response */ }

    if (response.config.method === "get" && isCacheable(response.config.url)) {
      const key = response.config.__cacheKey ||
        ((getToken() || "anon") + "|" + (response.config.url || "") + JSON.stringify(response.config.params || {}));
      _cache.set(key, { ts: Date.now(), response });
    }
    return response;
  },
  (error) => {
    const status  = error.response?.status;
    const url     = error.config?.url || "";
    const message = error.response?.data?.message || "";
    const code    = error.response?.data?.code    || "";

    const isAuthEndpoint =
      url.includes("/auth/login")   ||
      url.includes("/admin/login")  ||
      url.includes("/superadmin/login");

    const isInvalidToken =
      message.toLowerCase().includes("invalid token") ||
      message.toLowerCase().includes("jwt")           ||
      message.toLowerCase().includes("no token");

    // A 401 from a LOGIN endpoint just means wrong email/password — the login
    // page shows the reason. Only a bad/expired token on any other call logs
    // the user out (previously a wrong password also wiped the page and
    // bounced to /login, so the real reason was never seen).
    if (status === 401 && !isAuthEndpoint && isInvalidToken) {
      clearSession();    // wipes sessionStorage token/user + any localStorage remnants
      clearAllCache();
      window.dispatchEvent(new Event("user_changed"));
      // SPA navigation instead of window.location.href — avoids a full
      // document reload (re-downloading/re-executing every JS chunk) just
      // to land on /login.
      redirectTo("/login", { replace: true });
    }

    if (status === 403 && code === "SUBSCRIPTION_EXPIRED") {
      redirectTo("/upgrade-plan");
    }

    return Promise.reject(error);
  }
);

export default api;
