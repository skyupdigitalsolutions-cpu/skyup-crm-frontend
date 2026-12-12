// src/utils/fieldEnhancer.js
<<<<<<< HEAD
// Replaces the browser's own pop-ups for dropdowns (<select>), date fields
// (<input type="date">) and suggestion boxes (<input list="…"> + <datalist>)
// everywhere in the CRM with app-styled ones — rounded, brand colour, dark
// mode, search in long lists, a proper calendar, filtered suggestions.
=======
// Replaces the browser's own pop-ups for dropdowns (<select>) and date fields
// (<input type="date">) everywhere in the CRM with app-styled ones — rounded,
// brand colour, dark mode, search in long lists, a proper calendar.
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
//
// The fields themselves stay normal <select>/<input> elements: we only draw the
// pop-up. Picking a value sets the field's value and fires the same input /
// change events the browser would, so every existing onChange, form and
// validation keeps working with no change to any page.
//
//   • Only on screens with a mouse / trackpad (pointer: fine). Phones and
//     tablets keep their native pickers (wheels / full-screen lists), which
//     work better with touch.
//   • Opt out for one field with data-native (e.g. <select data-native>).
//   • Skipped: multi-selects, list boxes (size > 1), disabled / read-only.
//
// installFieldEnhancer() is called once from main.jsx.

const ACCENT = "var(--primary, #2563EB)";
const Z = 2147483000;
let installed = false;
let open = null; // { kind, el, panel, cleanup }

// ── helpers ──────────────────────────────────────────────────────────────────
const isDark = () => document.documentElement.classList.contains("dark");
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const setNative = (el, value) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  desc.set.call(el, value);                       // bypass React's tracker so onChange fires
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
const usable = (el) => !el.disabled && !el.readOnly && !el.hasAttribute("data-native") && !el.closest("[data-native]");

function place(panel, el) {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  panel.style.minWidth = `${Math.max(r.width, panel.dataset.minw ? Number(panel.dataset.minw) : 0)}px`;
  panel.style.left = "0px"; panel.style.top = "0px";
  const pw = panel.offsetWidth, ph = panel.offsetHeight;
  let left = Math.min(r.left, vw - pw - 8); if (left < 8) left = 8;
  const below = vh - r.bottom - 8, above = r.top - 8;
  let top = below >= ph || below >= above ? r.bottom + 4 : r.top - ph - 4;
  if (top < 8) top = 8;
  panel.style.left = `${left}px`; panel.style.top = `${top}px`;
}

function close(refocus = false) {
  if (!open) return;
  const { el, panel, cleanup } = open;
  open = null;
  cleanup && cleanup();
  panel.remove();
  if (refocus) el.focus({ preventScroll: true });
}

function basePanel(kind, el) {
  close();
  const panel = h("div", `fe-panel fe-${kind}${isDark() ? " fe-dark" : ""}`);
  panel.setAttribute("role", kind === "select" ? "listbox" : "dialog");
  panel.style.zIndex = Z;
  // keep focus on the field when clicking inside the panel (except the search box)
  panel.addEventListener("mousedown", (e) => { if (!e.target.closest("input")) e.preventDefault(); });
  document.body.appendChild(panel);

  const onDocDown = (e) => { if (!panel.contains(e.target) && e.target !== el) close(); };
  const onScroll = (e) => {
    if (panel.contains(e.target)) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight || !el.isConnected) close(); else place(panel, el);
  };
  const onResize = () => close();
  document.addEventListener("mousedown", onDocDown, true);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);
  window.addEventListener("blur", onResize);
  const cleanups = [() => {
    document.removeEventListener("mousedown", onDocDown, true);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("blur", onResize);
  }];
  open = { kind, el, panel, cleanup: () => cleanups.forEach((f) => f()) };
  return { panel, addCleanup: (f) => cleanups.push(f) };
}

// ── dropdowns ────────────────────────────────────────────────────────────────
function openSelect(sel) {
  const { panel, addCleanup } = basePanel("select", sel);
  const all = [];   // { opt, node }
  const list = h("div", "fe-list");
  let search = null;

  const optCount = [...sel.options].filter((o) => !o.hidden).length;
  if (optCount > 10) {
    const wrap = h("div", "fe-search");
    search = h("input"); search.type = "text"; search.placeholder = "Search…"; search.setAttribute("data-native", "");
    wrap.appendChild(search); panel.appendChild(wrap);
  }
  panel.appendChild(list);

  const addOption = (opt, inGroup) => {
    if (opt.hidden) return;
    const node = h("div", `fe-opt${inGroup ? " fe-ingroup" : ""}${opt.disabled ? " fe-disabled" : ""}${opt.selected ? " fe-selected" : ""}`);
    node.setAttribute("role", "option");
    node.appendChild(h("span", "fe-opt-text", opt.textContent.trim() || " "));
    if (opt.selected) node.appendChild(h("span", "fe-check", "✓"));
    node.addEventListener("mousemove", () => setActive(all.findIndex((a) => a.node === node), false));
    node.addEventListener("click", () => choose(opt));
    list.appendChild(node);
    all.push({ opt, node, group: inGroup });
  };
  for (const child of sel.children) {
    if (child.tagName === "OPTGROUP") {
      const g = h("div", "fe-group", child.label); list.appendChild(g);
      const start = all.length;
      for (const o of child.children) if (o.tagName === "OPTION") addOption(o, g);
      if (all.length === start) g.remove();
    } else if (child.tagName === "OPTION") addOption(child, null);
  }
  const empty = h("div", "fe-empty", "No matches"); empty.style.display = "none"; list.appendChild(empty);

  let active = -1;
  const visible = () => all.filter((a) => a.node.style.display !== "none" && !a.opt.disabled);
  function setActive(i, scroll = true) {
    if (active >= 0 && all[active]) all[active].node.classList.remove("fe-active");
    active = i;
    if (i >= 0 && all[i]) { all[i].node.classList.add("fe-active"); if (scroll) all[i].node.scrollIntoView({ block: "nearest" }); }
  }
  function move(step) {
    const vis = visible(); if (!vis.length) return;
    const cur = vis.findIndex((a) => all.indexOf(a) === active);
    const next = cur < 0 ? (step > 0 ? 0 : vis.length - 1) : Math.min(vis.length - 1, Math.max(0, cur + step));
    setActive(all.indexOf(vis[next]));
  }
  function choose(opt) {
    if (opt.disabled) return;
    close(true);
    if (sel.value !== opt.value || sel.selectedIndex !== opt.index) {
      sel.selectedIndex = opt.index;          // keeps the right one when values repeat
      setNative(sel, opt.value);
    }
  }

  if (search) {
    search.addEventListener("input", () => {
      const t = search.value.trim().toLowerCase();
      let shown = 0;
      for (const a of all) {
        const hit = !t || a.opt.textContent.toLowerCase().includes(t);
        a.node.style.display = hit ? "" : "none"; if (hit) shown++;
      }
      list.querySelectorAll(".fe-group").forEach((g) => {
        g.style.display = all.some((a) => a.group === g && a.node.style.display !== "none") ? "" : "none";
      });
      empty.style.display = shown ? "none" : "";
      const first = visible()[0]; setActive(first ? all.indexOf(first) : -1);
    });
  }

  // type-ahead when there's no search box
  let typed = "", typedAt = 0;
  const onKey = (e) => {
    if (!open || open.panel !== panel) return;
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Home" && !search) { e.preventDefault(); const v = visible()[0]; v && setActive(all.indexOf(v)); }
    else if (e.key === "End" && !search) { e.preventDefault(); const v = visible().pop(); v && setActive(all.indexOf(v)); }
    else if (e.key === "Enter" || (e.key === " " && !search)) { e.preventDefault(); if (active >= 0) choose(all[active].opt); else close(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "Tab") { close(); }
    else if (!search && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now(); typed = now - typedAt > 700 ? e.key.toLowerCase() : typed + e.key.toLowerCase(); typedAt = now;
      const hit = visible().find((a) => a.opt.textContent.trim().toLowerCase().startsWith(typed));
      if (hit) setActive(all.indexOf(hit));
    }
  };
  document.addEventListener("keydown", onKey, true);
  addCleanup(() => document.removeEventListener("keydown", onKey, true));

  place(panel, sel);
  const cur = all.findIndex((a) => a.opt.selected);
  setActive(cur >= 0 ? cur : (visible()[0] ? all.indexOf(visible()[0]) : -1));
  if (search) search.focus({ preventScroll: true });
}

<<<<<<< HEAD
// ── suggestion boxes (<input list> + <datalist>) ─────────────────────────────
// You can still type anything; the suggestions filter as you type. The `list`
// attribute is moved to data-fe-list so the browser's own popup stays hidden.
function comboOptions(input) {
  const id = input.getAttribute("data-fe-list");
  const dl = id && document.getElementById(id);
  if (!dl) return [];
  const seen = new Set(), out = [];
  for (const o of dl.querySelectorAll("option")) {
    const v = o.value != null && o.value !== "" ? o.value : o.textContent;
    if (v === "" || seen.has(v)) continue;
    seen.add(v); out.push({ value: v, label: o.label && o.label !== v ? o.label : "" });
  }
  return out;
}

function openCombo(input) {
  const all = comboOptions(input);
  const typed = String(input.value || "").trim().toLowerCase();
  // Show everything when the box is empty or already holds one of the
  // suggestions (so you can switch); otherwise filter by what's typed.
  const exact = all.some((o) => o.value.toLowerCase() === typed);
  const items = !typed || exact ? all : all.filter((o) => o.value.toLowerCase().includes(typed) || o.label.toLowerCase().includes(typed));
  if (!items.length) { if (open && open.el === input) close(); return; }

  let panel, addCleanup;
  if (open && open.el === input && open.kind === "combo") { panel = open.panel; panel.innerHTML = ""; addCleanup = null; }
  else ({ panel, addCleanup } = basePanel("combo", input));
  const list = h("div", "fe-list");
  panel.appendChild(list);
  const nodes = items.map((o, i) => {
    const node = h("div", `fe-opt${o.value === input.value ? " fe-selected" : ""}`);
    node.setAttribute("role", "option");
    node.appendChild(h("span", "fe-opt-text", o.value));
    if (o.label) node.appendChild(h("span", "fe-hint", o.label));
    if (o.value === input.value) node.appendChild(h("span", "fe-check", "✓"));
    node.addEventListener("mousemove", () => setActive(i, false));
    node.addEventListener("click", () => pick(o.value));
    list.appendChild(node);
    return node;
  });
  let active = -1;
  function setActive(i, scroll = true) {
    if (nodes[active]) nodes[active].classList.remove("fe-active");
    active = i;
    if (nodes[i]) { nodes[i].classList.add("fe-active"); if (scroll) nodes[i].scrollIntoView({ block: "nearest" }); }
  }
  function pick(v) { close(); if (input.value !== v) setNative(input, v); input.focus({ preventScroll: true }); }
  const cur = items.findIndex((o) => o.value === input.value);
  if (cur >= 0) setActive(cur);
  open.combo = { move: (n) => setActive(active < 0 ? (n > 0 ? 0 : nodes.length - 1) : Math.min(nodes.length - 1, Math.max(0, active + n))), enter: () => (active >= 0 ? (pick(items[active].value), true) : false) };

  if (addCleanup) {
    const onKey = (e) => {
      if (!open || open.el !== input || e.target !== input) return;
      if (e.key === "ArrowDown") { e.preventDefault(); open.combo.move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); open.combo.move(-1); }
      else if (e.key === "Enter") { if (open.combo.enter()) e.preventDefault(); else close(); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") close();
    };
    const onBlur = () => setTimeout(() => { if (open && open.el === input && document.activeElement !== input) close(); }, 0);
    document.addEventListener("keydown", onKey, true);
    input.addEventListener("blur", onBlur);
    addCleanup(() => { document.removeEventListener("keydown", onKey, true); input.removeEventListener("blur", onBlur); });
  }
  place(panel, input);
}

const isCombo = (el) => el instanceof HTMLInputElement && (el.hasAttribute("list") || el.hasAttribute("data-fe-list")) && usable(el);
function takeOverList(el) {
  if (el.hasAttribute("list")) { el.setAttribute("data-fe-list", el.getAttribute("list")); el.removeAttribute("list"); }
}

=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
// ── date fields ──────────────────────────────────────────────────────────────
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parseKey = (k) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || ""); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
const todayKey = () => { const t = new Date(); return keyOf(t.getFullYear(), t.getMonth(), t.getDate()); };

function openDate(input) {
  const { panel, addCleanup } = basePanel("date", input);
  panel.dataset.minw = "272";
  const min = input.min || "", max = input.max || "";
  const inRange = (k) => (!min || k >= min) && (!max || k <= max);
  const sel = parseKey(input.value);
  const start = sel || parseKey(todayKey());
  let vy = start.y, vm = start.m, mode = "days";
  let focusKey = sel ? input.value : todayKey();

  const head = h("div", "fe-dhead");
  const prev = h("button", "fe-nav", "‹"); prev.type = "button"; prev.title = "Previous";
  const next = h("button", "fe-nav", "›"); next.type = "button"; next.title = "Next";
  const title = h("button", "fe-dtitle"); title.type = "button";
  head.append(prev, title, next);
  const body = h("div", "fe-dbody");
  const foot = h("div", "fe-dfoot");
  panel.append(head, body, foot);

  const pick = (k) => { if (!inRange(k)) return; close(true); if (input.value !== k) setNative(input, k); };

  function render() {
    body.innerHTML = "";
    if (mode === "days") {
      title.textContent = `${MONTHS[vm]} ${vy}`;
      const grid = h("div", "fe-days");
      ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].forEach((d) => grid.appendChild(h("div", "fe-wd", d)));
      const first = new Date(vy, vm, 1).getDay();
      const count = new Date(vy, vm + 1, 0).getDate();
      for (let i = 0; i < first; i++) grid.appendChild(h("div", "fe-blank"));
      const tk = todayKey();
      for (let d = 1; d <= count; d++) {
        const k = keyOf(vy, vm, d);
        const b = h("button", "fe-day", String(d)); b.type = "button";
        if (k === tk) b.classList.add("fe-today");
        if (k === input.value) b.classList.add("fe-sel");
        if (k === focusKey) b.classList.add("fe-focus");
        if (!inRange(k)) { b.disabled = true; b.classList.add("fe-off"); }
        b.addEventListener("click", () => pick(k));
        grid.appendChild(b);
      }
      body.appendChild(grid);
    } else if (mode === "months") {
      title.textContent = String(vy);
      const grid = h("div", "fe-mgrid");
      MONTHS.forEach((name, i) => {
        const b = h("button", `fe-cell${i === vm ? " fe-sel" : ""}`, name.slice(0, 3)); b.type = "button";
        b.addEventListener("click", () => { vm = i; mode = "days"; render(); });
        grid.appendChild(b);
      });
      body.appendChild(grid);
    } else {
      const from = vy - (vy % 12);
      title.textContent = `${from} – ${from + 11}`;
      const grid = h("div", "fe-mgrid");
      for (let y = from; y < from + 12; y++) {
        const b = h("button", `fe-cell${y === vy ? " fe-sel" : ""}`, String(y)); b.type = "button";
        b.addEventListener("click", () => { vy = y; mode = "months"; render(); });
        grid.appendChild(b);
      }
      body.appendChild(grid);
    }
    // footer
    foot.innerHTML = "";
    const tk = todayKey();
    const today = h("button", "fe-link", "Today"); today.type = "button"; today.disabled = !inRange(tk);
    today.addEventListener("click", () => pick(tk));
    foot.appendChild(today);
    if (!input.required && input.value) {
      const clear = h("button", "fe-link fe-muted", "Clear"); clear.type = "button";
      clear.addEventListener("click", () => { close(true); setNative(input, ""); });
      foot.appendChild(clear);
    }
  }
  const shift = (n) => {
    if (mode === "days") { vm += n; if (vm < 0) { vm = 11; vy--; } if (vm > 11) { vm = 0; vy++; } }
    else if (mode === "months") vy += n; else vy += 12 * n;
    render();
  };
  prev.addEventListener("click", () => shift(-1));
  next.addEventListener("click", () => shift(1));
  title.addEventListener("click", () => { mode = mode === "days" ? "months" : "years"; render(); });

  const onKey = (e) => {
    if (!open || open.panel !== panel) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === "Tab") { close(); return; }
    if (mode !== "days") return;
    const f = parseKey(focusKey) || parseKey(todayKey());
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (move) {
      e.preventDefault();
      const d = new Date(f.y, f.m, f.d + move);
      focusKey = keyOf(d.getFullYear(), d.getMonth(), d.getDate()); vy = d.getFullYear(); vm = d.getMonth(); render();
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault(); shift(e.key === "PageUp" ? -1 : 1);
    } else if (e.key === "Enter") { e.preventDefault(); pick(focusKey); }
  };
  document.addEventListener("keydown", onKey, true);
  addCleanup(() => document.removeEventListener("keydown", onKey, true));

  render();
  place(panel, input);
}

// ── wiring ───────────────────────────────────────────────────────────────────
function onMouseDown(e) {
  if (e.button !== 0) return;
  const el = e.target;
<<<<<<< HEAD
  if (isCombo(el)) {
    takeOverList(el);
    if (!(open && open.el === el)) setTimeout(() => { if (document.activeElement === el) openCombo(el); }, 0);
    return;
  }
=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
  if (el instanceof HTMLSelectElement && !el.multiple && !(el.size > 1) && usable(el)) {
    e.preventDefault();                                     // no native list
    if (open && open.el === el) { close(); return; }
    el.focus({ preventScroll: true });
    openSelect(el);
  } else if (el instanceof HTMLInputElement && el.type === "date" && usable(el)) {
    // Let the click place the cursor in day / month / year for typing, but
    // show our calendar instead of the browser's.
    if (open && open.el === el) return;
    setTimeout(() => { if (document.activeElement === el || el.isConnected) openDate(el); }, 0);
  }
}
function onClick(e) {
  // Firefox opens its own date picker on click — stop that.
  const el = e.target;
  if (el instanceof HTMLInputElement && el.type === "date" && usable(el)) e.preventDefault();
}
function onKeyDown(e) {
  const el = e.target;
  if (open) return;   // the open panel handles keys
<<<<<<< HEAD
  if (isCombo(el) && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); takeOverList(el); openCombo(el); return; }
=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
  if (el instanceof HTMLSelectElement && !el.multiple && !(el.size > 1) && usable(el)) {
    if (e.key === "Enter" || e.key === " " || (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) || e.key === "F4") {
      e.preventDefault(); openSelect(el);
    }
  } else if (el instanceof HTMLInputElement && el.type === "date" && usable(el)) {
    if ((e.altKey && e.key === "ArrowDown") || e.key === "F4" || (e.key === " " && !e.ctrlKey)) { e.preventDefault(); openDate(el); }
  }
}

const CSS = `
html.fe-on select:not([multiple]):not([size]):not([data-native]):not(.appearance-none) {
  -webkit-appearance: none; appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238B92A9' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right .6rem center; background-size: 16px; padding-right: 2rem;
}
html.fe-on input[type="date"]:not([data-native])::-webkit-calendar-picker-indicator { display: none; }
<<<<<<< HEAD
html.fe-on input[data-fe-list]:not([type="number"]) {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238B92A9' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right .6rem center; background-size: 16px; padding-right: 2rem;
}
=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
html.fe-on input[type="date"]:not([data-native]) {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238B92A9' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='18' rx='2'/%3E%3Cpath d='M16 2v4M8 2v4M3 10h18'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right .6rem center; background-size: 16px; padding-right: 2rem;
}
.fe-panel { position: fixed; box-sizing: border-box; background: #fff; color: #0F1117; border: 1px solid #E4E7EF; border-radius: 12px;
  box-shadow: 0 12px 32px rgba(15,17,23,.14), 0 2px 6px rgba(15,17,23,.06); font-family: inherit; font-size: 13px; overflow: hidden;
  max-width: min(420px, calc(100vw - 16px)); animation: fe-in .12s ease-out; }
@keyframes fe-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.fe-panel * { box-sizing: border-box; }
.fe-list { max-height: 280px; overflow-y: auto; padding: 4px; overscroll-behavior: contain; }
.fe-search { padding: 6px 6px 2px; }
.fe-search input { width: 100%; padding: 7px 10px; border-radius: 8px; border: 1px solid #E4E7EF; outline: none; font: inherit; background: #F8F9FC; color: inherit; }
.fe-search input:focus { border-color: ${ACCENT}; background: #fff; }
.fe-opt { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: 8px; cursor: pointer; white-space: nowrap; }
.fe-opt-text { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.fe-opt.fe-ingroup { padding-left: 18px; }
.fe-opt.fe-active { background: #F0F4FF; }
.fe-opt.fe-selected { color: ${ACCENT}; font-weight: 600; }
.fe-check { color: ${ACCENT}; font-weight: 700; }
<<<<<<< HEAD
.fe-hint { color: #8B92A9; font-size: 12px; }
=======
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
.fe-opt.fe-disabled { color: #A0A6B8; cursor: default; }
.fe-group { padding: 8px 10px 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; color: #8B92A9; }
.fe-empty { padding: 10px; color: #8B92A9; text-align: center; }
.fe-date { padding: 10px; width: 272px; }
.fe-dhead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.fe-dtitle { border: 0; background: none; font: inherit; font-weight: 700; font-size: 14px; color: inherit; padding: 4px 8px; border-radius: 8px; cursor: pointer; }
.fe-dtitle:hover, .fe-nav:hover, .fe-cell:hover, .fe-day:not(:disabled):hover { background: #F0F4FF; }
.fe-nav { width: 30px; height: 30px; border: 0; background: none; border-radius: 8px; font-size: 18px; line-height: 1; color: inherit; cursor: pointer; }
.fe-days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.fe-wd { text-align: center; font-size: 11px; font-weight: 600; color: #8B92A9; padding: 4px 0; }
.fe-day { height: 32px; border: 0; background: none; border-radius: 8px; font: inherit; color: inherit; cursor: pointer; }
.fe-day.fe-today { box-shadow: inset 0 0 0 1px ${ACCENT}; }
.fe-day.fe-focus { background: #F0F4FF; }
.fe-day.fe-sel, .fe-cell.fe-sel { background: ${ACCENT}; color: #fff; font-weight: 700; }
.fe-day.fe-off { color: #C4C8D4; cursor: default; }
.fe-mgrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 4px 0; }
.fe-cell { height: 40px; border: 0; background: none; border-radius: 8px; font: inherit; color: inherit; cursor: pointer; }
.fe-dfoot { display: flex; justify-content: space-between; border-top: 1px solid #F0F2FA; margin-top: 8px; padding-top: 8px; }
.fe-link { border: 0; background: none; font: inherit; font-weight: 600; color: ${ACCENT}; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
.fe-link:disabled { color: #C4C8D4; cursor: default; }
.fe-link.fe-muted { color: #6B7280; }
.fe-panel.fe-dark { background: #1A1D27; color: #F0F2FA; border-color: #2A2F3D; box-shadow: 0 12px 32px rgba(0,0,0,.5); }
.fe-dark .fe-opt.fe-active, .fe-dark .fe-day.fe-focus, .fe-dark .fe-dtitle:hover, .fe-dark .fe-nav:hover, .fe-dark .fe-cell:hover, .fe-dark .fe-day:not(:disabled):hover { background: #262A38; }
.fe-dark .fe-search input { background: #12141C; border-color: #2A2F3D; }
.fe-dark .fe-dfoot { border-color: #262A38; }
.fe-dark .fe-day.fe-off, .fe-dark .fe-opt.fe-disabled { color: #4B5163; }
`;

export function installFieldEnhancer() {
  if (installed || typeof window === "undefined") return;
  if (!window.matchMedia || !window.matchMedia("(pointer: fine)").matches) return;   // touch screens keep native pickers
  installed = true;
  const style = document.createElement("style");
  style.setAttribute("data-field-enhancer", "");
  style.textContent = CSS;
  document.head.appendChild(style);
  document.documentElement.classList.add("fe-on");
  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKeyDown, true);
<<<<<<< HEAD
  // suggestion boxes: hide the browser list as soon as the box gets focus
  // (also by Tab), and refilter while typing
  document.addEventListener("focusin", (e) => { if (isCombo(e.target)) takeOverList(e.target); }, true);
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!isCombo(el) || document.activeElement !== el) return;
    if (open && open.el === el && open.kind === "combo") openCombo(el);
    else if (!open && e.isTrusted) openCombo(el);
  }, true);
  // a page change while open (route switch, modal closed) → drop the panel
  // and take over new suggestion boxes as pages render (so the browser's ▼ never shows)
  let queued = false;
  const sweep = () => { queued = false; document.querySelectorAll("input[list]:not([data-native])").forEach((el) => { if (usable(el)) takeOverList(el); }); };
  new MutationObserver(() => {
    if (open && !open.el.isConnected) close();
    if (!queued) { queued = true; requestAnimationFrame(sweep); }
  }).observe(document.body, { childList: true, subtree: true });
  sweep();
=======
  // a page change while open (route switch, modal closed) → drop the panel
  new MutationObserver(() => { if (open && !open.el.isConnected) close(); }).observe(document.body, { childList: true, subtree: true });
>>>>>>> 7a3d1e880cbd624e5a4e6cf4b5d2007cf79597b8
}
