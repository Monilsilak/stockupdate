import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { Batch, Counter, Invoice, Ledger, Merchant, Product, Setting, User, Variant } from '../models';
import { r3 } from '../lib/invoiceMath';
import { runSimulation } from './simulate';

const oid = (s: string) => new Types.ObjectId(s);
async function chunks<T>(rows: T[], fn: (c: T[]) => Promise<unknown>, size = 1000) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

/** Removes ALL business data + users. (Ledger is append-only for the app, so we go to the raw collection.) */
export async function wipeAll() {
  await Ledger.collection.deleteMany({});
  await Promise.all([Invoice, Batch, Variant, Product, Merchant, User, Setting, Counter].map((m) => (m as any).deleteMany({})));
}

/** 12 months of deterministic demo data: 3 users, 7 merchants, ~40 SKUs, thousands of invoices, FIFO batches + ledger. */
export async function seedDemo(log: (m: string) => void = console.log) {
  log('Generating 12 months of demo data…');
  const sim = runSimulation();
  await wipeAll();

  await User.insertMany(await Promise.all(sim.userRows.map(async (u) => ({ _id: oid(u.id), name: u.name, email: u.email, role: u.role, passwordHash: await bcrypt.hash(u.password, 10) }))));
  await Merchant.insertMany(sim.MERCHANTS.map((m) => ({ _id: oid(sim.merchantIds[m.key]), name: m.name, contactName: m.contactName, phone: m.phone, paymentTerms: m.paymentTerms, leadTimeDays: m.leadTimeDays, onTimeRate: m.onTimeRate })));
  await Product.insertMany(sim.PRODUCTS.map((p) => ({ _id: oid((p as any)._id), name: p.name, category: p.category, baseUnit: p.baseUnit, gstPercent: p.gst, units: p.units })));
  await Variant.insertMany(sim.sims.map((sv) => {
    const t = sim.thresholds.get(sv.id)!;
    return { _id: oid(sv.id), product: oid(sv.productId), sku: sv.sku, barcode: sv.barcode, attributes: sv.def.attrs, sellingPrice: sv.price,
      minStockThreshold: t.min, criticalThreshold: t.crit, stock: Math.max(0, r3(sv.fifo.reduce((a, b) => a + b.qtyRemaining, 0))), priceUpdatedAt: sim.startDay };
  }));
  await chunks(sim.batchRows, (c) => Batch.insertMany(c.map((b) => ({ _id: oid(b.id), variant: oid(b.variantId), merchant: oid(b.merchantId), unitCost: b.unitCost, qtyReceived: b.qtyReceived, qtyRemaining: Math.max(0, b.qtyRemaining), receivedAt: b.receivedAt }))));

  const items = new Map<string, any[]>();
  for (const i of sim.itemRows) {
    const arr = items.get(i.invoiceId) ?? [];
    arr.push({ variant: oid(i.variantId), description: i.description, unitName: i.unitName, unitFactor: i.unitFactor, qty: i.qty, baseQty: i.baseQty, unitPrice: i.unitPrice,
      grossAmount: i.grossAmount, discount: i.discount, invoiceDiscountShare: i.invoiceDiscountShare, taxable: i.taxable, gstPercent: i.gstPercent, gstAmount: i.gstAmount, lineTotal: i.lineTotal, cogs: i.cogs });
    items.set(i.invoiceId, arr);
  }
  // invoice numbers run in chronological order (the simulation emits invoices in time order)
  const invs = [...sim.invoiceRows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  await chunks(invs, (c) => Invoice.insertMany(c.map((inv) => ({
    _id: oid(inv.id), number: invs.indexOf(inv) + 1, customerName: inv.customerName, subtotal: inv.subtotal, itemDiscountTotal: inv.itemDiscountTotal, invoiceDiscount: inv.invoiceDiscount,
    taxableTotal: inv.taxableTotal, gstTotal: inv.gstTotal, total: inv.total, createdBy: oid(inv.createdById), createdAt: inv.createdAt, items: items.get(inv.id) ?? [],
  }))), 500);
  await chunks(sim.ledgerRows, (c) => Ledger.insertMany(c.map((l) => ({
    _id: oid(l.id), variant: oid(l.variantId), batch: l.batchId ? oid(l.batchId) : undefined, type: l.type, qtyChange: l.qtyChange, unitCost: l.unitCost,
    refType: l.refType ?? undefined, refId: l.refId ?? undefined, note: l.note ?? undefined, user: l.userId ? oid(l.userId) : undefined, createdAt: l.createdAt,
  }))));
  await Counter.create({ _id: 'invoice', seq: invs.length });
  await Setting.create({ _id: 'marginThreshold', value: '12' });
  log(`Seeded ${sim.userRows.length} users, ${sim.MERCHANTS.length} merchants, ${sim.sims.length} SKUs, ${invs.length} invoices, ${sim.batchRows.length} batches, ${sim.ledgerRows.length} ledger rows.`);
}
