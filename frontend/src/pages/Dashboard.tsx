import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get } from '../lib/api';
import { fmtTime, inr, inrCompact, pct, qtyFmt } from '../lib/format';
import type { Dashboard as D } from '../lib/types';
import { ErrorBox, Kpi, PageHeader, Spinner, StatusChip } from '../components/ui';

export default function Dashboard() {
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['dashboard'], queryFn: () => get<D>('/analytics/dashboard'), refetchInterval: 60000 });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorBox error={error} retry={refetch} />;
  const k = data.kpis;
  return (
    <>
      <PageHeader title="Command Center" sub="Live snapshot of sales, stock health and margin leakage" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Today's sales" value={inrCompact(k.todaySales)} sub={`${k.todayInvoices} invoices`} />
        <Kpi label="Month-to-date" value={inrCompact(k.mtdSales)} sub={`Profit ${inrCompact(k.mtdProfit)} · ${pct(k.mtdMarginPct)}`} tone="good" />
        <Kpi label="Inventory value" value={inrCompact(k.inventoryValue)} sub={`Dead stock locks ${inrCompact(k.deadStockLocked)}`} />
        <Kpi label="Stock alerts" value={`${k.criticalCount} / ${k.lowCount}`} sub="critical / low" tone={k.criticalCount ? 'bad' : k.lowCount ? 'warn' : 'good'} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <h2 className="mb-2 font-bold">Sales vs profit — last 14 days</h2>
          <div className="h-64"><ResponsiveContainer>
            <AreaChart data={data.trend}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={(v) => inrCompact(v)} width={60} />
              <Tooltip formatter={(v: number) => inr(v, 0)} /><Area isAnimationActive={false} dataKey="sales" name="Sales" stroke="#6366F1" fill="#6366F1" fillOpacity={0.2} /><Area isAnimationActive={false} dataKey="profit" name="Profit" stroke="#10B981" fill="#10B981" fillOpacity={0.25} /></AreaChart>
          </ResponsiveContainer></div>
        </div>
        <div className="card">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Margin leakage</h2><Link to="/margins" className="text-xs font-semibold text-brand">View all</Link></div>
          {data.leakageTop.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No leaking products 🎉</p> : data.leakageTop.map((r) => (
            <div key={r.variantId} className="flex items-center justify-between border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
              <div><div className="text-sm font-semibold">{r.label}</div><div className="text-xs text-slate-500">{r.reasons?.join(' · ') ?? ''}</div></div>
              <span className="chip bg-danger/15 text-rose-700 dark:text-rose-400">{pct(r.netMarginPct)}</span>
            </div>))}
        </div>
        <div className="card lg:col-span-2">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Reorder now</h2><Link to="/inventory" className="text-xs font-semibold text-brand">Inventory</Link></div>
          {data.reorderActions.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">Everything is stocked.</p> : (
            <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Item</th><th className="th">Stock</th><th className="th">Status</th><th className="th">Suggest</th><th className="th">Best merchant</th></tr></thead><tbody>
              {data.reorderActions.map((w) => (
                <tr key={w.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td font-semibold">{w.label}</td><td className="td">{qtyFmt(w.stock)} {w.baseUnit}</td><td className="td"><StatusChip s={w.status} /></td>
                  <td className="td">{qtyFmt(w.suggestedReorderQty)} {w.baseUnit}</td><td className="td">{w.bestMerchant ? `${w.bestMerchant.name} · ${inr(w.bestMerchant.latestPrice)}` : '—'}</td></tr>))}
            </tbody></table></div>)}
        </div>
        <div className="card">
          <h2 className="mb-2 font-bold">Recent invoices</h2>
          {data.recentInvoices.map((i) => (
            <div key={i.id} className="flex items-center justify-between border-b border-slate-100 py-2 text-sm last:border-0 dark:border-slate-800">
              <div><div className="font-semibold">{i.numberLabel}</div><div className="text-xs text-slate-500">{i.customerName ?? 'Walk-in'} · {fmtTime(i.createdAt)}</div></div><b>{inr(i.total, 0)}</b>
            </div>))}
        </div>
      </div>
    </>
  );
}
