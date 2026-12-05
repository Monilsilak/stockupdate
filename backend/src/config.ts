import 'dotenv/config';
import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const schema = z.object({
  MONGO_URI: z.string().min(1).default('mongodb://localhost:27017/stockpulse?replicaSet=rs0'),
  PORT: z.coerce.number().default(4000),
  JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters').default('dev-secret-change-me'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CORS_ORIGIN: z.string().default('*'),
  USE_TRANSACTIONS: bool.default(true),
  STAFF_INVITE_CODE: z.string().min(4).default('stockpulse-staff'),
  SEED_DEMO_DATA: bool.default(true),
  NODE_ENV: z.string().default('development'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:\n' + parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const config = parsed.data;
