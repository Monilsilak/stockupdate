import { Router } from 'express';
import { z } from 'zod';
import { Invoice, User } from '../models';
import { notFound } from '../lib/errors';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { createInvoice, invoiceDto, nameOf } from '../services/billing';

export const invoicesRouter = Router();
invoicesRouter.use(requireAuth);

const body = z.object({
  clientId: z.string().trim().min(8).max(80).optional(), customerName: z.string().trim().max(80).optional(), customerPhone: z.string().trim().max(20).optional(),
  invoiceDiscountAmount: z.number().min(0).optional(), invoiceDiscountPct: z.number().min(0).max(100).optional(),
  items: z.array(z.object({
    variantId: z.string().min(1), qty: z.number().positive(), unitName: z.string().optional(),
    discountPct: z.number().min(0).max(100).optional(), discountAmount: z.number().min(0).optional(),
  })).min(1, 'Add at least one item'),
});
invoicesRouter.post('/', validate(body), asyncHandler(async (req, res) => {
  const u = req.user!;
  const { invoice, duplicate } = await createInvoice(req.body as z.infer<typeof body>, { id: u.id, role: u.role, name: u.name });
  res.status(duplicate ? 200 : 201).json({ invoice, duplicate });
}));

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), search: z.string().trim().optional() });
invoicesRouter.get('/', validate(listQuery, 'query'), asyncHandler(async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listQuery>;
  const owner = req.user!.role === 'OWNER';
  const filter: Record<string, unknown> = owner ? {} : { createdBy: req.user!.id };
  if (q.search) {
    const n = Number(q.search.replace(/\D/g, ''));
    filter.$or = [{ customerName: { $regex: q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } }, ...(n ? [{ number: n }] : [])];
  }
  const [rows, users] = await Promise.all([Invoice.find(filter).sort({ createdAt: -1 }).limit(q.limit).lean(), User.find().select('name').lean()]);
  const uName = new Map(users.map((x) => [String(x._id), x.name]));
  res.json({ invoices: rows.map((i) => invoiceDto(i as any, uName.get(String(i.createdBy)) ?? 'Unknown', owner)) });
}));
invoicesRouter.get('/:id', asyncHandler(async (req, res) => {
  const owner = req.user!.role === 'OWNER';
  const inv = await Invoice.findById(req.params.id).lean();
  if (!inv || (!owner && String(inv.createdBy) !== req.user!.id)) throw notFound('Invoice not found');
  res.json({ invoice: invoiceDto(inv as any, await nameOf(inv.createdBy), owner) });
}));
