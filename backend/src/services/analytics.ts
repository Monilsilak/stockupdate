import { Batch, Invoice, Ledger, Setting, User } from '../models';
import { r2, r3 } from '../lib/invoiceMath';
import { DAY, daysAgo, groupBy, startOfDay, startOfMonth, sum } from '../lib/util';
import { costSnapshot, loadVariants, stockWarnings, VariantDto } from './inventory';
import { numberLabel } from './billing';

export async function getMarginThreshold() {
  const s = await Setting.findById('marginThreshold').lean();
  return s ? Number(s.value) : 12;
}

/** every sold line item in the window, flattened */
async function salesLines(since: Date) {
  const invs = await Invoice.find({ createdAt: { $gte: since } }).select('createdAt createdBy total items').lean();
  const lines: { at: Date; staff: string; variant: string; taxable: number; cogs: number; disc: number; gross: number; baseQty: number }[] = [];
  for (const inv of invs) {
    for (const i of inv.items) {
      lines.push({
        at: inv.createdAt, staff: String(inv.createdBy), variant: String(i.variant), taxable: i.taxable, cogs: i.cogs,
        disc: i.discount + i.invoiceDiscountShare, gross: i.grossAmount, baseQty: i.baseQty,
      });
    }
  }
  return { invs, lines };
}
async function wastageRows(since: Date) {
  // Stock-count write-offs (refType ADJUSTMENT) are bookkeeping corrections, not operational wastage → excluded from leakage maths
  return Ledger.find({ type: 'DAMAGE', refType: { $ne: 'ADJUSTMENT' }, createdAt: { $gte: since } }).select('variant qtyChange unitCost createdAt').lean();
}

/* ------------------------------------------------------------------ margins */
export async function marginAnalysis(days = 90, thresholdOverride?: number) {
  const threshold = thresholdOverride ?? (await getMarginThreshold());
  const since = daysAgo(days);
  const [{ lines }, waste, variants, batches, users] = await Promise.all([
    salesLines(since), wastageRows(since), loadVariants({ owner: true, includeInactive: true }),
    Batch.find({ receivedAt: { $gte: daysAgo(365) } }).select('variant unitCost qtyReceived receivedAt').sort({ receivedAt: 1 }).lean(),
    User.find().select('name').lean(),
  ]);
  const uName = new Map(users.map((u) => [String(u._id), u.name]));
  const linesBy = groupBy(lines, (l) => l.variant);
  const wasteBy = new Map<string, number>();
  for (const w of waste) wasteBy.set(String(w.variant), (wasteBy.get(String(w.variant)) ?? 0) + Math.abs(w.qtyChange) * w.unitCost);
  const batchBy = groupBy(batches, (b) => String(b.variant));

  const leaks = [];
  for (const v of variants) {
    const ls = linesBy.get(v.id);
    if (!ls?.length) continue;
    const revenue = sum(ls, (l) => l.taxable);
    const cogs = sum(ls, (l) => l.cogs);
    const discounts = sum(ls, (l) => l.disc);
    const wastageCost = wasteBy.get(v.id) ?? 0;
    const netProfit = revenue - cogs - wastageCost;
    const netMarginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;
    const qty = sum(ls, (l) => l.baseQty);

    const bs = batchBy.get(v.id) ?? [];
    const recent = bs.filter((b) => b.receivedAt.getTime() >= Date.now() - 45 * DAY);
    const latestPool = recent.length ? recent : bs.slice(-1);
    const latestCost = latestPool.length ? sum(latestPool, (b) => b.unitCost * b.qtyReceived) / sum(latestPool, (b) => b.qtyReceived) : (v.lastCost ?? 0);
    const old = bs.filter((b) => b.receivedAt.getTime() <= Date.now() - 150 * DAY);
    const basePool = old.length ? old : bs.slice(0, 2);
    const baseline = basePool.length ? sum(basePool, (b) => b.unitCost) / basePool.length : latestCost;
    const costHikePct = baseline > 0 ? ((latestCost - baseline) / baseline) * 100 : 0;
    const priceStale = !v.priceUpdatedAt || new Date(v.priceUpdatedAt).getTime() < Date.now() - 45 * DAY;

    const discountPct = revenue + discounts > 0 ? (discounts / (revenue + discounts)) * 100 : 0;
    const wastagePct = revenue > 0 ? (wastageCost / revenue) * 100 : 0;
    const reasons: ('DISCOUNTING' | 'COST_HIKE' | 'WASTAGE' | 'LOW_MARKUP')[] = [];
    if (discountPct >= 6) reasons.push('DISCOUNTING');
    if (costHikePct >= 10 && priceStale) reasons.push('COST_HIKE');
    if (wastagePct >= 3) reasons.push('WASTAGE');
    const flagged = revenue > 0 && netMarginPct < threshold;
    if (flagged && !reasons.length) reasons.push('LOW_MARKUP');

    let topDiscounter: { name: string; pct: number } | null = null;
    for (const [sid, arr] of groupBy(ls, (l) => l.staff)) {
      const d = sum(arr, (l) => l.disc), g = sum(arr, (l) => l.gross);
      const pct = g > 0 ? (d / g) * 100 : 0;
      if (pct >= 6 && (!topDiscounter || pct > topDiscounter.pct)) topDiscounter = { name: uName.get(sid) ?? 'Staff', pct: r2(pct) };
    }
    const costHikeLeak = reasons.includes('COST_HIKE') ? Math.max(0, latestCost - baseline) * qty : 0;
    leaks.push({
      variantId: v.id, sku: v.sku, label: v.label, category: v.category, revenue: r2(revenue), cogs: r2(cogs), discounts: r2(discounts),
      wastageCost: r2(wastageCost), netProfit: r2(netProfit), netMarginPct: r2(netMarginPct),
      replacementMarginPct: v.sellingPrice > 0 ? r2(((v.sellingPrice - latestCost) / v.sellingPrice) * 100) : 0,
      discountPct: r2(discountPct), wastagePct: r2(wastagePct), costHikePct: r2(costHikePct), sellingPrice: v.sellingPrice, latestCost: r2(latestCost * 100) / 100,
      suggestedPrice: r2(latestCost / (1 - (threshold + 10) / 100)), priceLastReviewedAt: v.priceUpdatedAt ?? null, reasons, topDiscounter,
      leakage: { discounts: r2(discounts), wastage: r2(wastageCost), costHike: r2(costHikeLeak) },
      severity: (netMarginPct < threshold / 2 ? 'HIGH' : 'WARNING') as 'HIGH' | 'WARNING', flagged,
    });
  }

  const categories = [...groupBy(leaks, (l) => l.category)].map(([category, arr]) => {
    const revenue = sum(arr, (l) => l.revenue), netProfit = sum(arr, (l) => l.netProfit);
    return {
      category, revenue: r2(revenue), cogs: r2(sum(arr, (l) => l.cogs)), discounts: r2(sum(arr, (l) => l.discounts)),
      wastage: r2(sum(arr, (l) => l.wastageCost)), netProfit: r2(netProfit), netMarginPct: revenue > 0 ? r2((netProfit / revenue) * 100) : 0,
    };
  }).sort((a, b) => b.revenue - a.revenue);
  const alerts = leaks.filter((l) => l.flagged).sort((a, b) => sum([b.leakage.discounts, b.leakage.wastage, b.leakage.costHike], (x) => x) - sum([a.leakage.discounts, a.leakage.wastage, a.leakage.costHike], (x) => x));
  const revenue = sum(leaks, (l) => l.revenue), netProfit = sum(leaks, (l) => l.netProfit);
  return {
    days, threshold,
    summary: {
      revenue: r2(revenue), cogs: r2(sum(leaks, (l) => l.cogs)), discounts: r2(sum(leaks, (l) => l.discounts)), wastage: r2(sum(leaks, (l) => l.wastageCost)),
      netProfit: r2(netProfit), netMarginPct: revenue > 0 ? r2((netProfit / revenue) * 100) : 0, alertCount: alerts.length,
      leakageValue: r2(sum(alerts, (l) => l.leakage.discounts + l.leakage.wastage + l.leakage.costHike)),
    },
    categories, variants: leaks.sort((a, b) => a.netMarginPct - b.netMarginPct), alerts,
  };
}

/* ----------------------------------------------------------------- seasonal */
export async function seasonalDemand() {
  const first = new Date(); first.setMonth(first.getMonth() - 11, 1); first.setHours(0, 0, 0, 0);
  const [{ lines }, variants] = await Promise.all([salesLines(first), loadVariants({ owner: false, includeInactive: true })]);
  const catOf = new Map(variants.map((v) => [v.id, v.category]));
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(first.getFullYear(), first.getMonth() + i, 1);
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en-US', { month: 'short' }), year: d.getFullYear() };
  });
  const idx = new Map(months.map((m, i) => [m.key, i]));
  const byCat = new Map<string, number[]>();
  for (const l of lines) {
    const c = catOf.get(l.variant) ?? 'Other';
    const i = idx.get(`${l.at.getFullYear()}-${l.at.getMonth()}`);
    if (i === undefined) continue;
    if (!byCat.has(c)) byCat.set(c, Array(12).fill(0));
    byCat.get(c)![i] += l.taxable;
  }
  const categories = [...byCat].map(([category, monthly]) => {
    const total = sum(monthly, (x) => x), avg = total / 12 || 1;
    const index = monthly.map((m) => r2(m / avg));
    const hi = index.indexOf(Math.max(...index)), lo = index.indexOf(Math.min(...index));
    return { category, monthly: monthly.map(r2), total: r2(total), peakMonth: months[hi].label, peakIndex: index[hi], offPeakMonth: months[lo].label, offPeakIndex: index[lo], index };
  }).sort((a, b) => b.total - a.total);
  const totalMonthly = months.map((_, i) => r2(sum(categories, (c) => c.monthly[i])));
  const quarters = [0, 3, 6, 9].map((s) => ({
    label: `${months[s].label}–${months[s + 2].label}`, revenue: r2(sum(totalMonthly.slice(s, s + 3), (x) => x)),
    byCategory: categories.map((c) => ({ category: c.category, revenue: r2(sum(c.monthly.slice(s, s + 3), (x) => x)) })),
  }));
  return { months, categories, totalMonthly, quarters };
}

/* --------------------------------------------------------------- dead stock */
export async function deadStock() {
  const [variants, cost, sales] = await Promise.all([
    loadVariants({ owner: true }), costSnapshot(),
    Ledger.find({ type: 'SALE' }).select('variant qtyChange createdAt').lean(),
  ]);
  const last = new Map<string, number>(), sold90 = new Map<string, number>();
  const since90 = Date.now() - 90 * DAY;
  for (const s of sales) {
    const k = String(s.variant), t = s.createdAt.getTime();
    if (t > (last.get(k) ?? 0)) last.set(k, t);
    if (t >= since90) sold90.set(k, (sold90.get(k) ?? 0) + Math.abs(s.qtyChange));
  }
  const rows = variants.filter((v) => v.stock > 0).map((v: VariantDto) => {
    const lastAt = last.get(v.id);
    const idleDays = lastAt ? Math.floor((Date.now() - lastAt) / DAY) : 999;
    const locked = cost.get(v.id)?.stockValue ?? 0;
    const s90 = sold90.get(v.id) ?? 0;
    return {
      variantId: v.id, sku: v.sku, label: v.label, category: v.category, baseUnit: v.baseUnit, stock: v.stock, lockedCapital: r2(locked), idleDays,
      lastSaleAt: lastAt ? new Date(lastAt).toISOString() : null, sold90: r3(s90), bucket: idleDays >= 90 ? 90 : idleDays >= 60 ? 60 : idleDays >= 30 ? 30 : 0,
    };
  });
  const tot = (min: number) => { const a = rows.filter((r) => r.idleDays >= min); return { count: a.length, lockedCapital: r2(sum(a, (r) => r.lockedCapital)) }; };
  const slow = rows.filter((r) => r.bucket === 0 && r.sold90 < r.stock * 0.25);
  return {
    totals: { d30: tot(30), d60: tot(60), d90: tot(90) },
    slowMovers: { count: slow.length, lockedCapital: r2(sum(slow, (r) => r.lockedCapital)) },
    items: rows.filter((r) => r.bucket > 0).sort((a, b) => b.lockedCapital - a.lockedCapital),
  };
}

/* ---------------------------------------------------------------- dashboard */
export async function dashboard() {
  const today = startOfDay(), month = startOfMonth();
  const trendFrom = new Date(today.getTime() - 13 * DAY);
  const since = new Date(Math.min(month.getTime(), trendFrom.getTime(), daysAgo(30).getTime()));
  const [{ invs, lines }, waste, variants, margins, dead, warnings, recent, users] = await Promise.all([
    salesLines(since), wastageRows(month), loadVariants({ owner: true }), marginAnalysis(90), deadStock(), stockWarnings(true),
    Invoice.find().sort({ createdAt: -1 }).limit(6).select('number customerName total createdAt createdBy items').lean(), User.find().select('name').lean(),
  ]);
  const uName = new Map(users.map((u) => [String(u._id), u.name]));
  const mtdInv = invs.filter((i) => i.createdAt >= month), todayInv = invs.filter((i) => i.createdAt >= today);
  const mtdLines = lines.filter((l) => l.at >= month);
  const mtdTaxable = sum(mtdLines, (l) => l.taxable);
  const mtdProfit = mtdTaxable - sum(mtdLines, (l) => l.cogs) - sum(waste, (w) => Math.abs(w.qtyChange) * w.unitCost);

  const trend = Array.from({ length: 14 }, (_, i) => {
    const d0 = new Date(trendFrom.getTime() + i * DAY), d1 = new Date(d0.getTime() + DAY);
    const dl = lines.filter((l) => l.at >= d0 && l.at < d1);
    return {
      date: d0.toISOString().slice(0, 10), label: d0.toLocaleString('en-US', { day: 'numeric', month: 'short' }),
      sales: r2(sum(invs.filter((v) => v.createdAt >= d0 && v.createdAt < d1), (v) => v.total)), profit: r2(sum(dl, (l) => l.taxable - l.cogs)),
    };
  });
  const rev30 = new Map<string, number>();
  for (const l of lines.filter((l) => l.at >= daysAgo(30))) rev30.set(l.variant, (rev30.get(l.variant) ?? 0) + l.taxable);
  const label = new Map(variants.map((v) => [v.id, v.label]));
  return {
    kpis: {
      todaySales: r2(sum(todayInv, (i) => i.total)), todayInvoices: todayInv.length, mtdSales: r2(sum(mtdInv, (i) => i.total)), mtdProfit: r2(mtdProfit),
      mtdMarginPct: mtdTaxable > 0 ? r2((mtdProfit / mtdTaxable) * 100) : 0, inventoryValue: r2(sum(variants, (v) => v.stockValue ?? 0)),
      criticalCount: warnings.counts.critical, lowCount: warnings.counts.low, leakageAlerts: margins.alerts.length, netMargin90: margins.summary.netMarginPct,
      deadStockLocked: dead.totals.d30.lockedCapital, deadStockLocked90: dead.totals.d90.lockedCapital,
    },
    trend,
    reorderActions: [...warnings.critical, ...warnings.low].slice(0, 6),
    topSellers: [...rev30].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, revenue]) => ({ variantId: id, label: label.get(id) ?? id, revenue: r2(revenue) })),
    leakageTop: margins.alerts.slice(0, 4),
    recentInvoices: recent.map((i) => ({ id: String(i._id), numberLabel: numberLabel(i.number), customerName: i.customerName ?? null, total: i.total, createdAt: i.createdAt, createdBy: uName.get(String(i.createdBy)) ?? '—', itemCount: i.items.length })),
  };
}
