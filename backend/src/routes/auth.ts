import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config';
import { User } from '../models';
import { forbidden, unauthorized } from '../lib/errors';
import { asyncHandler, validate } from '../middleware/validate';
import { requireAuth, signToken } from '../middleware/auth';

export const authRouter = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false, skip: () => config.NODE_ENV !== 'production',
  message: { error: { message: 'Too many attempts. Please wait a few minutes and try again.' } } });

const publicUser = (u: { _id: unknown; name: string; email: string; role: string }) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role });

/** Tells the Register page whether this is a brand-new shop (first user becomes the owner) */
authRouter.get('/setup-status', asyncHandler(async (_req, res) => res.json({ needsOwner: (await User.countDocuments()) === 0 })));

const registerBody = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  inviteCode: z.string().trim().optional(),
});
authRouter.post('/register', limiter, validate(registerBody), asyncHandler(async (req, res) => {
  const b = req.body as z.infer<typeof registerBody>;
  const first = (await User.countDocuments()) === 0;
  // The very first account owns the shop; everyone after must know the shop's invite code and joins as STAFF.
  if (!first && b.inviteCode !== config.STAFF_INVITE_CODE) throw forbidden('Invalid shop invite code. Ask the shop owner for it.');
  if (await User.exists({ email: b.email })) return res.status(409).json({ error: { message: 'An account with this email already exists' } });
  const user = await User.create({ name: b.name, email: b.email, passwordHash: await bcrypt.hash(b.password, 10), role: first ? 'OWNER' : 'STAFF' });
  res.status(201).json({ token: signToken({ id: String(user._id), role: user.role }), user: publicUser(user) });
}));

const loginBody = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });
authRouter.post('/login', limiter, validate(loginBody), asyncHandler(async (req, res) => {
  const { email, password } = req.body as z.infer<typeof loginBody>;
  const user = await User.findOne({ email });
  // same message for unknown email / wrong password → no account enumeration
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw unauthorized('Incorrect email or password');
  if (!user.active) throw forbidden('This account has been disabled. Contact the owner.');
  res.json({ token: signToken({ id: String(user._id), role: user.role }), user: publicUser(user) });
}));

authRouter.get('/me', requireAuth, asyncHandler(async (req, res) => res.json({ user: { id: req.user!.id, name: req.user!.name, email: req.user!.email, role: req.user!.role } })));
