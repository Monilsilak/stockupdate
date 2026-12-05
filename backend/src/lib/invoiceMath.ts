/** Pure invoice maths shared by the billing service and the seed script. Prices are GST-exclusive. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

export interface LineInput {
  qty: number;
  unitPrice: number;
  /** item-level discount as an absolute amount */
  discount: number;
  gstPercent: number;
}

export interface LineResult {
  gross: number;
  discount: number;
  invoiceDiscountShare: number;
  taxable: number;
  gstAmount: number;
  lineTotal: number;
}

export interface InvoiceTotals {
  lines: LineResult[];
  subtotal: number;
  itemDiscountTotal: number;
  invoiceDiscount: number;
  taxableTotal: number;
  gstTotal: number;
  total: number;
}

export function computeInvoice(lines: LineInput[], invoiceDiscountInput: number): InvoiceTotals {
  const base = lines.map((l) => {
    const gross = r2(l.qty * l.unitPrice);
    const discount = Math.min(gross, Math.max(0, r2(l.discount)));
    return { gross, discount, net: r2(gross - discount) };
  });
  const sumNet = r2(base.reduce((a, b) => a + b.net, 0));
  const invoiceDiscount = Math.min(sumNet, Math.max(0, r2(invoiceDiscountInput)));

  let allocated = 0;
  const results: LineResult[] = base.map((b, i) => {
    let share = 0;
    if (invoiceDiscount > 0 && sumNet > 0) {
      share = i === base.length - 1 ? r2(invoiceDiscount - allocated) : r2((invoiceDiscount * b.net) / sumNet);
      share = Math.min(share, b.net);
      allocated = r2(allocated + share);
    }
    const taxable = r2(b.net - share);
    const gstAmount = r2((taxable * lines[i].gstPercent) / 100);
    return {
      gross: b.gross,
      discount: b.discount,
      invoiceDiscountShare: share,
      taxable,
      gstAmount,
      lineTotal: r2(taxable + gstAmount),
    };
  });

  const sum = (f: (r: LineResult) => number) => r2(results.reduce((a, r) => a + f(r), 0));
  return {
    lines: results,
    subtotal: sum((r) => r.gross),
    itemDiscountTotal: sum((r) => r.discount),
    invoiceDiscount: sum((r) => r.invoiceDiscountShare),
    taxableTotal: sum((r) => r.taxable),
    gstTotal: sum((r) => r.gstAmount),
    total: sum((r) => r.lineTotal),
  };
}
