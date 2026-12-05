import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { mongo, Error as MongooseError } from 'mongoose';
import { HttpError } from '../lib/errors';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { message: `Route not found: ${req.method} ${req.path}` } });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { message: 'Validation failed', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: { message: err.message, details: err.details } });
  if (err instanceof mongo.MongoServerError && err.code === 11000) {
    return res.status(409).json({ error: { message: 'A record with the same unique value already exists', details: err.keyValue } });
  }
  if (err instanceof MongooseError.CastError) return res.status(400).json({ error: { message: `Invalid ${err.path}` } });
  if (err instanceof MongooseError.ValidationError) return res.status(400).json({ error: { message: err.message } });
  console.error('[unhandled]', err);
  res.status(500).json({ error: { message: 'Something went wrong on the server' } });
}
