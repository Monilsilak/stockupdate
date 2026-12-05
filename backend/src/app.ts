import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config';
import { errorHandler, notFoundHandler } from './middleware/error';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';
import { catalogRouter } from './routes/catalog';
import { stockRouter } from './routes/stock';
import { merchantsRouter } from './routes/merchants';
import { invoicesRouter } from './routes/invoices';
import { analyticsRouter } from './routes/analytics';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(','), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api', catalogRouter);
  app.use('/api', stockRouter);
  app.use('/api/merchants', merchantsRouter);
  app.use('/api/invoices', invoicesRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
