/**  npm run seed                 → load demo data (replaces everything)
 *   npm run seed -- clean        → delete ALL data and users (start fresh with your real shop)
 *   npm run seed -- user "Name" email@x.com password [OWNER|STAFF]
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb } from '../db';
import { User } from '../models';
import { seedDemo, wipeAll } from './index';

async function main() {
  const [cmd = 'demo', ...args] = process.argv.slice(2);
  await connectDb();
  if (cmd === 'clean') {
    await wipeAll();
    console.log('All data removed. Open the app and Register — the first account becomes the OWNER.');
  } else if (cmd === 'user') {
    const [name, email, password, role = 'STAFF'] = args;
    if (!name || !email || !password) throw new Error('Usage: user "Name" email password [OWNER|STAFF]');
    await User.create({ name, email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 10), role: role.toUpperCase() === 'OWNER' ? 'OWNER' : 'STAFF' });
    console.log(`User ${email} created.`);
  } else {
    await seedDemo();
    console.log('\nDemo logins:\n  OWNER  owner@stockpulse.dev / owner123\n  STAFF  staff@stockpulse.dev / staff123');
  }
}
main().then(() => mongoose.disconnect()).catch((e) => { console.error(e); process.exit(1); });
