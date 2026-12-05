import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** Parses + replaces req.body / req.query / req.params with the typed zod result */
export const validate =
  <T extends ZodTypeAny>(schema: T, source: 'body' | 'query' | 'params' = 'body'): RequestHandler =>
  (req, _res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) return next(parsed.error);
    // Express 5 exposes req.query as a getter-only property, so redefine it instead of assigning.
    Object.defineProperty(req, source, { value: parsed.data, writable: true, configurable: true, enumerable: true });
    next();
  };

export type Infer<T extends ZodTypeAny> = z.infer<T>;
