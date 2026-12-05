import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { forbidden, unauthorized } from '../lib/errors';
import { Role, User } from '../models';

export interface JwtPayload { sub: string; role: Role }

export const signToken = (user: { id: string; role: Role }) =>
  jwt.sign({ sub: user.id, role: user.role } satisfies JwtPayload, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN } as jwt.SignOptions);
export const verifyToken = (token: string) => jwt.verify(token, config.JWT_SECRET) as JwtPayload;

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();
    let payload: JwtPayload;
    try {
      payload = verifyToken(header.slice(7));
    } catch {
      throw unauthorized('Session expired, please sign in again');
    }
    const user = await User.findById(payload.sub).lean();
    if (!user || !user.active) throw unauthorized('Account disabled');
    req.user = { id: String(user._id), role: user.role, name: user.name, email: user.email };
    next();
  } catch (e) {
    next(e);
  }
}

export function requireOwner(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'OWNER') return next(forbidden('Owner access only'));
  next();
}
