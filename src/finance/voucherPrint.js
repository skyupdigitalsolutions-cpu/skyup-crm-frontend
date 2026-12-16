// src/finance/voucherPrint.js — prints a payment voucher laid out like the
// paper voucher book (A5): logo + office address + GST, "PAYMENT VOUCHER",
// Date / Voucher No., Debit Account Head, Date | Details of expenditure | Rs. | Ps.,
// TOTAL / LESS TDS % / PAYABLE TOTAL, RUPEES (in words), CASH / Cheque No. /
// Online Payment, and the Particulars block (Prepared by / Authorised: POOJA;
// "Amount received by" and signatures blank, by hand).
import { SKYUP_LOGO, isSkyupCompany } from "../assets/skyupLogo";

// Amount in words, built in here so the print never depends on another file
// (a different utils/amountInWords on the server printed "Rupees Rupees Only").
// 128039.16 → "One Lakh Twenty Eight Thousand Thirty Nine Rupees and Sixteen Paise Only"
const W1 = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const W10 = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const w2 = (n) => (n < 20 ? W1[n] : `${W10[Math.floor(n / 10)]}${n % 10 ? " " + W1[n % 10] : ""}`);
const w3 = (n) => [Math.floor(n / 100) ? `${W1[Math.floor(n / 100)]} Hundred` : "", n % 100 ? w2(n % 100) : ""].filter(Boolean).join(" ");
function intWords(n) {
  if (!n) return "Zero";
  const cr = Math.floor(n / 1e7), lk = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  return [cr ? `${intWords(cr)} Crore` : "", lk ? `${w2(lk)} Lakh` : "", th ? `${w2(th)} Thousand` : "", rest ? w3(rest) : ""].filter(Boolean).join(" ");
}
function rupeesInWords(amount) {
  const p = Math.round(Math.abs(Number(amount) || 0) * 100), r = Math.floor(p / 100), ps = p % 100;
  return `${intWords(r)} Rupees${ps ? ` and ${w2(ps)} Paise` : ""} Only`;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rs = (n) => Math.floor(Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-IN");
const ps = (n) => String(Math.round((Number(n) || 0) * 100) % 100).padStart(2, "0");
const d2 = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
const MIN_ROWS = 7;   // the paper voucher has 7 ruled rows above TOTAL

// "Rupees One Thousand Only" → "One Thousand Rupees Only", the way the book is written.
function wordsLine(raw) {
  const w = String(raw || "").replace(/^\s*rupees\s+/i, "").replace(/\s+only\s*$/i, "").trim();
  if (!w) return "";
  const m = w.match(/^(.*)\s+and\s+(.+\s+Paise)$/i);
  return m ? `${m[1]} Rupees and ${m[2]} Only` : `${w} Rupees Only`;
}

function payLine(v) {
  if (v.paymentMode === "cheque") return `Cheque No. ${esc(v.paymentRef)}`;
  // Printed as typed, e.g. "UPI - 628399457014" (the label already says Online Payment).
  if (v.paymentMode === "online") return v.paymentRef ? esc(v.paymentRef) : "Online";
  return "Cash";
}

// The paper layout. Neither payment vouchers nor receipts print a number.
// The same template prints payment receipts: only these words change
// (v.labels overrides them); size, rows and structure stay identical.
// Fixed names printed in the Particulars block (signatures stay by hand).
const PREPARED_BY_NAME = "POOJA";
const AUTHORISED_BY_NAME = "POOJA";

const VOUCHER_LABELS = { title: "PAYMENT VOUCHER", head: "Debit Account Head", details: "Details of expenditure", final: "PAYABLE TOTAL", prepared: "Voucher Prepared by", payer: "Amount received by", doc: "Payment voucher" };

// "(Being paid <account head> by <payment mode>)" printed on the row after the
// details. The mode is the word from Excel (UPI, NEFT…) when it still agrees
// with the voucher's mode; otherwise Cash / Cheque / Online.
function modeWord(v) {
  const t = String(v.paymentModeText || "").trim();
  if (v.paymentMode === "cash") return /^cash/i.test(t) ? t : "Cash";
  if (v.paymentMode === "cheque") return /ch(e|q)/i.test(t) ? t : "Cheque";
  return t && !/^(cash|ch(e|q))/i.test(t) ? t : "Online";
}
/** The automatic narration, e.g. "Being paid Conveyance Expenses by UPI". */
export function autoNarration(v) {
  const head = String(v.debitAccountHead || "").trim();
  return head ? `Being paid ${head} by ${modeWord(v)}` : "";
}
function withNarration(v) {
  const lines = (v.lines || []).map((l) => ({ ...l }));
  if (v.labels || !lines.length) return lines;                              // receipts: no narration
  // Typed narration wins; empty → the automatic one
  const text = String(v.narration || "").trim().replace(/^\(\s*/, "").replace(/\s*\)$/, "") || autoNarration(v);
  if (!text) return lines;
  if (!String(v.narration || "").trim() && lines.some((l) => /\(\s*being\b/i.test(l.details || ""))) return lines;   // already in the details
  const last = lines[lines.length - 1];
  last.details = `${String(last.details || "").trim()} (${text})`.trim();
  return lines;
}

function oneVoucher(v, coIn) {
  const L = { ...VOUCHER_LABELS, ...(v.labels || {}) };
  // Skyup's vouchers always carry the real Skyup logo (header + watermark).
  const co = isSkyupCompany(coIn) ? { ...coIn, logo: SKYUP_LOGO } : coIn;
  const lines = withNarration(v);
  // Receipts have no TDS: print one total line (NET RECEIVED) instead of TOTAL / LESS TDS / total.
  const noTds = !!v.labels && !Number(v.tdsAmount);
  const blanks = Math.max(0, MIN_ROWS - lines.length);
  const rows = lines.map((l) => `<tr class="data"><td class="c">${esc(d2(l.date))}</td><td>${esc(l.details)}</td><td class="r">${l.amount ? rs(l.amount) : ""}</td><td class="c">${l.amount ? ps(l.amount) : ""}</td></tr>`).join("")
    + Array.from({ length: blanks }, () => `<tr class="blank"><td></td><td></td><td></td><td></td></tr>`).join("");
  const [addr1, ...addrRest] = String(co.address || "").split("\n").map((x) => x.trim()).filter(Boolean);
  return `
  <section class="v">
    ${co.logo ? `<img class="wm" src="${esc(co.logo)}" alt="">` : ""}
    <header>
      ${co.logo ? `<img class="logo" src="${esc(co.logo)}" alt="">` : `<div class="cname">${esc(co.name)}</div>`}
      ${addr1 ? `<div class="addr"><b>Office Address:</b> ${esc(addr1)}${addrRest.map((x) => `<br>${esc(x)}`).join("")}</div>` : ""}
      ${co.gstin ? `<div class="addr">GST No.: ${esc(co.gstin)}</div>` : ""}
    </header>
    <div class="titlebar">
      <div></div>   <!-- no number on vouchers or receipts -->
      <div class="title">${esc(L.title)}</div>
      <div class="date">Date:<span class="dots">${esc(d2(v.voucherDate))}</span></div>
    </div>
    <div class="head">${esc(L.head)}<span class="dots">${esc(v.debitAccountHead)}</span></div>
    <div class="gridwrap">
    <table class="grid">
      <colgroup><col style="width:16%"><col style="width:53%"><col style="width:17%"><col style="width:14%"></colgroup>
      <thead><tr><th>Date</th><th>${esc(L.details)}</th><th>Rs.</th><th>Ps.</th></tr></thead>
      <tbody>${rows}
        ${noTds ? "" : `<tr><td></td><td class="lbl"><span>TOTAL</span></td><td class="r">${rs(v.total)}</td><td class="c">${ps(v.total)}</td></tr>
        <tr><td></td><td class="lbl"><span>LESS TDS ${Number(v.tdsPercent) ? `${esc(v.tdsPercent)} ` : ""}%</span></td><td class="r">${v.tdsAmount ? rs(v.tdsAmount) : ""}</td><td class="c">${v.tdsAmount ? ps(v.tdsAmount) : ""}</td></tr>`}
        <tr><td></td><td class="lbl"><span>${esc(L.final)}</span></td><td class="r">${rs(v.payableTotal)}</td><td class="c">${ps(v.payableTotal)}</td></tr>
      </tbody>
    </table>
    </div>
    <div class="box">
      <div class="ln">RUPEES<span class="dots">${esc(v.payableTotal != null && v.payableTotal !== "" ? rupeesInWords(v.payableTotal) : wordsLine(v.amountInWords))}</span></div>
      <div class="ln">CASH/Cheque No./ Online Payment :<span class="dots">${payLine(v)}</span></div>
    </div>
    <table class="sig">
      <colgroup><col style="width:28%"><col style="width:41%"><col style="width:31%"></colgroup>
      <tr><th class="l">Particulars</th><th>Name</th><th>Signature</th></tr>
      ${L.payer ? `<tr><td>${esc(L.payer)}</td><td class="nm">${esc(v.payerName || "")}</td><td></td></tr>` : ""}
      <tr><td>${esc(L.prepared)}</td><td class="nm">${esc(PREPARED_BY_NAME)}</td><td></td></tr>
      <tr><td>Authorised Person</td><td class="nm">${esc(AUTHORISED_BY_NAME)}</td><td></td></tr>
    </table>
    ${v.status === "cancelled" ? `<div class="stamp">CANCELLED</div>` : ""}
  </section>`;
}

// copies: how many identical copies to print (the book's carbon copy has no label)
// v can also be a list of vouchers: they print one after another, each on its
// own page, in one window (save as one PDF), with the same copies setting.
export function renderVoucherHtml(v, co = {}, { copies = [""], preview = false, paper = "A5", title = "" } = {}) {
  const list = Array.isArray(v) ? v : [v];
  const pages = list.map((one) => copies.map(() => oneVoucher(one, co)).join("")).join("");
  const docTitle = title || String(({ ...VOUCHER_LABELS, ...(list[0]?.labels || {}) }).doc);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${docTitle.replace(/[<>&]/g, "")}</title>
<style>
  /* Laid out at the voucher book's A5 size and printed enlarged to fill an A4
     sheet (zoom 210/148). Page margin 0 also stops the browser printing its
     date / title / "about:blank" in the corners. */
  @page { size: A4; margin: 0; }
  @media print { body { zoom: 1.4189; } .v { margin: 5mm 5mm 0; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Times New Roman", Times, serif; color: #111; font-size: 12.5px; }
  .v { position: relative; border: 1.2px solid #222; padding: 9px 0 0; break-after: page; page-break-after: always; overflow: hidden; }
  .v:last-child { break-after: auto; page-break-after: auto; }
  .wm { position: absolute; left: 50%; top: 50%; width: 56%; transform: translate(-50%, -50%); opacity: .08; filter: grayscale(1); z-index: 0; pointer-events: none; }
  .v > header, .v > .titlebar, .v > .head, .v > table, .v > .box, .v > .gridwrap { position: relative; z-index: 1; }
  header { text-align: center; font-family: Arial, Helvetica, sans-serif; padding: 0 12px; }
  .logo { height: 9.5mm; max-width: 70mm; object-fit: contain; display: block; margin: 0 auto 3px; }
  .cname { font-size: 17px; font-weight: 800; }
  .addr { font-size: 12.3px; line-height: 1.3; }
  .titlebar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; margin: 5px 12px 0; }
  .title { border: 1.2px solid #222; padding: 1px 7px; font-weight: 700; font-size: 16.5px; letter-spacing: .3px; }
  .no, .date { display: flex; align-items: baseline; transform: translateY(9px); font-size: 13px; white-space: nowrap; }
  .no { justify-self: start; }
  .date { justify-self: end; }
  .no .dots, .date .dots { min-width: 105px; }
  .dots { display: inline-block; border-bottom: 1.2px dotted #333; padding: 0 3px 0 4px; line-height: 1.25; }
  .head { display: flex; align-items: baseline; margin: 5mm 12px 3mm; font-size: 13px; }
  .head .dots { flex: 1; margin-left: 2px; }
  table { width: 100%; border-collapse: collapse; }
  .grid { border-top: 1px solid #222; table-layout: fixed; width: 100%; }
  .grid th, .grid td { border: 1px solid #222; padding: 1px 5px; height: 7.6mm; vertical-align: middle; }
  .grid th { font-weight: 400; font-size: 13px; height: 6.8mm; }
  .grid tr > :first-child { border-left: 0; } .grid tr > :last-child { border-right: 0; }
  .grid td.lbl { padding-right: 6px; text-align: right; white-space: nowrap; font-size: 12.5px; }   /* each word ends at the right, next to the Rs. column */
  .r { text-align: right; } .c { text-align: center; }
  .grid td { word-break: break-word; }
  .grid tr.data td:nth-child(2), .grid tr.cont td:nth-child(2) { white-space: nowrap; overflow: hidden; }
  .v.compact .grid th, .v.compact .grid td { height: 6mm; padding-top: 0; padding-bottom: 0; line-height: 1.15; }
  .v.compact .head { margin: 4mm 12px 2mm; } .v.compact .box { padding-top: 2.5mm; } .v.compact .ln { margin-bottom: 3mm; }
  .v.compact .sig td, .v.compact .sig th { height: 7.5mm; }
  .v.tight .grid th, .v.tight .grid td { height: 4.8mm; font-size: 11.5px; line-height: 1.1; }
  .v.tight .logo { height: 10mm; } .v.tight .addr { font-size: 11px; }
  .gridwrap { position: relative; z-index: 1; }
  .sig td.nm { text-align: center; letter-spacing: .5px; }

  .box { border-top: 1px solid #222; padding: 4mm 12px 0.5mm; font-size: 13px; }
  .ln { display: flex; align-items: baseline; margin: 0 0 4.5mm; white-space: nowrap; }
  .ln .dots { flex: 1; white-space: normal; margin-left: 2px; }
  .sig { border-top: 1px solid #222; }
  .sig th, .sig td { border: 1px solid #222; padding: 3px 9px; height: 11.5mm; font-weight: 400; text-align: left; font-size: 13px; }
  .sig th { height: 8mm; } .sig th:not(.l) { text-align: center; }
  .sig tr > :first-child { border-left: 0; } .sig tr > :last-child { border-right: 0; } .sig tr:last-child > * { border-bottom: 0; }
  .stamp { position: absolute; z-index: 2; top: 42%; left: 50%; transform: translate(-50%, -50%) rotate(-18deg); border: 4px solid #c0392b; color: #c0392b;
           font: 800 36px Arial, sans-serif; padding: 4px 18px; opacity: .55; letter-spacing: 3px; }
  @media screen { body { background: #e5e7eb; padding: 16px; } .v { background: #fff; max-width: 138mm; margin: 0 auto 16px; box-shadow: 0 2px 10px rgba(0,0,0,.2); } }
  ${preview ? `.pv { background:#FEF3C7; border:1px solid #F59E0B; color:#92400E; padding:6px 10px; font: 12px Arial, sans-serif; max-width:138mm; margin:0 auto 8px; } @media print { .pv { display: none; } }` : ""}
</style></head><body>
  ${preview ? `<div class="pv"><b>Preview — not saved yet.</b> This banner doesn't print.</div>` : ""}
  ${pages}
  <script>
    // Keep every voucher on ONE page: a long description uses up empty ruled
    // rows (as handwriting does in the book); if it is still too tall the rows
    // get tighter; if even that is too tall (many lines) it prints on A4.
    (function(){
      function mm(n){ var d = document.createElement("div"); d.style.height = n + "mm"; d.style.position = "absolute"; document.body.appendChild(d); var h = d.getBoundingClientRect().height; d.remove(); return h; }
      function fit(limit){ var ok = true; document.querySelectorAll("section.v").forEach(function(v){
        var blanks = v.querySelectorAll("tr.blank"), i = blanks.length - 1;
        while (v.getBoundingClientRect().height > limit && i >= 0) { blanks[i].remove(); i--; }
        if (v.getBoundingClientRect().height > limit) { v.classList.add("compact"); }
        if (v.getBoundingClientRect().height > limit && v.querySelectorAll(".grid tbody tr").length > 20) { v.classList.add("tight"); }
        if (v.getBoundingClientRect().height > limit) ok = false;
      }); return ok; }
      // A description too long for one ruled row carries on in the rows below
      // (like writing in the book) instead of making its row taller. Each
      // carried-over line takes the place of an empty row.
      function splitRows(){
        var ctx = document.createElement("canvas").getContext("2d");
        document.querySelectorAll("section.v table.grid tr.data").forEach(function(tr){
          var td = tr.children[1], text = (td.textContent || "").replace(/\\s+/g, " ").trim();
          if (!text) return;
          var cs = getComputedStyle(td);
          var avail = td.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
          ctx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
          var base = parseFloat(cs.fontSize), MIN = 0.85;   // shrink at most to 85% before wrapping
          var font = function (px) { return cs.fontStyle + " " + cs.fontWeight + " " + px + "px " + cs.fontFamily; };
          var width = function (t, px) { ctx.font = font(px || base); return ctx.measureText(t).width; };
          var fits = function (t) { return width(t) <= avail; };
          // Only the "(Being …)" narration starts its own row (other brackets,
          // e.g. a receipt's "(of ₹59,000)", stay on their line).
          var parts = text.split(/\\s+(?=\\(\\s*being\\b)/i).filter(Boolean);
          var out = [];                                   // [{ t, px }]
          parts.forEach(function (part) {
            if (fits(part)) { out.push({ t: part }); return; }
            var need = width(part);                       // a little too long: set it slightly smaller
            if (avail / need >= MIN) { out.push({ t: part, px: Math.floor(base * avail / need * 10) / 10 }); return; }
            var cur = "";                                 // much longer: carry on word by word
            part.split(" ").forEach(function (w) {
              var t = cur ? cur + " " + w : w;
              if (fits(t)) { cur = t; return; }
              if (cur) out.push({ t: cur });
              while (!fits(w) && w.length > 1) {          // a single very long word: break it
                var n = w.length; while (n > 1 && !fits(w.slice(0, n))) n--;
                out.push({ t: w.slice(0, n) }); w = w.slice(n);
              }
              cur = w;
            });
            if (cur) out.push({ t: cur });
          });
          var put = function (cell, line) { cell.textContent = line.t; if (line.px) cell.style.fontSize = line.px + "px"; };
          if (out.length === 1) { if (out[0].px) put(td, out[0]); return; }
          if (!out.length) return;
          put(td, out[0]);
          var after = tr, body = tr.parentNode;
          for (var i = 1; i < out.length; i++) {
            var n = document.createElement("tr"); n.className = "cont";
            n.innerHTML = "<td></td><td></td><td></td><td></td>"; put(n.children[1], out[i]);
            body.insertBefore(n, after.nextSibling); after = n;
            var blank = body.querySelector("tr.blank"); if (blank) blank.remove();
          }
        });
      }
      // Make each voucher exactly one sheet tall: spread the spare height over
      // the ruled rows, so the voucher fills the paper like the book page.
      function fill(limit){ document.querySelectorAll("section.v").forEach(function(v){
        var spare = limit - v.getBoundingClientRect().height;
        var rows = v.querySelectorAll(".grid tbody tr");
        if (spare < 2 || !rows.length) return;
        var add = spare / rows.length;
        var hs = Array.prototype.map.call(rows, function(tr){ return tr.getBoundingClientRect().height; });
        rows.forEach(function(tr, i){ tr.style.height = (hs[i] + add) + "px"; });
        var over = v.getBoundingClientRect().height - limit;               // rounding: never spill onto a 2nd page
        if (over > 0) rows.forEach(function(tr, i){ tr.style.height = (hs[i] + add - over / rows.length - 0.5) + "px"; });
      }); }
      function run(){
        splitRows();
        if (!fit(mm(${paper === "A5" ? 200 : 283}) - 4) && ${paper === "A5" ? "true" : "false"}) {
          var st = document.createElement("style"); st.textContent = "@page { size: A4; margin: 0; } @media print { body { zoom: 1; } .v { margin: 10mm 10mm 0; } } @media screen { .v { max-width: 190mm; } }"; document.head.appendChild(st);
          document.querySelectorAll("section.v").forEach(function(v){ v.classList.remove("compact", "tight"); });
          fit(mm(277) - 4); fill(mm(277) - 4);
        } else fill(mm(${paper === "A5" ? 200 : 283}) - 4);
        ${preview ? "" : "setTimeout(function(){ window.print(); }, 300);"}
      }
      if (document.readyState === "complete") run(); else window.addEventListener("load", run);
    })();
  </script>
</body></html>`;
}

/** Many vouchers in one print window → one PDF (e.g. a whole month). */
export function printVouchers(list, co, opts = {}, win = null) {
  const w = win || window.open("", "_blank");
  if (!w) { alert("Allow pop-ups for this site to print the vouchers."); return; }
  w.document.open(); w.document.write(renderVoucherHtml(list, co, opts)); w.document.close();
}

export function printVoucher(v, co, opts = {}, win = null) {
  const w = win || window.open("", "_blank");
  if (!w) { alert("Allow pop-ups for this site to print the voucher."); return; }
  w.document.open(); w.document.write(renderVoucherHtml(v, co, opts)); w.document.close();
}
