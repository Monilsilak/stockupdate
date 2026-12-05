const group = (intPart: string) => {
  // Indian digit grouping: 12,34,567
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
};

export function inr(n: number | null | undefined, decimals = 2): string {
  const v = Number(n ?? 0);
  const neg = v < 0;
  const [i, d] = Math.abs(v).toFixed(decimals).split('.');
  return `${neg ? '-' : ''}₹${group(i)}${d ? '.' + d : ''}`;
}

/** ₹1.2L / ₹3.4Cr / ₹12.5K for tight KPI cards */
export function inrCompact(n: number | null | undefined): string {
  const v = Math.abs(Number(n ?? 0));
  const sign = Number(n ?? 0) < 0 ? '-' : '';
  if (v >= 1e7) return `${sign}₹${(v / 1e7).toFixed(2)}Cr`;
  if (v >= 1e5) return `${sign}₹${(v / 1e5).toFixed(2)}L`;
  if (v >= 1e3) return `${sign}₹${(v / 1e3).toFixed(1)}K`;
  return `${sign}₹${v.toFixed(0)}`;
}

export function qtyFmt(n: number | null | undefined, maxDp = 2): string {
  const v = Number(n ?? 0);
  const s = Number.isInteger(v) ? String(v) : v.toFixed(maxDp).replace(/\.?0+$/, '');
  const [i, d] = s.split('.');
  return `${group(i.replace('-', ''))}${d ? '.' + d : ''}`.replace(/^/, v < 0 ? '-' : '');
}

export const pct = (n: number | null | undefined, dp = 1) => `${Number(n ?? 0).toFixed(dp)}%`;
export const signedPct = (n: number | null | undefined, dp = 1) => `${Number(n ?? 0) > 0 ? '+' : ''}${Number(n ?? 0).toFixed(dp)}%`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(iso: string | Date | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function fmtTime(iso: string | Date) {
  const d = new Date(iso);
  const h = d.getHours() % 12 || 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}
export const fmtDateTime = (iso: string | Date) => `${fmtDate(iso)}, ${fmtTime(iso)}`;

export function timeAgo(iso: string | Date | null | undefined) {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const d = Math.floor(s / 86400);
  return d < 60 ? `${d}d ago` : `${Math.floor(d / 30)}mo ago`;
}


