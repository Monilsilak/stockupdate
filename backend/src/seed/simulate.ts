/**
 * StockPulse seed: 12 months of realistic retail data.
 * Simulates day-by-day purchasing (multiple merchants, drifting prices), FIFO sales,
 * seasonal demand, wastage, staff discounting, dead stock and low/critical stock.
 * Deterministic (seeded RNG) so every run looks the same.
 */
import { Types } from 'mongoose';
import { computeInvoice, r2, r3, r4 } from '../lib/invoiceMath';

const randomUUID = () => new Types.ObjectId().toString();

/* ----------------------------- random helpers ----------------------------- */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261203);
const rand = (a: number, b: number) => a + rnd() * (b - a);
const randn = () => {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const poisson = (l: number) => {
  if (l <= 0) return 0;
  if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * randn()));
  const L = Math.exp(-l);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rnd();
  } while (p > L);
  return k - 1;
};
function pickW<T>(items: T[], weights: number[]): T {
  const tot = weights.reduce((a, b) => a + b, 0);
  let x = rnd() * tot;
  for (let i = 0; i < items.length; i++) {
    x -= weights[i];
    if (x <= 0) return items[i];
  }
  return items[items.length - 1];
}
const shuffle = <T>(arr: T[]) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/* --------------------------------- config --------------------------------- */
const DAYS = 365;
const VEL_SCALE = 0.3; // global demand scale → controls invoice volume
const DAY_MS = 86400000;
const now = new Date();
const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const startDay = new Date(todayStart.getTime() - DAYS * DAY_MS);

const SEASONS: Record<string, number[]> = {
  construction: [1.15, 1.2, 1.2, 1.1, 0.95, 0.7, 0.55, 0.6, 0.8, 1.1, 1.25, 1.2],
  plumbing: [0.9, 1, 1.1, 1.25, 1.3, 1.15, 0.8, 0.85, 0.95, 1, 1, 0.95],
  summer: [0.6, 0.8, 1.2, 1.6, 1.8, 1.4, 0.8, 0.6, 0.7, 0.8, 0.6, 0.5],
  winter: [1.8, 1.3, 0.5, 0.2, 0.1, 0.1, 0.1, 0.1, 0.15, 0.5, 1.5, 2.0],
  festive: [0.8, 0.85, 0.9, 0.9, 0.85, 0.75, 0.8, 1.0, 1.4, 1.8, 1.5, 0.9],
  lights: [0.9, 0.9, 0.9, 0.9, 0.9, 0.85, 0.85, 0.95, 1.3, 1.6, 1.4, 1.1],
  flat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
};

interface MerchantDef {
  key: string;
  name: string;
  contactName: string;
  phone: string;
  paymentTerms: string;
  leadTimeDays: number;
  onTimeRate: number;
}
const MERCHANTS: MerchantDef[] = [
  { key: 'steel', name: 'Shree Steel Traders', contactName: 'Mahesh Patel', phone: '+91 98250 11001', paymentTerms: 'Net 30', leadTimeDays: 3, onTimeRate: 93 },
  { key: 'metro', name: 'Metro Hardware Wholesale', contactName: 'Imran Shaikh', phone: '+91 98790 22002', paymentTerms: 'Net 15', leadTimeDays: 2, onTimeRate: 88 },
  { key: 'pipes', name: 'Gujarat Pipes & Fittings', contactName: 'Kirit Desai', phone: '+91 97120 33003', paymentTerms: 'Advance 50%', leadTimeDays: 6, onTimeRate: 79 },
  { key: 'paint', name: 'Sunrise Paint Distributors', contactName: 'Neha Joshi', phone: '+91 99090 44004', paymentTerms: 'Net 45', leadTimeDays: 4, onTimeRate: 91 },
  { key: 'elec', name: 'Bharat Electricals Co.', contactName: 'Suresh Rana', phone: '+91 98980 55005', paymentTerms: 'Net 7', leadTimeDays: 1, onTimeRate: 96 },
];

interface Supplier {
  m: string; // merchant key
  f: number; // price factor vs. reference cost
  vol: number; // price volatility (std dev as fraction)
  w: number; // share of purchases
}
const SUPPLIERS: Record<string, Supplier[]> = {
  Plumbing: [
    { m: 'pipes', f: 0.96, vol: 0.05, w: 0.4 },
    { m: 'metro', f: 1.0, vol: 0.015, w: 0.35 },
    { m: 'steel', f: 1.05, vol: 0.012, w: 0.25 },
  ],
  Steel: [
    { m: 'steel', f: 0.98, vol: 0.02, w: 0.45 },
    { m: 'metro', f: 1.01, vol: 0.012, w: 0.35 },
    { m: 'pipes', f: 1.04, vol: 0.05, w: 0.2 },
  ],
  Paints: [
    { m: 'paint', f: 0.96, vol: 0.03, w: 0.45 },
    { m: 'metro', f: 1.02, vol: 0.012, w: 0.35 },
    { m: 'steel', f: 1.06, vol: 0.01, w: 0.2 },
  ],
  Electrical: [
    { m: 'elec', f: 0.98, vol: 0.02, w: 0.45 },
    { m: 'metro', f: 1.02, vol: 0.02, w: 0.35 },
    { m: 'pipes', f: 1.05, vol: 0.04, w: 0.2 },
  ],
  Hardware: [
    { m: 'metro', f: 0.99, vol: 0.02, w: 0.4 },
    { m: 'steel', f: 1.02, vol: 0.012, w: 0.3 },
    { m: 'elec', f: 1.04, vol: 0.01, w: 0.3 },
  ],
  Building: [
    { m: 'steel', f: 0.99, vol: 0.02, w: 0.4 },
    { m: 'metro', f: 1.01, vol: 0.012, w: 0.35 },
    { m: 'pipes', f: 1.03, vol: 0.05, w: 0.25 },
  ],
  Gardening: [
    { m: 'pipes', f: 0.97, vol: 0.04, w: 0.5 },
    { m: 'metro', f: 1.0, vol: 0.015, w: 0.5 },
  ],
};
/** step changes in a merchant's pricing (shows price hikes / drops in the comparison table) */
const MERCHANT_DRIFT: Record<string, { fromDaysAgo: number; pct: number }> = {
  pipes: { fromDaysAgo: 85, pct: 0.07 },
  metro: { fromDaysAgo: 55, pct: -0.035 },
  paint: { fromDaysAgo: 100, pct: 0.05 },
};

interface VDef {
  s: string;
  label: string;
  attrs: Record<string, string>;
  cost: number; // reference cost per BASE unit at start of year
  vel: number; // average base units sold per day at season factor 1 (before VEL_SCALE)
  flags?: string[]; // low | critical | out | deadN | hike | discount | wastageN | slow
  markup?: number;
}
interface PDef {
  code: string;
  name: string;
  category: string;
  baseUnit: string;
  gst: number;
  season: string;
  units: { name: string; factor: number }[];
  variants: VDef[];
}
const V = (s: string, label: string, attrs: Record<string, string>, cost: number, vel: number, flags?: string[], markup?: number): VDef => ({ s, label, attrs, cost, vel, flags, markup });

const PRODUCTS: PDef[] = [
  {
    code: 'PVC', name: 'PVC Pipe', category: 'Plumbing', baseUnit: 'meter', gst: 18, season: 'plumbing',
    units: [{ name: 'foot', factor: 0.3048 }, { name: 'pipe (20 ft)', factor: 6.096 }],
    variants: [
      V('H', '1/2"', { size: '1/2 inch' }, 28, 55),
      V('T', '3/4"', { size: '3/4 inch' }, 42, 45),
      V('1', '1"', { size: '1 inch' }, 63, 30, ['wastage9']),
      V('15', '1.5"', { size: '1.5 inch' }, 105, 14, ['low']),
    ],
  },
  {
    code: 'GIP', name: 'GI Pipe', category: 'Plumbing', baseUnit: 'meter', gst: 18, season: 'plumbing',
    units: [{ name: 'foot', factor: 0.3048 }, { name: 'pipe (6 m)', factor: 6 }],
    variants: [V('H', '1/2"', { size: '1/2 inch' }, 118, 18), V('1', '1"', { size: '1 inch' }, 210, 10, ['hike'], 1.25)],
  },
  {
    code: 'TMT', name: 'TMT Steel Bar', category: 'Steel', baseUnit: 'kg', gst: 18, season: 'construction',
    units: [{ name: 'bundle (50 kg)', factor: 50 }, { name: 'quintal', factor: 100 }],
    variants: [
      V('8', '8 mm', { thickness: '8 mm' }, 56, 220),
      V('10', '10 mm', { thickness: '10 mm' }, 57, 200),
      V('12', '12 mm', { thickness: '12 mm' }, 58, 160, ['critical']),
      V('16', '16 mm', { thickness: '16 mm' }, 59, 60),
    ],
  },
  {
    code: 'BWR', name: 'Binding Wire', category: 'Steel', baseUnit: 'kg', gst: 18, season: 'construction',
    units: [{ name: 'coil (25 kg)', factor: 25 }],
    variants: [V('20', 'GI 20 gauge', { gauge: '20' }, 78, 18, ['discount'])],
  },
  {
    code: 'CEM', name: 'Cement', category: 'Building', baseUnit: 'piece', gst: 28, season: 'construction',
    units: [{ name: 'pallet (40 bags)', factor: 40 }],
    variants: [V('OPC', 'OPC 43 Grade (50 kg bag)', { grade: 'OPC 43' }, 345, 70), V('PPC', 'PPC (50 kg bag)', { grade: 'PPC' }, 330, 85, ['out'])],
  },
  {
    code: 'PUT', name: 'Wall Putty', category: 'Paints', baseUnit: 'kg', gst: 18, season: 'festive',
    units: [{ name: 'bag (5 kg)', factor: 5 }, { name: 'bag (20 kg)', factor: 20 }],
    variants: [V('WH', 'White', { color: 'White' }, 21, 90, ['low'])],
  },
  {
    code: 'EMU', name: 'Interior Emulsion', category: 'Paints', baseUnit: 'litre', gst: 18, season: 'festive',
    units: [{ name: '4 L can', factor: 4 }, { name: '10 L bucket', factor: 10 }, { name: '20 L bucket', factor: 20 }],
    variants: [
      V('WH', 'Bright White', { color: 'Bright White' }, 210, 25, ['discount']),
      V('IV', 'Ivory', { color: 'Ivory' }, 225, 15),
      V('SB', 'Sky Blue', { color: 'Sky Blue' }, 232, 9, ['slow']),
    ],
  },
  {
    code: 'ENA', name: 'Synthetic Enamel', category: 'Paints', baseUnit: 'litre', gst: 18, season: 'festive',
    units: [{ name: '4 L can', factor: 4 }],
    variants: [V('BK', 'Gloss Black', { color: 'Black' }, 245, 8, ['slow']), V('RD', 'Signal Red', { color: 'Red' }, 270, 4, ['dead62'])],
  },
  {
    code: 'CUW', name: 'Copper House Wire', category: 'Electrical', baseUnit: 'meter', gst: 18, season: 'summer',
    units: [{ name: 'coil (90 m)', factor: 90 }],
    variants: [
      V('10', '1.0 sq mm', { size: '1.0 sq mm' }, 9.2, 160),
      V('15', '1.5 sq mm', { size: '1.5 sq mm' }, 14.2, 140, ['hike'], 1.26),
      V('25', '2.5 sq mm', { size: '2.5 sq mm' }, 22.5, 90),
    ],
  },
  {
    code: 'MCB', name: 'MCB Switch', category: 'Electrical', baseUnit: 'piece', gst: 18, season: 'flat',
    units: [{ name: 'box (10)', factor: 10 }],
    variants: [V('6', '6 A', { rating: '6 A' }, 118, 7), V('16', '16 A', { rating: '16 A' }, 135, 6), V('32', '32 A', { rating: '32 A' }, 168, 3, ['low'])],
  },
  {
    code: 'LED', name: 'LED Bulb', category: 'Electrical', baseUnit: 'piece', gst: 12, season: 'lights',
    units: [{ name: 'box (10)', factor: 10 }, { name: 'carton (100)', factor: 100 }],
    variants: [V('9', '9 W', { power: '9 W' }, 52, 25, ['wastage6']), V('12', '12 W', { power: '12 W' }, 78, 14)],
  },
  {
    code: 'HTR', name: 'Immersion Heater Rod', category: 'Electrical', baseUnit: 'piece', gst: 18, season: 'winter',
    units: [],
    variants: [V('15', '1500 W', { power: '1500 W' }, 285, 3)],
  },
  {
    code: 'FAN', name: 'Ceiling Fan', category: 'Electrical', baseUnit: 'piece', gst: 18, season: 'summer',
    units: [],
    variants: [V('12', '1200 mm', { sweep: '1200 mm' }, 1450, 2, ['dead75'])],
  },
  {
    code: 'SCR', name: 'Wood Screw', category: 'Hardware', baseUnit: 'piece', gst: 18, season: 'flat',
    units: [{ name: 'packet (100)', factor: 100 }, { name: 'box (1000)', factor: 1000 }],
    variants: [V('1', '1 inch', { length: '1 inch' }, 0.55, 700), V('2', '2 inch', { length: '2 inch' }, 0.95, 420)],
  },
  {
    code: 'HNG', name: 'Door Hinge', category: 'Hardware', baseUnit: 'piece', gst: 18, season: 'flat',
    units: [{ name: 'pair', factor: 2 }, { name: 'dozen', factor: 12 }],
    variants: [V('3', '3 inch', { length: '3 inch' }, 18, 40), V('4', '4 inch', { length: '4 inch' }, 29, 26)],
  },
  {
    code: 'PDL', name: 'Padlock', category: 'Hardware', baseUnit: 'piece', gst: 18, season: 'flat',
    units: [{ name: 'box (12)', factor: 12 }],
    variants: [V('50', '50 mm', { size: '50 mm' }, 95, 5), V('65', '65 mm', { size: '65 mm' }, 148, 3, ['critical'])],
  },
  {
    code: 'TAD', name: 'Tile Adhesive', category: 'Building', baseUnit: 'kg', gst: 18, season: 'construction',
    units: [{ name: 'bag (20 kg)', factor: 20 }],
    variants: [V('GR', 'Grey', { color: 'Grey' }, 14, 120)],
  },
  {
    code: 'TIL', name: 'Ceramic Tile', category: 'Building', baseUnit: 'piece', gst: 18, season: 'construction',
    units: [{ name: 'box (4 pcs)', factor: 4 }],
    variants: [
      V('MW', '2x2 Marble White', { size: '2x2 ft', finish: 'Marble' }, 72, 22, ['wastage4']),
      V('BM', '1x1 Bathroom Matt', { size: '1x1 ft', finish: 'Matt' }, 38, 6, ['dead95']),
      V('DS', '2x2 Designer', { size: '2x2 ft', finish: 'Designer' }, 118, 8, ['dead40']),
    ],
  },
  {
    code: 'HOS', name: 'Garden Hose', category: 'Gardening', baseUnit: 'meter', gst: 18, season: 'summer',
    units: [{ name: 'roll (30 m)', factor: 30 }],
    variants: [V('H', '1/2" braided', { size: '1/2 inch' }, 22, 40, ['dead120'])],
  },
];

const numFlag = (f: string[] | undefined, prefix: string) => {
  const m = f?.find((x) => x.startsWith(prefix));
  return m ? Number(m.slice(prefix.length)) : 0;
};
const hasFlag = (f: string[] | undefined, n: string) => !!f?.includes(n);

/* ------------------------------ sim structures ----------------------------- */
interface SimBatch {
  id: string;
  variantId: string;
  merchantId: string;
  unitCost: number;
  qtyReceived: number;
  qtyRemaining: number;
  receivedAt: Date;
}
interface SimUnit {
  name: string;
  factor: number;
}
interface SimVariant {
  id: string;
  sku: string;
  barcode: string;
  def: VDef;
  p: PDef;
  productId: string;
  price: number; // per base unit
  stock: number;
  fifo: SimBatch[];
  units: SimUnit[];
  vel: number;
  avgPerSale: number;
  deadDays: number;
  wastagePct: number;
  label: string;
}

const userRows = [
  { id: randomUUID(), name: 'Shop Owner', email: 'owner@stockpulse.dev', password: 'owner123', role: 'OWNER' as const },
  { id: randomUUID(), name: 'Ravi (Staff)', email: 'ravi@stockpulse.dev', password: 'staff123', role: 'STAFF' as const },
  { id: randomUUID(), name: 'Asha (Staff)', email: 'staff@stockpulse.dev', password: 'staff123', role: 'STAFF' as const },
];
const owner = userRows[0];
const ravi = userRows[1];
const asha = userRows[2];

const merchantIds: Record<string, string> = {};
MERCHANTS.forEach((m) => (merchantIds[m.key] = randomUUID()));

const batchRows: SimBatch[] = [];
const ledgerRows: any[] = [];
const invoiceRows: any[] = [];
const itemRows: any[] = [];

const seasonOf = (p: PDef, month: number) => SEASONS[p.season][month];

/* ------------------------------ sim operations ----------------------------- */
const sims: SimVariant[] = [];
let barcodeSeq = 1;

function buildVariants() {
  for (const p of PRODUCTS) {
    const productId = randomUUID();
    for (const v of p.variants) {
      const markup = v.markup ?? rand(1.25, 1.36);
      const price = r2(v.cost * markup);
      const units: SimUnit[] = [{ name: p.baseUnit, factor: 1 }, ...p.units];
      const sv: SimVariant = {
        id: randomUUID(),
        sku: `${p.code}-${v.s}`,
        barcode: `8901${String(barcodeSeq++).padStart(8, '0')}`,
        def: v,
        p,
        productId,
        price,
        stock: 0,
        fifo: [],
        units,
        vel: v.vel * VEL_SCALE,
        avgPerSale: 1,
        deadDays: numFlag(v.flags, 'dead'),
        wastagePct: numFlag(v.flags, 'wastage'),
        label: `${p.name} ${v.label}`,
      };
      sims.push(sv);
    }
    (p as any)._id = productId;
  }
}

function genQty(sv: SimVariant): { unit: SimUnit; count: number } {
  const base = sv.units[0];
  const others = sv.units.slice(1);
  const unit = others.length && rnd() < 0.35 ? others[Math.floor(rnd() * others.length)] : base;
  if (unit === base) {
    const typical = Math.max(2, Math.round(sv.vel / 5));
    return { unit, count: 1 + Math.floor(Math.pow(rnd(), 2) * typical * 1.5) };
  }
  return { unit, count: 1 + Math.floor(Math.pow(rnd(), 2.2) * 4) };
}

function hikeMult(sv: SimVariant, daysAgo: number) {
  if (!hasFlag(sv.def.flags, 'hike')) return 1;
  return daysAgo <= 100 ? 1 + 0.24 * (1 - daysAgo / 100) : 1;
}

function unitCostAt(sv: SimVariant, sup: Supplier, d: number) {
  const daysAgo = DAYS - d;
  const drift = MERCHANT_DRIFT[sup.m];
  const driftMult = drift && daysAgo <= drift.fromDaysAgo ? 1 + drift.pct : 1;
  const c = sv.def.cost * (1 + (0.04 * d) / DAYS) * hikeMult(sv, daysAgo) * sup.f * (1 + randn() * sup.vol) * driftMult;
  return r4(Math.max(0.05, c));
}

const niceRound = (q: number, baseUnit: string) => {
  if (baseUnit === 'piece') return Math.max(1, Math.round(q));
  return q >= 100 ? Math.round(q / 10) * 10 : Math.max(1, Math.round(q));
};

function purchase(sv: SimVariant, qty: number, ts: Date, d: number) {
  const sups = SUPPLIERS[sv.p.category];
  const sup = pickW(sups, sups.map((s) => s.w));
  const batch: SimBatch = {
    id: randomUUID(),
    variantId: sv.id,
    merchantId: merchantIds[sup.m],
    unitCost: unitCostAt(sv, sup, d),
    qtyReceived: r3(qty),
    qtyRemaining: r3(qty),
    receivedAt: ts,
  };
  batchRows.push(batch);
  sv.fifo.push(batch);
  sv.stock = r3(sv.stock + qty);
  ledgerRows.push({
    id: randomUUID(), variantId: sv.id, batchId: batch.id, type: 'PURCHASE', qtyChange: r3(qty), unitCost: batch.unitCost,
    refType: 'PURCHASE', refId: batch.id, note: MERCHANTS.find((m) => m.key === sup.m)!.name, userId: owner.id, createdAt: ts,
  });
}

function consume(sv: SimVariant, qty: number, ts: Date, type: 'SALE' | 'DAMAGE', refType: string, refId: string | null, userId: string, note: string | null) {
  let need = r3(qty);
  let cogs = 0;
  while (need > 0.0004 && sv.fifo.length) {
    const b = sv.fifo[0];
    if (b.qtyRemaining <= 0.0004) {
      sv.fifo.shift();
      continue;
    }
    const take = Math.min(b.qtyRemaining, need);
    b.qtyRemaining = r3(b.qtyRemaining - take);
    need = r3(need - take);
    cogs += take * b.unitCost;
    ledgerRows.push({
      id: randomUUID(), variantId: sv.id, batchId: b.id, type, qtyChange: -r3(take), unitCost: b.unitCost,
      refType, refId, note, userId, createdAt: ts,
    });
    if (b.qtyRemaining <= 0.0004) sv.fifo.shift();
  }
  sv.stock = r3(sv.stock - qty);
  return cogs;
}

const CUSTOMERS = ['Walk-in', 'Walk-in', 'Walk-in', 'Walk-in', 'Patel Constructions', 'Jay Ambe Builders', 'Rahul Sharma', 'Kiran Plumbing Works', 'Shivam Electricals', 'Dinesh Bhai', 'Mehta Interiors', 'Anil Contractor', 'Sunita Ben', 'Raj Furniture', 'Harsh Renovations', 'Vijay Kumar', 'Om Sai Developers', 'Farhan Ali'];

function dayDemand(sv: SimVariant, month: number, dow: number, daysAgo: number) {
  const wk = dow === 0 ? 0.6 : dow === 6 ? 1.15 : 1;
  let eff = sv.vel * seasonOf(sv.p, month) * wk;
  if (hasFlag(sv.def.flags, 'slow') && daysAgo < 100) eff *= 0.04;
  return eff;
}

function expectedDemand(sv: SimVariant, startDaysAgo: number, nDays: number) {
  let t = 0;
  for (let i = 0; i < nDays; i++) {
    const ago = startDaysAgo - i;
    const date = new Date(todayStart.getTime() - ago * DAY_MS);
    t += dayDemand(sv, date.getMonth(), date.getDay(), ago);
  }
  return t;
}

function processInvoice(events: SimVariant[], ts: Date) {
  const staff = pickW([ravi, asha, owner], [0.42, 0.48, 0.1]);
  const daysAgo = Math.floor((todayStart.getTime() - new Date(ts.getFullYear(), ts.getMonth(), ts.getDate()).getTime()) / DAY_MS);
  const built: { sv: SimVariant; unit: SimUnit; count: number; baseQty: number; unitPrice: number; discount: number }[] = [];
  for (const sv of events) {
    let { unit, count } = genQty(sv);
    if (sv.stock < count * unit.factor - 1e-9) {
      count = Math.floor(sv.stock / unit.factor + 1e-9);
      if (count < 1) continue;
    }
    const unitPrice = r2(sv.price * unit.factor);
    const gross = r2(count * unitPrice);
    let pct = 0;
    if (hasFlag(sv.def.flags, 'discount') && staff.id === ravi.id && daysAgo <= 120 && rnd() < 0.7) pct = rand(10, 17);
    else if (rnd() < 0.1) pct = rand(1.5, 4.5);
    built.push({ sv, unit, count, baseQty: r3(count * unit.factor), unitPrice, discount: r2((gross * pct) / 100) });
  }
  if (!built.length) return;
  const rawGross = built.reduce((a, b) => a + r2(b.count * b.unitPrice), 0);
  const invDisc = rnd() < 0.05 ? r2(rawGross * rand(0.01, 0.025)) : 0;
  const calc = computeInvoice(
    built.map((b) => ({ qty: b.count, unitPrice: b.unitPrice, discount: b.discount, gstPercent: b.sv.p.gst })),
    invDisc,
  );
  const invoiceId = randomUUID();
  built.forEach((b, i) => {
    const l = calc.lines[i];
    const cogs = consume(b.sv, b.baseQty, ts, 'SALE', 'INVOICE', invoiceId, staff.id, null);
    itemRows.push({
      id: randomUUID(), invoiceId, variantId: b.sv.id, description: b.sv.label, unitName: b.unit.name, unitFactor: b.unit.factor,
      qty: b.count, baseQty: b.baseQty, unitPrice: b.unitPrice, grossAmount: l.gross, discount: l.discount,
      invoiceDiscountShare: l.invoiceDiscountShare, taxable: l.taxable, gstPercent: b.sv.p.gst, gstAmount: l.gstAmount,
      lineTotal: l.lineTotal, cogs: r2(cogs),
    });
  });
  const cust = CUSTOMERS[Math.floor(rnd() * CUSTOMERS.length)];
  invoiceRows.push({
    id: invoiceId, clientId: null, customerName: cust, customerPhone: null, subtotal: calc.subtotal,
    itemDiscountTotal: calc.itemDiscountTotal, invoiceDiscount: calc.invoiceDiscount, taxableTotal: calc.taxableTotal,
    gstTotal: calc.gstTotal, total: calc.total, createdById: staff.id, createdAt: ts,
  });
}

function simulate() {
  // calibrate typical sale size
  for (const sv of sims) {
    let s = 0;
    for (let i = 0; i < 300; i++) {
      const q = genQty(sv);
      s += q.count * q.unit.factor;
    }
    sv.avgPerSale = Math.max(0.5, s / 300);
  }

  // opening stock
  for (const sv of sims) {
    const qty = niceRound(sv.vel * seasonOf(sv.p, startDay.getMonth()) * 40, sv.p.baseUnit);
    purchase(sv, Math.max(qty, Math.ceil(sv.avgPerSale * 3)), new Date(startDay.getTime() + 6 * 3600000), 0);
  }

  for (let d = 0; d <= DAYS; d++) {
    const dayStart = new Date(startDay.getTime() + d * DAY_MS);
    const daysAgo = DAYS - d;
    const isToday = d === DAYS;
    const month = dayStart.getMonth();
    const dow = dayStart.getDay();
    const frac = isToday ? Math.max(0.2, Math.min(1, (now.getTime() - dayStart.getTime()) / (11 * 3600000))) : 1;

    // sales events
    const events: SimVariant[] = [];
    for (const sv of sims) {
      if (sv.deadDays && daysAgo < sv.deadDays) continue;
      const demand = dayDemand(sv, month, dow, daysAgo) * (0.75 + 0.5 * rnd()) * frac;
      const n = poisson(demand / sv.avgPerSale);
      for (let i = 0; i < n; i++) events.push(sv);
    }
    shuffle(events);
    // group into invoices of 1-4 distinct lines
    const invoices: SimVariant[][] = [];
    let cur: SimVariant[] = [];
    let target = 1 + Math.floor(rnd() * 4);
    for (const sv of events) {
      if (cur.includes(sv) || cur.length >= target) {
        invoices.push(cur);
        cur = [];
        target = 1 + Math.floor(Math.pow(rnd(), 1.4) * 4);
      }
      cur.push(sv);
    }
    if (cur.length) invoices.push(cur);
    // time stamps sorted so invoice numbers increase chronologically
    const stamps = invoices
      .map(() => {
        if (isToday) return new Date(dayStart.getTime() + rnd() * Math.max(60000, now.getTime() - dayStart.getTime() - 60000));
        return new Date(dayStart.getTime() + (9 + rnd() * 11.5) * 3600000);
      })
      .sort((a, b) => a.getTime() - b.getTime());
    invoices.forEach((inv, i) => processInvoice(inv, stamps[i]));

    // wastage / offcuts / breakage
    if (!isToday) {
      for (const sv of sims) {
        if (!sv.wastagePct || sv.stock <= 1) continue;
        if (rnd() < 0.6) {
          let q = (dayDemand(sv, month, dow, daysAgo) * sv.wastagePct) / 100 / 0.6 * (0.5 + rnd());
          q = sv.p.baseUnit === 'piece' ? Math.max(1, Math.round(q)) : r3(Math.max(0.3, q));
          if (q < sv.stock) {
            consume(sv, q, new Date(dayStart.getTime() + 20.75 * 3600000), 'DAMAGE', 'WASTAGE', null, ravi.id, sv.p.baseUnit === 'piece' ? 'Breakage / damaged in handling' : 'Off-cut / cutting wastage');
          }
        }
      }
    }

    // restocking at close of business (reorder point = ~14 days of demand)
    if (!isToday) {
      const tomorrowAgo = daysAgo - 1;
      for (const sv of sims) {
        const flags = sv.def.flags;
        const lowFlag = hasFlag(flags, 'low') || hasFlag(flags, 'critical') || hasFlag(flags, 'out');
        if (lowFlag && tomorrowAgo === 40) {
          // last top-up: just enough to run down to low / critical / zero stock around today
          const cover = hasFlag(flags, 'out') ? 26 : 35;
          const q = Math.ceil(Math.max(0, expectedDemand(sv, 40, cover) - sv.stock));
          if (q > 0) purchase(sv, niceRound(q, sv.p.baseUnit), new Date(dayStart.getTime() + 21.5 * 3600000), d);
          continue;
        }
        const blockLow = lowFlag && tomorrowAgo < 40;
        const blockDead = sv.deadDays > 0 && tomorrowAgo < sv.deadDays + 12;
        if (blockLow || blockDead) continue;
        const effVel = sv.vel * seasonOf(sv.p, month) * (hasFlag(flags, 'slow') && tomorrowAgo < 100 ? 0.04 : 1);
        const rop = Math.max(effVel * 14, sv.avgPerSale * 2);
        if (sv.stock <= rop) {
          let q = niceRound(effVel * 40 * (sv.deadDays ? 1.8 : 1), sv.p.baseUnit);
          q = Math.max(q, Math.ceil(sv.avgPerSale * 3));
          purchase(sv, q, new Date(dayStart.getTime() + 21.5 * 3600000), d);
        }
      }
    }
  }
}

/* ------------------------------ finalisation ------------------------------- */
function finalise() {
  const month = now.getMonth();
  const lastNight = new Date(todayStart.getTime() - 2 * 3600000);
  const out: SimVariant[] = [];

  for (const sv of sims) {
    const f = sv.def.flags;
    if (hasFlag(f, 'out')) {
      if (sv.stock > 0) consume(sv, sv.stock, lastNight, 'DAMAGE', 'ADJUSTMENT', null, owner.id, 'Stock count adjustment');
      out.push(sv);
    } else if (hasFlag(f, 'low') || hasFlag(f, 'critical')) {
      if (sv.stock < sv.vel * 2) {
        const q = Math.max(Math.ceil(sv.avgPerSale), niceRound(sv.vel * rand(3, 5), sv.p.baseUnit));
        purchase(sv, q, lastNight, DAYS - 1);
      }
    }
  }

  const thresholds = new Map<string, { min: number; crit: number }>();
  for (const sv of sims) {
    const f = sv.def.flags;
    const S = r3(sv.fifo.reduce((a, b) => a + b.qtyRemaining, 0));
    let min: number;
    let crit: number;
    if (hasFlag(f, 'out')) {
      min = Math.max(20, niceRound(sv.vel * 10, sv.p.baseUnit));
      crit = Math.max(8, niceRound(sv.vel * 4, sv.p.baseUnit));
    } else if (hasFlag(f, 'low')) {
      crit = Math.max(1, Math.floor(S * 0.5));
      min = Math.ceil(S * 1.35) + 1;
    } else if (hasFlag(f, 'critical')) {
      crit = Math.ceil(S * 1.4) + 1;
      min = crit * 3;
    } else {
      const eff = Math.max(sv.vel * Math.max(0.35, seasonOf(sv.p, month)), 0.5) * (sv.deadDays ? 0.5 : 1);
      min = Math.max(2, niceRound(eff * 8, sv.p.baseUnit));
      crit = Math.max(1, niceRound(eff * 3, sv.p.baseUnit));
      if (S <= min) min = Math.max(1, Math.floor(S * 0.6)); // keep non-flagged items healthy
      if (crit >= min) crit = Math.max(0, Math.floor(min / 2));
    }
    thresholds.set(sv.id, { min, crit });
  }
  return thresholds;
}

/* --------------------------------- inserts --------------------------------- */


/** Runs the whole 12-month simulation in memory and returns the rows to insert. */
export function runSimulation() {
  buildVariants();
  simulate();
  const thresholds = finalise();
  return { userRows, merchantIds, MERCHANTS, PRODUCTS, sims, thresholds, batchRows, invoiceRows, itemRows, ledgerRows, startDay };
}
