/** API smoke test. Start the API first, then:  API=http://localhost:4000 npm run smoke   (needs demo data) */
const API = (process.env.API ?? 'http://localhost:4000') + '/api';
let fails = 0;
const ok = (c: unknown, m: string) => { console.log(`${c ? '✅' : '❌'} ${m}`); if (!c) fails++; };
async function call(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as any };
}
(async () => {
  const health = await call('GET', '/health'); ok(health.status === 200, 'health');
  const ss = await call('GET', '/auth/setup-status'); ok(ss.data.needsOwner === false, 'setup-status: owner exists');
  ok((await call('POST', '/auth/login', undefined, { email: 'owner@stockpulse.dev', password: 'bad' })).status === 401, 'wrong password → 401');
  const o = await call('POST', '/auth/login', undefined, { email: 'owner@stockpulse.dev', password: 'owner123' }); ok(o.status === 200 && o.data.user.role === 'OWNER', 'owner login');
  const s = await call('POST', '/auth/login', undefined, { email: 'staff@stockpulse.dev', password: 'staff123' }); ok(s.data.user?.role === 'STAFF', 'staff login');
  const OT = o.data.token, ST = s.data.token;
  ok((await call('GET', '/variants')).status === 401, 'no token → 401');
  ok((await call('GET', '/auth/me', OT)).data.user.email === 'owner@stockpulse.dev', '/auth/me');

  // registration
  const em = `t${Date.now()}@test.dev`;
  ok((await call('POST', '/auth/register', undefined, { name: 'New Guy', email: em, password: 'password1', inviteCode: 'wrong' })).status === 403, 'register with bad invite → 403');
  ok((await call('POST', '/auth/register', undefined, { name: 'N', email: 'bad', password: '1' })).status === 400, 'register validation → 400');
  const reg = await call('POST', '/auth/register', undefined, { name: 'New Guy', email: em, password: 'password1', inviteCode: process.env.STAFF_INVITE_CODE ?? 'stockpulse-staff' });
  ok(reg.status === 201 && reg.data.user.role === 'STAFF', 'register with invite → STAFF');
  ok((await call('POST', '/auth/register', undefined, { name: 'New Guy', email: em, password: 'password1', inviteCode: process.env.STAFF_INVITE_CODE ?? 'stockpulse-staff' })).status === 409, 'duplicate email → 409');
  ok((await call('POST', '/auth/login', undefined, { email: em, password: 'password1' })).status === 200, 'login new user');

  // RBAC
  const vs = await call('GET', '/variants', ST); const vo = await call('GET', '/variants', OT);
  ok(vs.data.variants.length >= 30, `variants (${vs.data.variants.length})`);
  ok(vs.data.variants[0].lastCost === undefined && vo.data.variants[0].lastCost !== undefined, 'staff cannot see cost; owner can');
  ok((await call('GET', '/analytics/dashboard', ST)).status === 403, 'staff → analytics 403');
  ok((await call('GET', '/merchants', ST)).status === 403, 'staff → merchants 403');
  ok((await call('GET', '/users', ST)).status === 403, 'staff → users 403');

  const w = await call('GET', '/stock/warnings', OT); ok(w.data.counts.critical + w.data.counts.low > 0, `warnings critical=${w.data.counts.critical} low=${w.data.counts.low}`);
  ok(w.data.critical.concat(w.data.low).some((x: any) => x.bestMerchant), 'warnings include best merchant');
  const cmp = await call('GET', '/merchants/compare', OT); ok(cmp.data.items.length > 10 && cmp.data.items[0].merchants.length >= 1, 'merchant compare');
  const tr = await call('GET', `/merchants/compare/${cmp.data.items[0].variantId}`, OT); ok(Array.isArray(tr.data.trend) || tr.data.trend, 'price trend');

  // billing + FIFO
  const target = vo.data.variants.find((v: any) => v.stock > 20 && v.status === 'HEALTHY');
  const before = target.stock;
  const cid = `smoke-${Date.now()}`;
  const body = { clientId: cid, customerName: 'Smoke', items: [{ variantId: target.id, qty: 2 }] };
  const inv = await call('POST', '/invoices', ST, body); ok(inv.status === 201 && inv.data.invoice.total > 0, `invoice ${inv.data.invoice?.numberLabel}`);
  ok(inv.data.invoice.items[0].cogs === undefined, 'staff invoice hides cogs');
  const dup = await call('POST', '/invoices', ST, body); ok(dup.data.duplicate === true && dup.data.invoice.id === inv.data.invoice.id, 'offline replay is idempotent');
  const after = (await call('GET', `/variants/${target.id}`, OT)).data;
  ok(Math.abs(before - after.variant.stock - 2) < 1e-6, `stock ${before} → ${after.variant.stock}`);
  ok(after.ledger[0].type === 'SALE' && after.ledger[0].qtyChange === -2, 'ledger SALE row');
  ok((await call('POST', '/invoices', ST, { items: [{ variantId: target.id, qty: 9999999 }] })).status === 409, 'oversell attempted');
  const over = await call('POST', '/invoices', ST, { items: [{ variantId: target.id, qty: 9999999 }] }); ok(over.status >= 400 && over.status < 500, `oversell rejected (${over.status})`);
  ok((await call('GET', `/variants/${target.id}`, OT)).data.variant.stock === after.variant.stock, 'stock unchanged after rejected oversell');
  const dmg = await call('POST', '/stock/damage', ST, { variantId: target.id, qty: 1, reason: 'smoke' }); ok(dmg.status === 201, 'damage logged');
  const merch = cmp.data.items[0].merchants[0].merchantId;
  const pur = await call('POST', '/purchases', OT, { merchantId: merch, items: [{ variantId: target.id, qty: 5, unitCost: 10 }] }); ok(pur.status === 201, 'purchase batch');
  ok((await call('POST', '/purchases', ST, { merchantId: merch, items: [] })).status === 403, 'staff purchase 403');

  const d = await call('GET', '/analytics/dashboard', OT); ok(d.status === 200, 'dashboard');
  const m = await call('GET', '/analytics/margins?days=90', OT); ok(m.status === 200, 'margins');
  ok((await call('GET', '/analytics/seasonal', OT)).status === 200, 'seasonal');
  ok((await call('GET', '/analytics/dead-stock', OT)).status === 200, 'dead stock');
  const list = await call('GET', '/invoices?limit=5', ST); ok(list.data.invoices.length > 0 && list.data.invoices.every((x: any) => x.createdBy), 'staff invoice list');
  const us = await call('GET', '/users', OT); ok(us.data.users.length >= 4 && us.data.inviteCode, 'users + invite code');
  console.log(fails ? `\n${fails} FAILED` : '\nAll checks passed'); process.exit(fails ? 1 : 0);
})();
