import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { Batch, Ledger, Merchant, Product, User, Variant } from '../models';
import { badRequest, notFound } from '../lib/errors';
import { r3, r4 } from '../lib/invoiceMath';
import { runAtomic } from '../db';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, requireOwner } from '../middleware/auth';
import { labelOf, stockWarnings, unitsOf } from '../services/inventory';
import { fifoConsume } from '../services/stockOps';
import { stockStatus, statusRank } from '../lib/stock';
import { emitInventoryUpdated, emitStockAlert } from '../socket';

export const stockRouter = Router();
stockRouter.use(requireAuth);

stockRouter.get('/stock/warnings', asyncHandler(async (req, res) => res.json(await stockWarnings(req.user!.role === 'OWNER'))));

async function publish(variantId: string, reason: 'PURCHASE' | 'DAMAGE', before?: ReturnType<typeof stockStatus>) {
  const v = await Variant.findById(variantId).lean();
  if (!v) return;
  const p = await Product.findById(v.product).lean();
  const st = stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold);
  emitInventoryUpdated({ variantId, stock: r3(v.stock), status: st, reason });
  if (before && statusRank[st] > statusRank[before] && p) {
    emitStockAlert({ level: st === 'CRITICAL' ? 'CRITICAL' : 'LOW', variantId, label: labelOf(p.name, v.attributes), sku: v.sku, stock: r3(v.stock), baseUnit: p.baseUnit });
  }
}

/* ---- wastage / damage / off-cuts (any signed-in user) */
const damageBody = z.object({ variantId: z.string().min(1), qty: z.number().positive(), unitName: z.string().optional(), reason: z.string().trim().max(200).optional() });
stockRouter.post('/stock/damage', validate(damageBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof damageBody>;
  const v = await Variant.findById(b.variantId).lean();
  if (!v) throw notFound('Product not found');
  const p = (await Product.findById(v.product).lean())!;
  const unit = unitsOf(p).find((u) => u.name === (b.unitName ?? p.baseUnit));
  if (!unit) throw badRequest(`Unknown unit "${b.unitName}"`);
  const before = stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold);
  await runAtomic((s) => fifoConsume(v._id, r3(b.qty * unit.factor), 'DAMAGE', { refType: 'WASTAGE', note: b.reason || 'Damaged / off-cut', userId: req.user!.id }, s));
  await publish(b.variantId, 'DAMAGE', before);
  res.status(201).json({ ok: true });
}));

/* ---- owner only */
stockRouter.get('/stock/ledger', requireOwner, asyncHandler(async (req, res) => {
  const filter = typeof req.query.variantId === 'string' ? { variant: req.query.variantId } : {};
  const [rows, users] = await Promise.all([Ledger.find(filter).sort({ createdAt: -1 }).limit(100).lean(), User.find().select('name').lean()]);
  const uName = new Map(users.map((u) => [String(u._id), u.name]));
  res.json({ ledger: rows.map((l) => ({ id: String(l._id), variantId: String(l.variant), type: l.type, qtyChange: l.qtyChange, unitCost: l.unitCost, note: l.note ?? null, by: l.user ? uName.get(String(l.user)) ?? null : null, createdAt: l.createdAt })) });
}));

const purchaseBody = z.object({
  merchantId: z.string().min(1), reference: z.string().trim().max(60).optional(), receivedAt: z.coerce.date().optional(),
  items: z.array(z.object({ variantId: z.string().min(1), qty: z.number().positive(), unitName: z.string().optional(), unitCost: z.number().positive() })).min(1),
});
/** Records purchase batches (new FIFO layers). unitCost is per the chosen buying unit and is converted to cost per base unit. */
stockRouter.post('/purchases', requireOwner, validate(purchaseBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof purchaseBody>;
  const merchant = await Merchant.findById(b.merchantId).lean();
  if (!merchant) throw notFound('Merchant not found');
  const ids = [...new Set(b.items.map((i) => i.variantId))];
  const variants = await Variant.find({ _id: { $in: ids } }).lean();
  const products = await Product.find({ _id: { $in: variants.map((v) => v.product) } }).lean();
  const vBy = new Map(variants.map((v) => [String(v._id), v]));
  const pBy = new Map(products.map((p) => [String(p._id), p]));
  const before = new Map(variants.map((v) => [String(v._id), stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold)]));

  const prepared = b.items.map((it) => {
    const v = vBy.get(it.variantId);
    if (!v) throw notFound('A product in this purchase was not found');
    const p = pBy.get(String(v.product))!;
    const unit = unitsOf(p).find((u) => u.name === (it.unitName ?? p.baseUnit));
    if (!unit) throw badRequest(`Unknown unit "${it.unitName}" for ${labelOf(p.name, v.attributes)}`);
    return { v, baseQty: r3(it.qty * unit.factor), costPerBase: r4(it.unitCost / unit.factor) };
  });

  const batches = await runAtomic(async (session) => {
    const out = [];
    for (const it of prepared) {
      const _id = new Types.ObjectId();
      await Batch.create([{ _id, variant: it.v._id, merchant: merchant._id, unitCost: it.costPerBase, qtyReceived: it.baseQty, qtyRemaining: it.baseQty, receivedAt: b.receivedAt ?? new Date(), reference: b.reference }], { session });
      await Variant.updateOne({ _id: it.v._id }, { $inc: { stock: it.baseQty } }, { session });
      await Ledger.create([{ variant: it.v._id, batch: _id, type: 'PURCHASE', qtyChange: it.baseQty, unitCost: it.costPerBase, refType: 'PURCHASE', refId: String(_id), note: merchant.name, user: req.user!.id }], { session });
      out.push({ batchId: String(_id), variantId: String(it.v._id), qty: it.baseQty, unitCost: it.costPerBase });
    }
    return out;
  });
  for (const id of ids) await publish(id, 'PURCHASE', before.get(id));
  res.status(201).json({ batches });
}));
