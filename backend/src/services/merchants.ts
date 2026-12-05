import { Batch, Merchant } from '../models';
import { clamp, DAY, groupBy } from '../lib/util';
import { r2, r4 } from '../lib/invoiceMath';

export interface MerchantStat {
  merchantId: string; name: string; paymentTerms: string; leadTimeDays: number; onTimeRate: number; batchCount: number; totalQty: number;
  avgPrice: number; latestPrice: number; latestPurchasedAt: Date; latestVsAvgPct: number; volatilityPct: number;
  scores: { price: number; stability: number; delivery: number }; score: number; isBest: boolean;
}
export interface Comparison { variantId: string; marketAvg: number; marketLatest: number; merchants: MerchantStat[]; best: MerchantStat | null; savingsVsMarketPct: number }

/**
 * "Best Merchant" score, 0-100:
 *   50% price      – blend of the merchant's historical average and latest cost, relative to the cheapest vendor
 *   25% stability  – low price volatility (coefficient of variation) over the last 6 orders
 *   25% delivery   – short lead time + on-time delivery rate
 * Only active merchants who supplied the item in the last 12 months can be "best".
 */
export async function compareStats(variantIds?: string[]): Promise<Map<string, Comparison>> {
  const [batches, merchants] = await Promise.all([
    Batch.find(variantIds ? { variant: { $in: variantIds } } : {}).select('variant merchant unitCost qtyReceived receivedAt').sort({ receivedAt: 1 }).lean(),
    Merchant.find().lean(),
  ]);
  const mById = new Map(merchants.map((m) => [String(m._id), m]));
  const cutoff = Date.now() - 365 * DAY;
  const out = new Map<string, Comparison>();

  for (const [variantId, vb] of groupBy(batches, (b) => String(b.variant))) {
    const totalQty = vb.reduce((a, b) => a + b.qtyReceived, 0);
    const marketAvg = totalQty > 0 ? vb.reduce((a, b) => a + b.unitCost * b.qtyReceived, 0) / totalQty : vb[vb.length - 1].unitCost;

    const raw = [...groupBy(vb, (b) => String(b.merchant))].map(([mid, bs]) => {
      const m = mById.get(mid);
      const qty = bs.reduce((a, b) => a + b.qtyReceived, 0);
      const avg = qty > 0 ? bs.reduce((a, b) => a + b.unitCost * b.qtyReceived, 0) / qty : bs[bs.length - 1].unitCost;
      const last = bs[bs.length - 1];
      const recent = bs.slice(-6).map((b) => b.unitCost);
      let cv = 0.05; // neutral assumption with a single data point
      if (recent.length >= 2) {
        const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
        const sd = Math.sqrt(recent.reduce((a, b) => a + (b - mean) ** 2, 0) / recent.length);
        cv = mean > 0 ? sd / mean : 0;
      }
      return { mid, m, avg, last, cv, qty, n: bs.length };
    }).filter((x) => x.m);

    const eligible = raw.filter((x) => x.m!.active && x.last.receivedAt.getTime() >= cutoff);
    const pool = eligible.length ? eligible : raw;
    const blend = (x: (typeof raw)[number]) => 0.5 * x.avg + 0.5 * x.last.unitCost;
    const minBlend = Math.min(...pool.map(blend));

    const merchantsOut: MerchantStat[] = raw.map((x) => {
      const price = minBlend > 0 ? clamp(1 - (blend(x) / minBlend - 1) * 5) : 0;
      const stability = clamp(1 - x.cv / 0.1);
      const delivery = 0.5 * clamp(1 - (x.m!.leadTimeDays - 1) / 12) + 0.5 * (x.m!.onTimeRate / 100);
      return {
        merchantId: x.mid, name: x.m!.name, paymentTerms: x.m!.paymentTerms, leadTimeDays: x.m!.leadTimeDays, onTimeRate: x.m!.onTimeRate,
        batchCount: x.n, totalQty: r2(x.qty), avgPrice: r4(x.avg), latestPrice: r4(x.last.unitCost), latestPurchasedAt: x.last.receivedAt,
        latestVsAvgPct: x.avg > 0 ? r2(((x.last.unitCost - x.avg) / x.avg) * 100) : 0, volatilityPct: r2(x.cv * 100),
        scores: { price: r2(price), stability: r2(stability), delivery: r2(delivery) },
        score: Math.round((0.5 * price + 0.25 * stability + 0.25 * delivery) * 1000) / 10, isBest: false,
      };
    });
    merchantsOut.sort((a, b) => b.score - a.score);
    const best = merchantsOut.find((m) => pool.some((p) => p.mid === m.merchantId)) ?? null;
    if (best) best.isBest = true;
    const marketLatest = merchantsOut.reduce((a, m) => a + m.latestPrice, 0) / (merchantsOut.length || 1);
    out.set(variantId, {
      variantId, marketAvg: r4(marketAvg), marketLatest: r4(marketLatest), merchants: merchantsOut, best,
      savingsVsMarketPct: best && marketAvg > 0 ? r2(((marketAvg - best.latestPrice) / marketAvg) * 100) : 0,
    });
  }
  return out;
}

/** monthly average purchase price per merchant for the last 12 months (for the price-trend chart) */
export async function priceTrend(variantId: string) {
  const since = new Date(); since.setMonth(since.getMonth() - 11, 1); since.setHours(0, 0, 0, 0);
  const [batches, merchants] = await Promise.all([
    Batch.find({ variant: variantId, receivedAt: { $gte: since } }).sort({ receivedAt: 1 }).lean(),
    Merchant.find().lean(),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(since.getFullYear(), since.getMonth() + i, 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en-US', { month: 'short' }) };
  });
  const series = [...groupBy(batches, (b) => String(b.merchant))].map(([mid, bs]) => {
    const byMonth = groupBy(bs, (b) => `${b.receivedAt.getFullYear()}-${b.receivedAt.getMonth()}`);
    let prev: number | null = null;
    const values = months.map((m) => {
      const arr = byMonth.get(m.key);
      if (arr) prev = r2(arr.reduce((a, b) => a + b.unitCost, 0) / arr.length);
      return prev; // carry the last known price forward so lines stay continuous
    });
    return { merchantId: mid, name: merchants.find((m) => String(m._id) === mid)?.name ?? 'Merchant', values };
  });
  return { months, series };
}
