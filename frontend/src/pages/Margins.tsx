import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Empty, ErrorBox, Kpi, PageHeader, Spinner, chartColors } from '../components/ui';
import { get } from '../lib/api';
import { fmtDate, inr, inrCompact, pct, qtyFmt } from '../lib/format';
import type { DeadStock, Margins as M, Seasonal } from '../lib/types';

const reasonLabel: Record<string, string> = { DISCOUNTING: 'Over-discounting', COST_HIKE: 'Cost hike, price stale', WASTAGE: 'High wastage', LOW_MARKUP: 'Low markup' };
const tabs = ['Margin leakage', 'Seasonal trends', 'Dead stock'] as const;

function Leakage() {
  const [days, setDays] = useState(90);
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['margins', days], queryFn: () => get<M>(`/analytics/margins?days=${days}`) });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorBox error={error} retry={refetch} />;
  const s = data.summary;
  return (
    <>
      <div className="mb-3 flex gap-2">{[30, 90, 180].map((d) => <button key={d} className={d === days ? 'btn-primary !py-1.5' : 'btn-ghost !py-1.5'} onClick={() => setDays(d)}>{d} days</button>)}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Revenue" value={inrCompact(s.revenue)} /><Kpi label="Net profit" value={inrCompact(s.netProfit)} sub={`${pct(s.netMarginPct)} net margin`} tone="good" />
        <Kpi label="Leakage" value={inrCompact(s.leakageValue)} sub="discounts + wastage" tone="bad" /><Kpi label="Flagged products" value={String(s.alertCount)} sub={`below ${data.threshold}% margin`} tone={s.alertCount ? 'bad' : 'good'} />
      </div>
      <div className="card mt-4"><h2 className="mb-2 font-bold">Net margin by category</h2><div className="h-56"><ResponsiveContainer><BarChart data={data.categories}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="category" fontSize={11} /><YAxis fontSize={11} unit="%" width={44} /><Tooltip formatter={(v: number) => pct(v)} /><Bar dataKey="netMarginPct" name="Net margin" fill="#6366F1" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {data.alerts.length === 0 && <Empty title="No leakage detected" />}
        {data.alerts.map((a) => (
          <div key={a.variantId} className="card border-l-4 border-l-danger">
            <div className="flex items-start justify-between"><div><div className="font-bold">{a.label}</div><div className="text-xs text-slate-500">{a.sku} · {a.category}</div></div><span className="chip bg-danger/15 text-rose-700 dark:text-rose-400">{pct(a.netMarginPct)} net</span></div>
            <div className="mt-2 flex flex-wrap gap-1.5">{a.reasons?.map((r) => <span key={r} className="chip bg-warn/20 text-amber-800 dark:text-amber-300">{reasonLabel[r] ?? r}</span>)}</div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><div className="text-slate-500">Discounts</div><b>{inr(a.leakage?.discounts ?? a.discounts, 0)}</b></div><div><div className="text-slate-500">Wastage</div><b>{inr(a.leakage?.wastage ?? a.wastageCost, 0)}</b></div><div><div className="text-slate-500">Cost hike</div><b>{pct(a.costHikePct)}</b></div></div>
            {a.suggestedPrice && <p className="mt-3 rounded-lg bg-slate-100 p-2 text-xs dark:bg-slate-800">Replacement margin is <b>{pct(a.replacementMarginPct)}</b>. Consider pricing at <b>{inr(a.suggestedPrice)}</b> per unit (now {inr(a.sellingPrice ?? 0)}).</p>}
          </div>))}
      </div>
    </>
  );
}

function Seasonal_() {
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['seasonal'], queryFn: () => get<Seasonal>('/analytics/seasonal') });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorBox error={error} retry={refetch} />;
  const rows = data.months.map((m, i) => ({ label: m.label, ...Object.fromEntries(data.categories.map((c) => [c.category, c.monthly[i]])) }));
  return (
    <>
      <div className="card"><h2 className="mb-2 font-bold">Monthly revenue by category</h2><div className="h-72"><ResponsiveContainer><LineChart data={rows}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={inrCompact} width={58} /><Tooltip formatter={(v: number) => inr(v, 0)} /><Legend />
        {data.categories.map((c, i) => <Line key={c.category} dataKey={c.category} stroke={chartColors[i % chartColors.length]} strokeWidth={2} dot={false} />)}</LineChart></ResponsiveContainer></div></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.categories.map((c) => (<div key={c.category} className="card"><div className="font-bold">{c.category}</div><div className="mt-1 text-sm">🔥 Peak <b>{c.peakMonth}</b> <span className="text-slate-500">({c.peakIndex.toFixed(2)}× avg)</span></div><div className="text-sm">❄️ Slowest <b>{c.offPeakMonth}</b> <span className="text-slate-500">({c.offPeakIndex.toFixed(2)}× avg)</span></div><div className="mt-1 text-xs text-slate-500">12-mo revenue {inrCompact(c.total)}</div></div>))}
      </div>
      <div className="card mt-4"><h2 className="mb-2 font-bold">Quarterly revenue</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{data.quarters.map((q) => <div key={q.label}><div className="text-xs text-slate-500">{q.label}</div><div className="text-lg font-bold">{inrCompact(q.revenue)}</div></div>)}</div></div>
    </>
  );
}

function Dead() {
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['dead'], queryFn: () => get<DeadStock>('/analytics/dead-stock') });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorBox error={error} retry={refetch} />;
  return (
    <>
      <div className="grid grid-cols-3 gap-3"><Kpi label="Idle 30d+" value={inrCompact(data.totals.d30.lockedCapital)} sub={`${data.totals.d30.count} items`} tone="warn" /><Kpi label="Idle 60d+" value={inrCompact(data.totals.d60.lockedCapital)} sub={`${data.totals.d60.count} items`} tone="warn" /><Kpi label="Idle 90d+" value={inrCompact(data.totals.d90.lockedCapital)} sub={`${data.totals.d90.count} items`} tone="bad" /></div>
      {!data.items.length ? <Empty title="No dead stock" /> : (
        <div className="card mt-4 overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">Item</th><th className="th text-right">In stock</th><th className="th text-right">Capital locked</th><th className="th text-right">Idle</th><th className="th">Last sale</th></tr></thead><tbody>
          {data.items.map((i) => <tr key={i.variantId} className="border-t border-slate-100 dark:border-slate-800"><td className="td"><div className="font-semibold">{i.label}</div><div className="text-xs text-slate-500">{i.category}</div></td><td className="td text-right">{qtyFmt(i.stock)} {i.baseUnit}</td><td className="td text-right font-bold">{inr(i.lockedCapital, 0)}</td><td className="td text-right"><span className={`chip ${i.bucket >= 90 ? 'bg-danger/15 text-rose-700' : 'bg-warn/20 text-amber-700'}`}>{i.idleDays}d</span></td><td className="td">{fmtDate(i.lastSaleAt)}</td></tr>)}
        </tbody></table></div>)}
    </>
  );
}

export default function Margins() {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Margin leakage');
  return (
    <>
      <PageHeader title="Margin & Seasonal Trends" sub="Where profit leaks, when demand peaks, what's gathering dust" />
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-slate-200 p-1 dark:bg-slate-800">{tabs.map((t) => <button key={t} onClick={() => setTab(t)} className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${tab === t ? 'bg-white shadow dark:bg-slate-900' : 'text-slate-500'}`}>{t}</button>)}</div>
      {tab === 'Margin leakage' ? <Leakage /> : tab === 'Seasonal trends' ? <Seasonal_ /> : <Dead />}
    </>
  );
}
