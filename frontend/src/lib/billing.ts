// Client-side mirror of backend/src/lib/invoiceMath.ts so the live bill total always matches what the server will charge.
import type { Variant } from './types';

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export type DiscType = 'PCT' | 'AMT';
export interface CartLine {
  key: string;
  variant: Variant;
  unitName: string;
  unitFactor: number;
  qty: number;
  discType: DiscType;
  discValue: number;
}

export interface LineCalc { gross: number; discount: number; share: number; taxable: number; gst: number; total: number; unitPrice: number; baseQty: number }
export interface CartTotals { lines: LineCalc[]; subtotal: number; itemDiscount: number; invoiceDiscount: number; taxable: number; gst: number; total: number }

export const unitPriceOf = (v: Variant, factor: number) => r2(v.sellingPrice * factor);
export const lineDiscountAmount = (gross: number, type: DiscType, value: number) =>
  Math.min(gross, Math.max(0, type === 'AMT' ? r2(value) : r2((gross * Math.min(100, value)) / 100)));

export function computeCart(lines: CartLine[], invType: DiscType, invValue: number): CartTotals {
  const base = lines.map((l) => {
    const unitPrice = unitPriceOf(l.variant, l.unitFactor);
    const gross = r2(l.qty * unitPrice);
    const discount = lineDiscountAmount(gross, l.discType, l.discValue);
    return { unitPrice, gross, discount, net: r2(gross - discount) };
  });
  const sumNet = r2(base.reduce((a, b) => a + b.net, 0));
  const invDisc = Math.min(sumNet, Math.max(0, invType === 'AMT' ? r2(invValue) : r2((sumNet * Math.min(100, invValue)) / 100)));

  let allocated = 0;
  const out: LineCalc[] = base.map((b, i) => {
    let share = 0;
    if (invDisc > 0 && sumNet > 0) {
      share = i === base.length - 1 ? r2(invDisc - allocated) : r2((invDisc * b.net) / sumNet);
      share = Math.min(share, b.net);
      allocated = r2(allocated + share);
    }
    const taxable = r2(b.net - share);
    const gst = r2((taxable * lines[i].variant.gstPercent) / 100);
    return { gross: b.gross, discount: b.discount, share, taxable, gst, total: r2(taxable + gst), unitPrice: b.unitPrice, baseQty: r3(lines[i].qty * lines[i].unitFactor) };
  });
  const sum = (f: (l: LineCalc) => number) => r2(out.reduce((a, l) => a + f(l), 0));
  return {
    lines: out,
    subtotal: sum((l) => l.gross),
    itemDiscount: sum((l) => l.discount),
    invoiceDiscount: sum((l) => l.share),
    taxable: sum((l) => l.taxable),
    gst: sum((l) => l.gst),
    total: sum((l) => l.total),
  };
}

/** Request body for POST /api/invoices */
export interface InvoicePayload {
  clientId: string;
  customerName?: string;
  customerPhone?: string;
  invoiceDiscountAmount?: number;
  invoiceDiscountPct?: number;
  items: { variantId: string; qty: number; unitName: string; discountPct?: number; discountAmount?: number }[];
}

export function buildPayload(lines: CartLine[], invType: DiscType, invValue: number, customerName: string, customerPhone: string, clientId: string): InvoicePayload {
  return {
    clientId,
    ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
    ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
    ...(invValue > 0 ? (invType === 'AMT' ? { invoiceDiscountAmount: r2(invValue) } : { invoiceDiscountPct: invValue }) : {}),
    items: lines.map((l) => ({
      variantId: l.variant.id,
      qty: l.qty,
      unitName: l.unitName,
      ...(l.discValue > 0 ? (l.discType === 'AMT' ? { discountAmount: r2(l.discValue) } : { discountPct: l.discValue }) : {}),
    })),
  };
}

export const newClientId = () =>
  (globalThis.crypto as Crypto | undefined)?.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/** Turn a cart into a local (not yet synced) invoice object – used for offline receipts / PDFs */
export function localInvoice(lines: CartLine[], totals: CartTotals, customerName: string, customerPhone: string, by: string, clientId: string) {
  return {
    id: clientId, number: null, numberLabel: 'PENDING', customerName: customerName || null, customerPhone: customerPhone || null,
    subtotal: totals.subtotal, itemDiscountTotal: totals.itemDiscount, invoiceDiscount: totals.invoiceDiscount,
    taxableTotal: totals.taxable, gstTotal: totals.gst, total: totals.total, createdAt: new Date().toISOString(), createdBy: by, pending: true,
    items: lines.map((l, i) => ({
      id: `${clientId}-${i}`, variantId: l.variant.id, description: l.variant.label, unitName: l.unitName, qty: l.qty, returnedQty: 0,
      unitPrice: totals.lines[i].unitPrice, grossAmount: totals.lines[i].gross, discount: r2(totals.lines[i].discount + totals.lines[i].share),
      taxable: totals.lines[i].taxable, gstPercent: l.variant.gstPercent, gstAmount: totals.lines[i].gst, lineTotal: totals.lines[i].total,
    })),
  };
}
