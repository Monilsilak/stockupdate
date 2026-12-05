import http from 'http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { config } from './config';
import { connectDb } from './db';
import { User } from './models';
import { seedDemo } from './seed';
import { initSocket } from './socket';

async function main() {
  await connectDb();
  // First boot on an empty database: optionally load demo data so the dashboards aren't empty.
  if (config.SEED_DEMO_DATA && (await User.estimatedDocumentCount()) === 0) await seedDemo();
  const server = http.createServer(createApp());
  initSocket(server);
  server.listen(config.PORT, () => console.log(`StockPulse API listening on :${config.PORT}`));
  const stop = () => { server.close(); mongoose.disconnect().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
