export type Role = 'OWNER' | 'STAFF';
export interface User { id: string; name: string; email: string; role: Role }
export type Status = 'HEALTHY' | 'LOW' | 'CRITICAL';
export interface Unit { name: string; factor: number }
export interface Variant {
  id: string; productId: string; productName: string; category: string; baseUnit: string; gstPercent: number; sku: string; barcode: string | null;
  attributes: Record<string, string>; label: string; sellingPrice: number; stock: number; minStockThreshold: number; criticalThreshold: number;
  status: Status; active: boolean; units: Unit[]; velocity30: number; lastCost?: number; avgCost?: number; stockValue?: number; marginPct?: number; priceUpdatedAt?: string;
}
export interface MerchantStat {
  merchantId: string; name: string; paymentTerms: string; leadTimeDays: number; onTimeRate: number; batchCount: number; totalQty: number;
  avgPrice: number; latestPrice: number; latestPurchasedAt: string; latestVsAvgPct: number; volatilityPct: number; score: number; isBest: boolean;
  scores: { price: number; stability: number; delivery: number }; savingsVsMarketPct?: number; marketAvg?: number;
}
export interface Warning extends Variant { dailyVelocity: number; daysOfCover: number | null; suggestedReorderQty: number; bestMerchant: MerchantStat | null; estimatedCost?: number }
export interface Comparison { variantId: string; label: string; sku: string; category: string; baseUnit: string; marketAvg: number; marketLatest: number; merchants: MerchantStat[]; best: MerchantStat | null; savingsVsMarketPct: number }
export interface Merchant { id: string; name: string; contactName: string | null; phone: string | null; paymentTerms: string; leadTimeDays: number; onTimeRate: number; active: boolean; batchCount?: number; lastPurchaseAt?: string | null }
export interface InvoiceItem { id: string; variantId: string; description: string; unitName: string; qty: number; unitPrice: number; grossAmount: number; discount: number; taxable: number; gstPercent: number; gstAmount: number; lineTotal: number; cogs?: number }
export interface Invoice {
  id: string; number: number | null; numberLabel: string; customerName: string | null; customerPhone: string | null; subtotal: number; itemDiscountTotal: number;
  invoiceDiscount: number; taxableTotal: number; gstTotal: number; total: number; createdAt: string; createdBy: string; items: InvoiceItem[]; pending?: boolean;
}
export interface MarginRow {
  variantId: string; sku: string; label: string; category: string; revenue: number; cogs: number; discounts: number; wastageCost: number; netProfit: number; netMarginPct: number;
  replacementMarginPct: number; discountPct: number; wastagePct: number; costHikePct: number; sellingPrice?: number; latestCost?: number; suggestedPrice?: number;
  reasons?: string[]; severity?: 'HIGH' | 'MEDIUM' | 'LOW'; flagged?: boolean; topDiscounter?: string | null; leakage?: { discounts: number; wastage: number; costHike: number };
}
export interface Margins {
  days: number; threshold: number;
  summary: { revenue: number; cogs: number; discounts: number; wastage: number; netProfit: number; netMarginPct: number; alertCount: number; leakageValue: number };
  categories: { category: string; revenue: number; cogs: number; discounts: number; wastage: number; netProfit: number; netMarginPct: number }[];
  variants: MarginRow[]; alerts: MarginRow[];
}
export interface Dashboard {
  kpis: { todaySales: number; todayInvoices: number; mtdSales: number; mtdProfit: number; mtdMarginPct: number; inventoryValue: number; criticalCount: number; lowCount: number; leakageAlerts: number; netMargin90: number; deadStockLocked: number; deadStockLocked90: number };
  trend: { date: string; label: string; sales: number; profit: number }[];
  reorderActions: Warning[]; topSellers: { variantId: string; label: string; revenue: number }[]; leakageTop: MarginRow[];
  recentInvoices: { id: string; numberLabel: string; customerName: string | null; total: number; createdAt: string; createdBy: string; itemCount: number }[];
}
export interface Seasonal {
  months: { key: string; label: string; year: number }[];
  categories: { category: string; monthly: number[]; total: number; peakMonth: string; peakIndex: number; offPeakMonth: string; offPeakIndex: number; index: number[] }[];
  totalMonthly: number[]; quarters: { label: string; revenue: number; byCategory: { category: string; revenue: number }[] }[];
}
export interface DeadStock {
  totals: Record<'d30' | 'd60' | 'd90', { count: number; lockedCapital: number }>; slowMovers: { count: number; lockedCapital: number };
  items: { variantId: string; sku: string; label: string; category: string; baseUnit: string; stock: number; lockedCapital: number; idleDays: number; lastSaleAt: string | null; sold90: number; bucket: number }[];
}
export interface TeamUser { id: string; name: string; email: string; role: Role; active: boolean; createdAt: string }
