import { Batch, IVariant, Ledger, Product, Variant, IProduct } from '../models';
import { stockStatus, StockStatus, statusRank } from '../lib/stock';
import { r2, r3 } from '../lib/invoiceMath';
import { daysAgo, groupBy } from '../lib/util';
import { compareStats } from './merchants';

export interface VariantDto {
  id: string; productId: string; productName: string; category: string; baseUnit: string; gstPercent: number; sku: string;
  barcode: string | null; attributes: Record<string, string>; label: string; sellingPrice: number; stock: number;
  minStockThreshold: number; criticalThreshold: number; status: StockStatus; active: boolean; units: { name: string; factor: number }[];
  velocity30: number;
  lastCost?: number; avgCost?: number; stockValue?: number; marginPct?: number; priceUpdatedAt?: Date;
}

type V = IVariant & { _id: unknown };
export const labelOf = (productName: string, attrs: Record<string, string> | undefined) => {
  const vals = Object.values(attrs ?? {});
  return vals.length ? `${productName} ${vals.join(' · ')}` : productName;
};
export const unitsOf = (p: Pick<IProduct, 'baseUnit' | 'units'>) => [{ name: p.baseUnit, factor: 1 }, ...p.units.map((u) => ({ name: u.name, factor: u.factor }))];

/** base units sold per variant in the last N days */
export async function salesVelocity(days = 30): Promise<Map<string, number>> {
  const rows = await Ledger.find({ type: 'SALE', createdAt: { $gte: daysAgo(days) } }).select('variant qtyChange').lean();
  const m = new Map<string, number>();
  for (const r of rows) m.set(String(r.variant), (m.get(String(r.variant)) ?? 0) + Math.abs(r.qtyChange));
  return m;
}

/** per-variant latest cost, average remaining cost and value of stock on hand (owner only) */
export async function costSnapshot() {
  const batches = await Batch.find().select('variant unitCost qtyRemaining receivedAt').sort({ receivedAt: 1 }).lean();
  const snap = new Map<string, { lastCost: number; avgCost: number; stockValue: number }>();
  for (const [vid, bs] of groupBy(batches, (b) => String(b.variant))) {
    const rem = bs.filter((b) => b.qtyRemaining > 1e-6);
    const qty = rem.reduce((a, b) => a + b.qtyRemaining, 0);
    const value = rem.reduce((a, b) => a + b.qtyRemaining * b.unitCost, 0);
    const last = bs[bs.length - 1].unitCost;
    snap.set(vid, { lastCost: last, avgCost: qty > 0 ? value / qty : last, stockValue: value });
  }
  return snap;
}

export async function loadVariants(opts: { owner: boolean; ids?: string[]; includeInactive?: boolean } = { owner: false }): Promise<VariantDto[]> {
  const filter: Record<string, unknown> = {};
  if (opts.ids) filter._id = { $in: opts.ids };
  if (!opts.includeInactive) filter.active = true;
  const variants = (await Variant.find(filter).sort({ sku: 1 }).lean()) as V[];
  const products = await Product.find({ _id: { $in: [...new Set(variants.map((v) => String(v.product)))] } }).lean();
  const pById = new Map(products.map((p) => [String(p._id), p]));
  const [vel, cost] = await Promise.all([salesVelocity(30), opts.owner ? costSnapshot() : Promise.resolve(null)]);

  return variants.map((v) => {
    const p = pById.get(String(v.product))!;
    const c = cost?.get(String(v._id));
    const dto: VariantDto = {
      id: String(v._id), productId: String(p._id), productName: p.name, category: p.category, baseUnit: p.baseUnit, gstPercent: p.gstPercent,
      sku: v.sku, barcode: v.barcode ?? null, attributes: v.attributes ?? {}, label: labelOf(p.name, v.attributes), sellingPrice: v.sellingPrice,
      stock: r3(v.stock), minStockThreshold: v.minStockThreshold, criticalThreshold: v.criticalThreshold,
      status: stockStatus(v.stock, v.minStockThreshold, v.criticalThreshold), active: v.active, units: unitsOf(p), velocity30: r3(vel.get(String(v._id)) ?? 0),
    };
    if (opts.owner) {
      dto.lastCost = c ? r2(c.lastCost * 100) / 100 : 0;
      dto.avgCost = c ? r2(c.avgCost) : 0;
      dto.stockValue = c ? r2(c.stockValue) : 0;
      dto.marginPct = c && v.sellingPrice > 0 ? r2(((v.sellingPrice - c.lastCost) / v.sellingPrice) * 100) : 0;
      dto.priceUpdatedAt = v.priceUpdatedAt;
    }
    return dto;
  });
}
export async function getVariantDto(id: string, owner: boolean) {
  const [v] = await loadVariants({ owner, ids: [id], includeInactive: true });
  return v ?? null;
}

export interface Warning extends VariantDto {
  dailyVelocity: number; daysOfCover: number | null; suggestedReorderQty: number;
  bestMerchant?: unknown; estimatedCost?: number;
}

/** Low + critical items with a velocity-based reorder suggestion (+ Best Merchant for the owner) */
export async function stockWarnings(owner: boolean) {
  const all = await loadVariants({ owner });
  const hot = all.filter((v) => v.status !== 'HEALTHY');
  const cmp = owner ? await compareStats(hot.map((v) => v.id)) : null;

  const warnings: Warning[] = hot.map((v) => {
    const daily = v.velocity30 / 30;
    const c = cmp?.get(v.id);
    const best = c?.best ?? null;
    const lead = best?.leadTimeDays ?? 3;
    let need = Math.max(daily * (30 + lead) - v.stock, v.minStockThreshold * 2 - v.stock, 0);
    need = v.baseUnit === 'piece' ? Math.ceil(need) : Math.ceil(need * 10) / 10;
    const w: Warning = { ...v, dailyVelocity: r3(daily), daysOfCover: daily > 0 ? r2(v.stock / daily) : null, suggestedReorderQty: need };
    if (owner) {
      w.bestMerchant = best && c ? {
        merchantId: best.merchantId, name: best.name, score: best.score, latestPrice: best.latestPrice, avgPrice: best.avgPrice,
        leadTimeDays: best.leadTimeDays, paymentTerms: best.paymentTerms, savingsVsMarketPct: c.savingsVsMarketPct, marketAvg: c.marketAvg,
        latestVsAvgPct: best.latestVsAvgPct,
      } : null;
      w.estimatedCost = best ? r2(need * best.latestPrice) : undefined;
    }
    return w;
  });
  const order = (a: Warning, b: Warning) =>
    statusRank[b.status] - statusRank[a.status] || (a.daysOfCover ?? 1e9) - (b.daysOfCover ?? 1e9) || a.stock - b.stock;
  warnings.sort(order);
  return {
    critical: warnings.filter((w) => w.status === 'CRITICAL'),
    low: warnings.filter((w) => w.status === 'LOW'),
    counts: { critical: warnings.filter((w) => w.status === 'CRITICAL').length, low: warnings.filter((w) => w.status === 'LOW').length, total: all.length },
  };
}
