import type { Invoice } from './types';
import { SHOP_GSTIN, SHOP_NAME } from './config';
import { fmtDateTime, inr, qtyFmt } from './format';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function invoiceHtml(inv: Invoice) {
  const rows = inv.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}</td><td class="r">${qtyFmt(it.qty)} ${esc(it.unitName)}</td><td class="r">${inr(it.unitPrice)}</td><td class="r">${it.discount > 0 ? inr(it.discount) : '–'}</td><td class="r">${inr(it.taxable)}</td><td class="r">${it.gstPercent}%</td><td class="r">${inr(it.lineTotal)}</td></tr>`).join('');
  const half = inv.gstTotal / 2;
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${esc(inv.numberLabel)}</title><style>
  *{box-sizing:border-box} body{font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;margin:0;padding:28px;font-size:12px}
  h1{margin:0;font-size:22px} .muted{color:#64748b} .head{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;margin-top:10px} th{background:#0f172a;color:#fff;text-align:left;padding:7px;font-size:11px} td{padding:7px;border-bottom:1px solid #e2e8f0}
  .r{text-align:right} th.r{text-align:right} .tot{width:300px;margin-left:auto;margin-top:14px} .tot div{display:flex;justify-content:space-between;padding:4px 0}
  .grand{border-top:2px solid #0f172a;margin-top:6px;padding-top:8px!important;font-size:16px;font-weight:700} .badge{display:inline-block;background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:99px;font-size:10px;font-weight:700}
  .foot{margin-top:28px;text-align:center;color:#64748b;font-size:11px}</style></head><body>
  <div class="head"><div><h1>${esc(SHOP_NAME)}</h1>${SHOP_GSTIN ? `<div class="muted">GSTIN: ${esc(SHOP_GSTIN)}</div>` : ''}<div class="muted">TAX INVOICE</div></div>
  <div style="text-align:right"><div style="font-size:16px;font-weight:700">${esc(inv.numberLabel)}</div><div class="muted">${esc(fmtDateTime(inv.createdAt))}</div>${inv.pending ? '<div class="badge">PENDING SYNC</div>' : ''}</div></div>
  <div><span class="muted">Billed to:</span> <b>${esc(inv.customerName || 'Walk-in customer')}</b>${inv.customerPhone ? ' · ' + esc(inv.customerPhone) : ''}<span class="muted" style="float:right">Served by ${esc(inv.createdBy)}</span></div>
  <table><thead><tr><th>#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc.</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="tot"><div><span>Subtotal</span><span>${inr(inv.subtotal)}</span></div>
  ${inv.itemDiscountTotal + inv.invoiceDiscount > 0 ? `<div><span>Discount</span><span>- ${inr(inv.itemDiscountTotal + inv.invoiceDiscount)}</span></div>` : ''}
  <div><span>Taxable value</span><span>${inr(inv.taxableTotal)}</span></div><div><span>CGST</span><span>${inr(half)}</span></div><div><span>SGST</span><span>${inr(inv.gstTotal - half)}</span></div>
  <div class="grand"><span>Total</span><span>${inr(inv.total)}</span></div></div>
  <div class="foot">Thank you for your business!</div></body></html>`;
}

/** Opens the browser print dialog in a hidden frame — choose "Save as PDF" to download. */
export function printInvoice(inv: Invoice) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const d = f.contentDocument!;
  d.open(); d.write(invoiceHtml(inv)); d.close();
  setTimeout(() => { f.contentWindow?.focus(); f.contentWindow?.print(); setTimeout(() => f.remove(), 2000); }, 250);
}
