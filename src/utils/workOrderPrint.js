// utils/workOrderPrint.js
// Work order for the client to sign, printed from the invoice drawer
// (Finance → Invoices → invoice → Documents). A4, same look as the invoice.
//   invoice   — the finance invoice (services, client, workOrder details)
//   seller    — the invoice "from" block (name, logo, address, GSTIN…)
//   quotation — the linked quotation, if any: its lines give the scope
//               (with their details) and its timeline the phases.

import { letterheadCss, letterheadBody } from "./letterhead";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");
const lines = (s) => esc(s).replace(/\n/g, "<br>");
const PER = { monthly: "per month", quarterly: "per quarter", half_yearly: "per half-year", yearly: "per year" };

export function printWorkOrder({ invoice: inv, seller = {}, quotation: q = null }, win = null) {
  const lh = seller.letterhead || null;   // company letterhead → its header replaces ours
  const wo = inv.workOrder || {};
  const built = q && q.source !== "uploaded" && (q.lineItems || []).length;

  // Scope: the quotation's lines (with their deliverables) or the invoice services
  const scopeRows = built
    ? q.lineItems.map((li, i) => `<tr><td>${i + 1}</td><td><b>${esc(li.description)}</b>${li.details ? `<div class="det">${lines(li.details)}</div>` : ""}</td>
        <td class="n">${li.priceLabel ? esc(li.priceLabel) : `${inr(li.lineTotal)}${PER[li.billing] ? `<div class="muted small">${PER[li.billing]}</div>` : ""}`}</td></tr>`).join("")
    : (inv.services || []).map((s, i) => `<tr><td>${i + 1}</td><td><b>${esc(s.name)}</b></td><td class="n">${inr(s.amount)}</td></tr>`).join("");

  const recurring = built ? Number(q.recurringSubtotal) || 0 : 0;
  const moneyRows = [
    `<tr class="grand"><td>Project value${built && Number(q.gstAmount) > 0 ? ` (incl. GST ${q.gstPercent}%)` : ""}</td><td class="n">${inr(inv.totalAmount)}</td></tr>`,
    recurring ? `<tr><td>Recurring charges</td><td class="n">${inr(recurring)} per period</td></tr>` : "",
  ].join("");

  const phases = built && (q.timeline || []).length
    ? `<table class="items"><thead><tr><th>Phase</th><th style="width:140px">Duration</th></tr></thead><tbody>${q.timeline.map((t) =>
        `<tr><td><b>${esc(t.phase)}</b>${t.details ? `<div class="det">${lines(t.details)}</div>` : ""}</td><td>${esc(t.duration)}</td></tr>`).join("")}</tbody></table>`
    : "";

  const sellerLines = [
    seller.address && lines(seller.address),
    seller.gstin && `GSTIN: ${esc(seller.gstin)}`,
    [seller.phone, seller.email].filter(Boolean).map(esc).join(" · "),
  ].filter(Boolean).map((x) => `<div>${x}</div>`).join("");

  const client = [
    `<div style="font-size:14px;font-weight:bold">${esc(inv.businessName || inv.customerName)}</div>`,
    inv.businessName ? `<div>${esc(inv.customerName)}</div>` : "",
    inv.clientAddress ? `<div>${lines(inv.clientAddress)}</div>` : "",
    inv.clientGSTIN ? `<div>GSTIN: ${esc(inv.clientGSTIN)}</div>` : "",
  ].join("");

  const fileName = `Work-Order-${String(wo.number || inv.invoiceNumber || "").replace(/[^a-zA-Z0-9-]+/g, "-")}-${String(inv.customerName || "").replace(/[^a-zA-Z0-9]+/g, "-")}`.replace(/-+/g, "-");

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(fileName)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12.5px; margin: 0; }
  ${letterheadCss(lh)}
  /* on the letterhead: its own header has the logo, address and GSTIN */
  .on-lh .top { border-bottom: 1px solid #bbb; align-items: flex-end; }
  .on-lh .top > .who { display: none; }
  .on-lh .top > .doc { display: flex; width: 100%; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
  .on-lh h1 { text-align: left; margin: 0; }
  .on-lh .top { padding-bottom: 8px; }
  .top { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #111; padding-bottom: 12px; }
  .top img { max-height: 56px; max-width: 200px; display: block; margin-bottom: 6px; }
  .seller-name { font-size: 16px; font-weight: bold; }
  .muted { color: #555; } .small { font-size: 10.5px; }
  h1 { font-size: 24px; letter-spacing: 2px; margin: 0 0 6px; text-align: right; }
  .meta td { padding: 2px 0 2px 12px; text-align: right; }
  .label { font-size: 10.5px; text-transform: uppercase; color: #555; margin: 14px 0 5px; letter-spacing: .5px; font-weight: bold; }
  table.items { width: 100%; border-collapse: collapse; }
  table.items th { background: #f2f2f2; text-align: left; font-size: 10.5px; text-transform: uppercase; }
  table.items th, table.items td { border: 1px solid #ddd; padding: 7px 8px; vertical-align: top; }
  .det { color: #444; margin-top: 3px; font-size: 11.5px; }
  .n { text-align: right; white-space: nowrap; }
  .totals { margin-left: auto; width: 330px; border-collapse: collapse; margin-top: 8px; }
  .totals td { padding: 4px 0; }
  .totals .grand td { border-top: 2px solid #111; font-weight: bold; font-size: 14px; padding-top: 7px; }
  .box { border: 1px solid #ddd; padding: 8px 10px; }
  .facts td { padding: 3px 16px 3px 0; vertical-align: top; }
  .signs { display: flex; justify-content: space-between; gap: 40px; margin-top: 26px; page-break-inside: avoid; break-inside: avoid; }
  .signs > div { flex: 1; }
  .signs .line { border-top: 1px solid #111; padding-top: 5px; margin-top: 38px; }
  .foot { margin-top: 14px; font-size: 10.5px; color: #777; text-align: center; }
</style></head><body class="${lh ? "on-lh" : ""}">
  ${letterheadBody(lh, `
  <div class="top">
    <div class="who">
      ${seller.logo ? `<img src="${esc(seller.logo)}" alt="">` : ""}
      ${seller.name ? `<div class="seller-name">${esc(seller.name)}</div>` : ""}
      <div class="muted">${sellerLines}</div>
    </div>
    <div class="doc">
      <h1>WORK ORDER</h1>
      <table class="meta">
        ${wo.number ? `<tr><td class="muted">Work order no.</td><td><b>${esc(wo.number)}</b></td></tr>` : ""}
        <tr><td class="muted">Date</td><td>${esc(day(wo.date || new Date()))}</td></tr>
        ${q?.number ? `<tr><td class="muted">Quotation ref.</td><td>${esc(q.number)}</td></tr>` : ""}
        ${inv.invoiceNumber ? `<tr><td class="muted">Invoice ref.</td><td>${esc(inv.invoiceNumber)}</td></tr>` : ""}
      </table>
    </div>
  </div>

  <div class="label">Client</div>
  ${client}

  <div class="label">Scope of work</div>
  <table class="items">
    <thead><tr><th style="width:36px">#</th><th>Service / deliverables</th><th class="n" style="width:150px">Amount</th></tr></thead>
    <tbody>${scopeRows || `<tr><td>1</td><td>${esc(inv.service || inv.description || "Services")}</td><td class="n">${inr(inv.totalAmount)}</td></tr>`}</tbody>
  </table>
  <table class="totals">${moneyRows}</table>
  ${wo.scope ? `<div class="label">Additional scope notes</div><div class="box">${lines(wo.scope)}</div>` : ""}

  ${(wo.startDate || wo.timeline || phases) ? `<div class="label">Timeline</div>
  <table class="facts">
    ${wo.startDate ? `<tr><td class="muted">Start date</td><td><b>${esc(day(wo.startDate))}</b></td></tr>` : ""}
    ${wo.timeline ? `<tr><td class="muted">Completion</td><td>${lines(wo.timeline)}</td></tr>` : ""}
  </table>${phases}` : ""}

  ${wo.paymentTerms ? `<div class="label">Payment terms</div><div class="box">${lines(wo.paymentTerms)}</div>` : ""}
  ${wo.notes ? `<div class="label">Notes</div><div class="box">${lines(wo.notes)}</div>` : ""}

  <div class="signs">
    <div>
      <div class="line">For ${esc(seller.name || "the company")}<br><span class="muted small">${esc(seller.signatory || "Authorised signatory")}</span></div>
    </div>
    <div>
      <div class="line">Accepted by client<br><span class="muted small">Name, signature &amp; date · please sign and return a copy to confirm</span></div>
    </div>
  </div>
`)}
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };</script>
</body></html>`;

  const w = win || window.open("", "_blank");
  if (!w) { alert("Allow pop-ups for this site to print the work order."); return; }
  w.document.open(); w.document.write(html); w.document.close();
}
