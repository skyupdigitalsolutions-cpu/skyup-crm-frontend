// utils/receiptPrint.js
// A payment receipt printed on the PAYMENT VOUCHER template itself (same A5
// size, header, ruled table, RUPEES line, payment line and signature block),
// with receipt wording. One receipt = one payment on a finance invoice.
//   printReceipt({ invoice, payment, seller }, win?)
// The receipt number is the one finance typed in (their own series).
import { amountInWords } from "./amountInWords";
import { printVoucher } from "../finance/voucherPrint";

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const inr = (n) => "₹" + r2(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function printReceipt({ invoice: inv, payment: p, seller = {} }, win = null) {
  // Received so far = every payment up to and including this one (by date, then entry order)
  const ordered = [...(inv.payments || [])].sort((a, b) =>
    new Date(a.paidOn) - new Date(b.paidOn) || new Date(a.recordedAt || 0) - new Date(b.recordedAt || 0));
  const idx = ordered.findIndex((x) => String(x._id) === String(p._id));
  const upto = ordered.slice(0, idx < 0 ? ordered.length : idx + 1).reduce((t, x) => t + (Number(x.amount) || 0), 0);
  const total = Number(inv.totalAmount) || 0;
  const balance = Math.max(0, r2(total - upto));

  const method = String(p.method || "").toLowerCase();
  const paymentMode = method === "cash" ? "cash" : method === "cheque" ? "cheque" : "online";
  const paymentRef = paymentMode === "online" ? [p.method, p.reference].filter(Boolean).join(" - ") : (p.reference || "");

  const amount = r2(p.amount);
  const receipt = {
    voucherNo: p.receiptNumber,
    voucherDate: p.paidOn,
    debitAccountHead: `${inv.customerName || ""}${inv.businessName ? `, ${inv.businessName}` : ""}`,
    lines: [
      { date: p.paidOn, details: `Against Invoice No. ${inv.invoiceNumber || "—"}`, amount },
      { date: null, details: `Balance due ${inr(balance)} (of ${inr(total)})`, amount: 0 },
    ],
    total: amount, tdsPercent: 0, tdsAmount: 0, payableTotal: amount,
    amountInWords: amountInWords(amount),
    paymentMode, paymentRef,
    payerName: inv.customerName || "",           // the customer pays; Skyup receives
    labels: { title: "PAYMENT RECEIPT", head: "Received from", details: "Details of payment", final: "TOTAL RECEIVED", prepared: "Receipt Prepared by", payer: "Amount paid by", doc: `Receipt ${p.receiptNumber || ""}` },
  };
  printVoucher(receipt, seller, {}, win);
}
