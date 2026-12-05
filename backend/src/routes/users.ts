import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { User } from '../models';
import { badRequest, notFound } from '../lib/errors';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, requireOwner } from '../middleware/auth';

export const usersRouter = Router();
usersRouter.use(requireAuth, requireOwner);

usersRouter.get('/', asyncHandler(async (_req, res) => {
  const users = await User.find().sort({ createdAt: 1 }).lean();
  res.json({ users: users.map((u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, active: u.active, createdAt: u.createdAt })), inviteCode: config.STAFF_INVITE_CODE });
}));

const patchBody = z.object({ role: z.enum(['OWNER', 'STAFF']).optional(), active: z.boolean().optional() });
usersRouter.patch('/:id', validate(patchBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof patchBody>;
  const u = await User.findById(req.params.id);
  if (!u) throw notFound('User not found');
  const owners = await User.countDocuments({ role: 'OWNER', active: true });
  const losingOwner = u.role === 'OWNER' && u.active && ((b.role && b.role !== 'OWNER') || b.active === false);
  if (losingOwner && owners <= 1) throw badRequest('The shop needs at least one active owner');
  if (String(u._id) === req.user!.id && b.active === false) throw badRequest('You cannot disable your own account');
  if (b.role) u.role = b.role;
  if (b.active !== undefined) u.active = b.active;
  await u.save();
  res.json({ user: { id: String(u._id), name: u.name, email: u.email, role: u.role, active: u.active } });
}));
