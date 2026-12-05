export const sum = <T>(arr: T[], f: (x: T) => number) => arr.reduce((a, x) => a + f(x), 0);
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
export const DAY = 86400000;
export const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
export const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const startOfMonth = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1);
export const groupBy = <T, K>(arr: T[], key: (x: T) => K) => {
  const m = new Map<K, T[]>();
  for (const x of arr) {
    const k = key(x);
    const a = m.get(k);
    if (a) a.push(x); else m.set(k, [x]);
  }
  return m;
};
