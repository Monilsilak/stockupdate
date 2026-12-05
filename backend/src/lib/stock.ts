export type StockStatus = 'HEALTHY' | 'LOW' | 'CRITICAL';

/**
 * Multi-tier warning:
 *  HEALTHY  stock above min threshold
 *  LOW      stock <= min threshold
 *  CRITICAL stock <= critical threshold, or zero (out of stock)
 */
export function stockStatus(stock: number, min: number, critical: number): StockStatus {
  if (stock <= 0 || stock <= critical) return 'CRITICAL';
  if (stock <= min) return 'LOW';
  return 'HEALTHY';
}
export const statusRank: Record<StockStatus, number> = { HEALTHY: 0, LOW: 1, CRITICAL: 2 };
