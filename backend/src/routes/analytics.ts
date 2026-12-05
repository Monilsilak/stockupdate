import { Router } from 'express';
import { z } from 'zod';
import { Setting } from '../models';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, requireOwner } from '../middleware/auth';
import { dashboard, deadStock, getMarginThreshold, marginAnalysis, seasonalDemand } from '../services/analytics';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireOwner);

analyticsRouter.get('/dashboard', asyncHandler(async (_req, res) => res.json(await dashboard())));
const mq = z.object({ days: z.coerce.number().int().min(7).max(365).default(90), threshold: z.coerce.number().min(0).max(100).optional() });
analyticsRouter.get('/margins', validate(mq, 'query'), asyncHandler(async (req, res) => {
  const q = req.query as unknown as z.infer<typeof mq>;
  res.json(await marginAnalysis(q.days, q.threshold));
}));
analyticsRouter.get('/seasonal', asyncHandler(async (_req, res) => res.json(await seasonalDemand())));
analyticsRouter.get('/dead-stock', asyncHandler(async (_req, res) => res.json(await deadStock())));

analyticsRouter.get('/settings', asyncHandler(async (_req, res) => res.json({ marginThreshold: await getMarginThreshold() })));
const sb = z.object({ marginThreshold: z.number().min(0).max(100) });
analyticsRouter.put('/settings', validate(sb), asyncHandler(async (req, res) => {
  const { marginThreshold } = req.body as z.infer<typeof sb>;
  await Setting.findByIdAndUpdate('marginThreshold', { value: String(marginThreshold) }, { upsert: true });
  res.json({ marginThreshold });
}));
