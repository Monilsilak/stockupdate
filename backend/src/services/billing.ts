import { Types } from 'mongoose';
import { Counter, IInvoice, Invoice, IProduct, Product, User, Variant } from '../models';
import { badRequest, notFound } from '../lib/errors';
import { computeInvoice, r2, r3 } from '../lib/invoiceMath';
import { runAtomic } from '../db';
import { fifoConsume } from './stockOps';
import { labelOf, unitsOf } from './inventory';
import { stockStatus, statusRank } from '../lib/stock';
import { emitInventoryUpdated, emitInvoiceCreated, emitStockAlert } from '../socket';

export interface InvoiceInput {
  clientId?: string; customerName?: string; customerPhone?: string; invoiceDiscountAmount?: number; invoiceDiscountPct?: number;
  items: { variantId: string; qty: number; unitName?: string; discountPct?: number; discountAmount?: number }[];
}
type Actor = { id: string; role: 'OWNER' | 'STAFF'; name: string };

export const numberLabel = (n: number) => `INV-${String(n).padStart(6, '0')}`;

/** Public invoice shape. Staff never receive cost (COGS) figures. */
export function invoiceDto(inv: IInvoice & { _id: unknown }, byName: string, owner: boolean) {
  return {
    id: String(inv._id), number: inv.number, numberLabel: numberLabel(inv.number), customerName: inv.customerName ?? null, customerPhone: inv.customerPhone ?? null,
    subtotal: inv.subtotal, itemDiscountTotal: inv.itemDiscountTotal, invoiceDiscount: inv.invoiceDiscount, taxableTotal: inv.taxableTotal,
    gstTotal: inv.gstTotal, total: inv.total, createdAt: inv.createdAt, createdBy: byName,
    items: inv.items.map((i, idx) => ({
      id: `${inv._id}-${idx}`, variantId: String(i.variant), description: i.description, unitName: i.unitName, qty: i.qty, returnedQty: 0,
      unitPrice: i.unitPrice, grossAmount: i.grossAmount, discount: r2(i.discount + i.invoiceDiscountShare), taxable: i.taxable,
      gstPercent: i.gstPercent, gstAmount: i.gstAmount, lineTotal: i.lineTotal, ...(owner ? { cogs: i.cogs } : {}),
    })),
  };
}

export async function nameOf(userId: unknown) {
  const u = await User.findById(userId).select('name').lean();
  return u?.name ?? 'Unknown';
}

export async function createInvoice(input: InvoiceInput, user: Actor) {
  const owner = user.role === 'OWNER';
  if (input.clientId) {
    const existing = await Invoice.findOne({ clientId: input.clientId }).lean();
    if (existing) return { invoice: invoiceDto(existing as any, await nameOf(existing.createdBy), owner), duplicate: true };
  }

  const ids = [...new Set(input.items.map((i) => i.variantId))];
  const before = new Map((await Variant.find({ _id: { $in: ids } }).select('stock minStockThreshold criticalThreshold').lean()).map((v) => [String(v._id), stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold)]));

  let saved: IInvoice & { _id: unknown };
  try {
    saved = await runAtomic(async (session) => {
      const variants = await Variant.find({ _id: { $in: ids }, active: true }).session(session ?? null).lean();
      const products = await Product.find({ _id: { $in: variants.map((v) => v.product) } }).session(session ?? null).lean();
      const pBy = new Map<string, IProduct & { _id: unknown }>(products.map((p) => [String(p._id), p as any]));
      const vBy = new Map(variants.map((v) => [String(v._id), v]));

      const lines = input.items.map((it) => {
        const v = vBy.get(it.variantId);
        if (!v) throw notFound('A product in this bill no longer exists or was deactivated');
        const p = pBy.get(String(v.product))!;
        const unit = unitsOf(p).find((u) => u.name === (it.unitName ?? p.baseUnit));
        if (!unit) throw badRequest(`Unknown unit "${it.unitName}" for ${labelOf(p.name, v.attributes)}`);
        const unitPrice = r2(v.sellingPrice * unit.factor);
        const gross = r2(it.qty * unitPrice);
        const discount = it.discountAmount != null ? it.discountAmount : r2((gross * (it.discountPct ?? 0)) / 100);
        return { v, p, unit, qty: it.qty, unitPrice, discount, baseQty: r3(it.qty * unit.factor) };
      });
      const afterItem = lines.reduce((a, l) => a + Math.max(0, r2(l.qty * l.unitPrice) - l.discount), 0);
      const invDisc = input.invoiceDiscountAmount ?? r2((afterItem * (input.invoiceDiscountPct ?? 0)) / 100);
      const calc = computeInvoice(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, gstPercent: l.p.gstPercent })), invDisc);

      const _id = new Types.ObjectId();
      const items = [];
      // deterministic order → fewer write conflicts between concurrent bills
      const order = lines.map((_, i) => i).sort((a, b) => String(lines[a].v._id).localeCompare(String(lines[b].v._id)));
      const cogsBy = new Map<number, number>();
      for (const i of order) {
        cogsBy.set(i, await fifoConsume(lines[i].v._id, lines[i].baseQty, 'SALE', { refType: 'INVOICE', refId: String(_id), userId: user.id }, session));
      }
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i], c = calc.lines[i];
        items.push({
          variant: l.v._id, description: labelOf(l.p.name, l.v.attributes), unitName: l.unit.name, unitFactor: l.unit.factor, qty: l.qty, baseQty: l.baseQty,
          unitPrice: l.unitPrice, grossAmount: c.gross, discount: c.discount, invoiceDiscountShare: c.invoiceDiscountShare, taxable: c.taxable,
          gstPercent: l.p.gstPercent, gstAmount: c.gstAmount, lineTotal: c.lineTotal, cogs: r2(cogsBy.get(i) ?? 0),
        });
      }
      const counter = await Counter.findOneAndUpdate({ _id: 'invoice' }, { $inc: { seq: 1 } }, { upsert: true, new: true, session }).lean();
      const [doc] = await Invoice.create([{
        _id, number: counter!.seq, clientId: input.clientId, customerName: input.customerName?.trim() || 'Walk-in', customerPhone: input.customerPhone,
        subtotal: calc.subtotal, itemDiscountTotal: calc.itemDiscountTotal, invoiceDiscount: calc.invoiceDiscount, taxableTotal: calc.taxableTotal,
        gstTotal: calc.gstTotal, total: calc.total, createdBy: user.id, items,
      }], { session });
      return doc.toObject() as any;
    });
  } catch (e: any) {
    if (e?.code === 11000 && input.clientId) {
      const again = await Invoice.findOne({ clientId: input.clientId }).lean();
      if (again) return { invoice: invoiceDto(again as any, await nameOf(again.createdBy), owner), duplicate: true };
    }
    throw e;
  }

  // ---- after commit: live sync + one-shot alerts when an item got worse
  const after = await Variant.find({ _id: { $in: ids } }).lean();
  const prods = await Product.find({ _id: { $in: after.map((v) => v.product) } }).lean();
  for (const v of after) {
    const st = stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold);
    emitInventoryUpdated({ variantId: String(v._id), stock: r3(v.stock), status: st, reason: 'SALE' });
    const prev = before.get(String(v._id)) ?? 'HEALTHY';
    if (statusRank[st] > statusRank[prev]) {
      const p = prods.find((x) => String(x._id) === String(v.product))!;
      emitStockAlert({ level: st === 'CRITICAL' ? 'CRITICAL' : 'LOW', variantId: String(v._id), label: labelOf(p.name, v.attributes), sku: v.sku, stock: r3(v.stock), baseUnit: p.baseUnit });
    }
  }
  emitInvoiceCreated({ id: String(saved._id), numberLabel: numberLabel(saved.number), total: saved.total });
  return { invoice: invoiceDto(saved, user.name, owner), duplicate: false };
}
