import type { ClientSession, Types } from 'mongoose';
import { Batch, Ledger, LedgerType, Variant } from '../models';
import { conflict, notFound } from '../lib/errors';
import { r3, r4 } from '../lib/invoiceMath';

const EPS = 1e-6;
export interface Meta { refType?: string; refId?: string; note?: string; userId?: string; createdAt?: Date }

/**
 * Atomic FIFO deduction (call inside runAtomic):
 *  1. guard: `stock >= qty` is part of the update filter → stock can never go negative, even under concurrency
 *  2. consume the oldest batches first (conditional `$inc` per batch)
 *  3. append immutable ledger rows
 * Returns the FIFO cost of goods (COGS).
 */
export async function fifoConsume(variantId: string | Types.ObjectId, baseQty: number, type: Extract<LedgerType, 'SALE' | 'DAMAGE'>, meta: Meta, session?: ClientSession) {
  baseQty = r3(baseQty);
  const v = await Variant.findOneAndUpdate({ _id: variantId, stock: { $gte: baseQty - EPS } }, { $inc: { stock: -baseQty } }, { session, new: true }).lean();
  if (!v) {
    const cur = await Variant.findById(variantId).select('sku stock').session(session ?? null).lean();
    if (!cur) throw notFound('Product not found');
    throw conflict(`Not enough stock for ${cur.sku}: need ${baseQty}, only ${r3(cur.stock)} available`, { variantId: String(variantId), available: r3(cur.stock), requested: baseQty });
  }

  let need = baseQty;
  let cogs = 0;
  const rows: Record<string, unknown>[] = [];
  for (let attempt = 0; attempt < 6 && need > EPS; attempt++) {
    const batches = await Batch.find({ variant: variantId, qtyRemaining: { $gt: EPS } }).sort({ receivedAt: 1, _id: 1 }).session(session ?? null).lean();
    if (!batches.length) break;
    for (const b of batches) {
      if (need <= EPS) break;
      const take = Math.min(need, b.qtyRemaining);
      const upd = await Batch.findOneAndUpdate({ _id: b._id, qtyRemaining: { $gte: take - EPS } }, { $inc: { qtyRemaining: -take } }, { session, new: true }).lean();
      if (!upd) continue; // another sale took it first → re-read the batches
      cogs += take * b.unitCost;
      need = r4(need - take);
      rows.push({
        variant: variantId, batch: b._id, type, qtyChange: -r4(take), unitCost: b.unitCost, refType: meta.refType, refId: meta.refId,
        note: meta.note, user: meta.userId, ...(meta.createdAt ? { createdAt: meta.createdAt } : {}),
      });
    }
  }
  if (need > 1e-3) throw conflict(`Stock batches for ${v.sku} are out of sync (short by ${r3(need)})`, { variantId: String(variantId) });
  if (rows.length) await Ledger.insertMany(rows, { session });
  return cogs;
}
