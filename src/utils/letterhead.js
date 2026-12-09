// utils/letterhead.js
// Prints a finance document (invoice, proforma, work order) on the company
// letterhead — the A4 image uploaded in Quotations → Settings, with its
// margins. Same technique as the quotation print:
//   • the letterhead is a fixed full-page image, so Chrome repeats it on every
//     printed page (header, watermark and footer band all included);
//   • a table with an empty <thead>/<tfoot> of the margin heights wraps the
//     content, so on every page the text starts below the letterhead's header
//     and stops above its footer.
// lh = seller.letterhead = { url, top, bottom, side } (mm) or null.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Extra CSS for the page. Without a letterhead: plain A4 with 15 mm margins. */
export function letterheadCss(lh) {
  if (!lh) return `@page { size: A4; margin: 15mm; }
  @media screen { body { max-width: 800px; margin: 24px auto; padding: 0 24px; } }`;
  return `@page { size: A4; margin: 0; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; }
  .lh-bg { position: fixed; top: 0; left: 0; width: 210mm; height: 297mm; z-index: 0; object-fit: fill; pointer-events: none; }
  table.lh-frame { width: 100%; border-collapse: collapse; position: relative; z-index: 1; }
  table.lh-frame > thead > tr > td, table.lh-frame > tfoot > tr > td { padding: 0; border: 0; }
  table.lh-frame > tbody > tr > td.lh-body { padding: 0 ${lh.side}mm; border: 0; vertical-align: top; }
  /* tables and boxes stay see-through so the watermark shows like on paper */
  @media screen {
    html { background: #e5e7eb; }
    body { width: 210mm; min-height: 297mm; margin: 16px auto; position: relative; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.25); }
    .lh-bg { position: absolute; height: 297mm; }
  }`;
}

/** Wraps the document's content in the letterhead frame (or returns it as is). */
export function letterheadBody(lh, content) {
  if (!lh) return content;
  return `<img class="lh-bg" src="${esc(lh.url)}" alt="">
  <table class="lh-frame">
    <thead><tr><td style="height:${lh.top}mm"></td></tr></thead>
    <tfoot><tr><td style="height:${lh.bottom}mm"></td></tr></tfoot>
    <tbody><tr><td class="lh-body">${content}</td></tr></tbody>
  </table>`;
}
