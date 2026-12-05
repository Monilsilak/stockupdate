import mongoose, { ClientSession } from 'mongoose';
import { config } from './config';

export async function connectDb() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
  // Collections must exist before they are used inside a multi-document transaction.
  await Promise.all(Object.values(mongoose.models).map((m) => m.createCollection().catch(() => undefined)));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch((e) => console.warn(`[db] index setup warning for ${m.modelName}: ${e.message}`))));
}

/**
 * Runs `fn` in a MongoDB multi-document transaction (needs a replica set – docker-compose provides one).
 * `fn` may be re-run on transient errors / write conflicts, so keep side-effects (socket emits, etc.) outside.
 * With USE_TRANSACTIONS=false it runs without a session; every stock write is still guarded by conditional
 * updates (`stock >= qty`) so stock can never go negative.
 */
export async function runAtomic<T>(fn: (session?: ClientSession) => Promise<T>): Promise<T> {
  if (!config.USE_TRANSACTIONS) return fn(undefined);
  const session = await mongoose.startSession();
  try {
    let out!: T;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out;
  } finally {
    await session.endSession();
  }
}
