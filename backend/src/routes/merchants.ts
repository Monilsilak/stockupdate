import { Router } from 'express';
import { z } from 'zod';
import { Batch, Merchant } from '../models';
import { conflict, notFound } from '../lib/errors';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, requireOwner } from '../middleware/auth';
import { compareStats, priceTrend } from '../services/merchants';
import { loadVariants } from '../services/inventory';

export const merchantsRouter = Router();
merchantsRouter.use(requireAuth, requireOwner);

const dto = (m: any, extra: object = {}) => ({ id: String(m._id), name: m.name, contactName: m.contactName ?? null, phone: m.phone ?? null, paymentTerms: m.paymentTerms, leadTimeDays: m.leadTimeDays, onTimeRate: m.onTimeRate, active: m.active, ...extra });

merchantsRouter.get('/', asyncHandler(async (_req, res) => {
  const [list, batches] = await Promise.all([Merchant.find().sort({ name: 1 }).lean(), Batch.find().select('merchant receivedAt').lean()]);
  const c = new Map<string, { batches: number; last: Date | null }>();
  for (const b of batches) {
    const k = String(b.merchant);
    const cur = c.get(k) ?? { batches: 0, last: null };
    cur.batches++;
    if (!cur.last || b.receivedAt > cur.last) cur.last = b.receivedAt;
    c.set(k, cur);
  }
  res.json({ merchants: list.map((m) => dto(m, { batchCount: c.get(String(m._id))?.batches ?? 0, lastPurchaseAt: c.get(String(m._id))?.last ?? null })) });
}));

const body = z.object({
  name: z.string().trim().min(2), contactName: z.string().trim().optional(), phone: z.string().trim().optional(),
  paymentTerms: z.string().trim().default('Cash'), leadTimeDays: z.number().int().min(0).default(3), onTimeRate: z.number().int().min(0).max(100).default(90),
});
merchantsRouter.post('/', validate(body), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof body>;
  if (await Merchant.exists({ name: b.name })) throw conflict('A merchant with this name already exists');
  res.status(201).json({ merchant: dto(await Merchant.create(b)) });
}));
merchantsRouter.patch('/:id', validate(body.partial().extend({ active: z.boolean().optional() })), asyncHandler(async (req, res) => {
  const m = await Merchant.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }).lean();
  if (!m) throw notFound('Merchant not found');
  res.json({ merchant: dto(m) });
}));

/** Every item with ≥1 purchase, with its ranked vendors and the best one */
merchantsRouter.get('/compare', asyncHandler(async (_req, res) => {
  const [cmp, variants] = await Promise.all([compareStats(), loadVariants({ owner: true })]);
  const vBy = new Map(variants.map((v) => [v.id, v]));
  const rows = [...cmp.values()].filter((c) => vBy.has(c.variantId)).map((c) => {
    const v = vBy.get(c.variantId)!;
    return { label: v.label, sku: v.sku, category: v.category, baseUnit: v.baseUnit, ...c };
  }).sort((a, b) => a.label.localeCompare(b.label));
  res.json({ items: rows });
}));
merchantsRouter.get('/compare/:variantId', asyncHandler(async (req, res) => {
  const id = req.params.variantId as string;
  const [cmp, trend] = await Promise.all([compareStats([id]), priceTrend(id)]);
  res.json({ comparison: cmp.get(id) ?? null, trend });
}));
