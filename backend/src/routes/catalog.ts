import { Router } from 'express';
import { z } from 'zod';
import { Ledger, Product, User, Variant } from '../models';
import { notFound } from '../lib/errors';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, requireOwner } from '../middleware/auth';
import { getVariantDto, loadVariants } from '../services/inventory';
import { compareStats } from '../services/merchants';
import { emitInventoryUpdated, emitPriceUpdated } from '../socket';
import { stockStatus } from '../lib/stock';

export const catalogRouter = Router();
catalogRouter.use(requireAuth);

const listQuery = z.object({
  search: z.string().trim().optional(), category: z.string().trim().optional(),
  status: z.enum(['HEALTHY', 'LOW', 'CRITICAL']).optional(), includeInactive: z.enum(['true', 'false']).optional(),
});
catalogRouter.get('/variants', validate(listQuery, 'query'), asyncHandler(async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listQuery>;
  let list = await loadVariants({ owner: req.user!.role === 'OWNER', includeInactive: q.includeInactive === 'true' });
  if (q.category) list = list.filter((v) => v.category === q.category);
  if (q.status) list = list.filter((v) => v.status === q.status);
  if (q.search) {
    const s = q.search.toLowerCase();
    list = list.filter((v) => v.label.toLowerCase().includes(s) || v.sku.toLowerCase().includes(s) || v.barcode === q.search);
  }
  res.json({ variants: list });
}));

catalogRouter.get('/categories', asyncHandler(async (_req, res) => res.json({ categories: (await Product.distinct('category')).sort() })));

catalogRouter.get('/variants/:id', asyncHandler(async (req, res) => {
  const owner = req.user!.role === 'OWNER';
  const variant = await getVariantDto(req.params.id as string, owner);
  if (!variant) throw notFound('Product not found');
  if (!owner) return res.json({ variant });
  const [cmp, rows, users] = await Promise.all([
    compareStats([variant.id]), Ledger.find({ variant: variant.id }).sort({ createdAt: -1 }).limit(25).lean(), User.find().select('name').lean(),
  ]);
  const uName = new Map(users.map((u) => [String(u._id), u.name]));
  res.json({
    variant, comparison: cmp.get(variant.id) ?? null,
    ledger: rows.map((l) => ({ id: String(l._id), type: l.type, qtyChange: l.qtyChange, unitCost: l.unitCost, note: l.note ?? null, by: l.user ? uName.get(String(l.user)) ?? null : null, createdAt: l.createdAt })),
  });
}));

const variantBody = z.object({
  sku: z.string().trim().min(1).max(40), barcode: z.string().trim().min(1).optional(), attributes: z.record(z.string(), z.string()).default({}),
  sellingPrice: z.number().positive(), minStockThreshold: z.number().min(0).default(0), criticalThreshold: z.number().min(0).default(0),
}).refine((v) => v.criticalThreshold <= v.minStockThreshold, { message: 'Critical level must not be higher than the low-stock level', path: ['criticalThreshold'] });
const productBody = z.object({
  name: z.string().trim().min(1), category: z.string().trim().min(1), baseUnit: z.string().trim().min(1), gstPercent: z.number().min(0).max(100).default(18),
  units: z.array(z.object({ name: z.string().trim().min(1), factor: z.number().positive() })).default([]),
  variants: z.array(variantBody).min(1),
});
catalogRouter.post('/products', requireOwner, validate(productBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof productBody>;
  const product = await Product.create({ name: b.name, category: b.category, baseUnit: b.baseUnit, gstPercent: b.gstPercent, units: b.units });
  const variants = await Variant.insertMany(b.variants.map((v) => ({ ...v, product: product._id })));
  res.status(201).json({ product: { id: String(product._id), name: product.name }, variants: variants.map((v) => ({ id: String(v._id), sku: v.sku })) });
}));
catalogRouter.post('/products/:id/variants', requireOwner, validate(variantBody), asyncHandler(async (req, res) => {
  if (!(await Product.exists({ _id: req.params.id }))) throw notFound('Product not found');
  const v = await Variant.create({ ...(req.body as z.infer<typeof variantBody>), product: req.params.id });
  res.status(201).json({ variant: await getVariantDto(String(v._id), true) });
}));

const patchBody = z.object({
  sellingPrice: z.number().positive().optional(), minStockThreshold: z.number().min(0).optional(), criticalThreshold: z.number().min(0).optional(),
  barcode: z.string().trim().min(1).nullable().optional(), active: z.boolean().optional(),
});
catalogRouter.patch('/variants/:id', requireOwner, validate(patchBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof patchBody>;
  const cur = await Variant.findById(req.params.id);
  if (!cur) throw notFound('Product not found');
  const priceChanged = b.sellingPrice != null && b.sellingPrice !== cur.sellingPrice;
  if (b.sellingPrice != null) cur.sellingPrice = b.sellingPrice;
  if (b.minStockThreshold != null) cur.minStockThreshold = b.minStockThreshold;
  if (b.criticalThreshold != null) cur.criticalThreshold = b.criticalThreshold;
  if (b.barcode !== undefined) cur.barcode = b.barcode ?? undefined;
  if (b.active != null) cur.active = b.active;
  if (priceChanged) cur.priceUpdatedAt = new Date();
  await cur.save();
  emitInventoryUpdated({ variantId: String(cur._id), stock: cur.stock, status: stockStatus(cur.stock, cur.minStockThreshold, cur.criticalThreshold), reason: 'EDIT' });
  if (priceChanged) emitPriceUpdated({ variantId: String(cur._id), sellingPrice: cur.sellingPrice });
  res.json({ variant: await getVariantDto(String(cur._id), true) });
}));
