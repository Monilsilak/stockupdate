import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trophy } from 'lucide-react';
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Empty, ErrorBox, Field, Modal, PageHeader, Spinner, chartColors } from '../components/ui';
import { useToast } from '../components/Toast';
import { get, post } from '../lib/api';
import { inr, pct, signedPct, timeAgo } from '../lib/format';
import type { Comparison, Merchant } from '../lib/types';

function Trend({ variantId }: { variantId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ['trend', variantId], queryFn: () => get(`/merchants/compare/${variantId}`) });
  if (isLoading) return <Spinner />;
  const t = data?.trend;
  if (!t?.series?.length) return <Empty title="No price history" />;
  const rows = t.months.map((m: any, i: number) => ({ label: m.label, ...Object.fromEntries(t.series.map((s: any) => [s.name, s.values[i]])) }));
  return (
    <div className="h-64"><ResponsiveContainer><LineChart data={rows}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} domain={['auto', 'auto']} width={50} /><Tooltip formatter={(v: number) => inr(v)} /><Legend />
      {t.series.map((s: any, i: number) => <Line key={s.merchantId} type="monotone" dataKey={s.name} stroke={chartColors[i % chartColors.length]} strokeWidth={2} dot={false} connectNulls />)}</LineChart></ResponsiveContainer></div>
  );
}

export default function Merchants() {
  const qc = useQueryClient();
  const toast = useToast();
  const [sel, setSel] = useState<Comparison | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', contactName: '', phone: '', paymentTerms: 'Cash', leadTimeDays: '3', onTimeRate: '90' });
  const cmp = useQuery({ queryKey: ['compare'], queryFn: () => get<{ items: Comparison[] }>('/merchants/compare') });
  const list = useQuery({ queryKey: ['merchants'], queryFn: () => get<{ merchants: Merchant[] }>('/merchants') });
  const add = useMutation({
    mutationFn: () => post('/merchants', { name: f.name, contactName: f.contactName || undefined, phone: f.phone || undefined, paymentTerms: f.paymentTerms, leadTimeDays: Number(f.leadTimeDays), onTimeRate: Number(f.onTimeRate) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['merchants'] }); setAdding(false); toast('Merchant added'); }, onError: (e) => toast((e as Error).message, 'error'),
  });
  return (
    <>
      <PageHeader title="Merchants & Price Compare" sub="Best merchant = 50% price · 25% price stability · 25% delivery" actions={<button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add merchant</button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {list.data?.merchants.map((m) => (
          <div key={m.id} className="card"><div className="font-bold">{m.name}</div><div className="text-xs text-slate-500">{m.contactName ?? '—'} · {m.phone ?? '—'}</div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs"><span className="chip bg-slate-100 dark:bg-slate-800">{m.paymentTerms}</span><span className="chip bg-slate-100 dark:bg-slate-800">{m.leadTimeDays}d lead</span><span className="chip bg-slate-100 dark:bg-slate-800">{m.onTimeRate}% on-time</span></div>
            <div className="mt-2 text-xs text-slate-500">{m.batchCount} purchases · last {timeAgo(m.lastPurchaseAt)}</div></div>))}
      </div>
      {cmp.isLoading ? <Spinner /> : cmp.error ? <ErrorBox error={cmp.error} retry={cmp.refetch} /> : !cmp.data?.items.length ? <Empty title="No purchase history yet" hint="Record purchases from Inventory to compare merchants." /> : (
        <div className="card overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">Item</th><th className="th">Best merchant</th><th className="th text-right">Latest</th><th className="th text-right">vs avg</th><th className="th text-right">Score</th><th className="th text-right">Saves</th></tr></thead><tbody>
          {cmp.data.items.map((c) => (
            <tr key={c.variantId} onClick={() => setSel(c)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
              <td className="td"><div className="font-semibold">{c.label}</div><div className="text-xs text-slate-500">{c.sku} · {c.merchants.length} vendors</div></td>
              <td className="td">{c.best ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400"><Trophy size={14} />{c.best.name}</span> : '—'}</td>
              <td className="td text-right">{c.best ? inr(c.best.latestPrice) : '—'}</td><td className={`td text-right ${c.best && c.best.latestVsAvgPct > 5 ? 'text-danger' : ''}`}>{c.best ? signedPct(c.best.latestVsAvgPct) : '—'}</td>
              <td className="td text-right font-bold">{c.best ? Math.round(c.best.score) : '—'}</td><td className="td text-right">{pct(c.savingsVsMarketPct)}</td></tr>))}
        </tbody></table></div>)}
      {sel && (
        <Modal title={sel.label} onClose={() => setSel(null)} wide>
          <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Merchant</th><th className="th text-right">Avg</th><th className="th text-right">Latest</th><th className="th text-right">Volatility</th><th className="th text-right">Lead</th><th className="th text-right">Score</th></tr></thead><tbody>
            {[...sel.merchants].sort((a, b) => b.score - a.score).map((m) => (
              <tr key={m.merchantId} className="border-t border-slate-100 dark:border-slate-800"><td className="td font-semibold">{m.isBest && '🏆 '}{m.name}</td><td className="td text-right">{inr(m.avgPrice)}</td><td className="td text-right">{inr(m.latestPrice)}</td><td className="td text-right">{pct(m.volatilityPct)}</td><td className="td text-right">{m.leadTimeDays}d</td><td className="td text-right font-bold">{Math.round(m.score)}</td></tr>))}
          </tbody></table></div>
          <h3 className="mb-1 mt-4 font-bold">Price trend (12 months)</h3><Trend variantId={sel.variantId} />
        </Modal>)}
      {adding && (
        <Modal title="Add merchant" onClose={() => setAdding(false)}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="Name"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Contact"><input value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} /></Field><Field label="Phone"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field></div>
            <div className="grid grid-cols-3 gap-3"><Field label="Terms"><input value={f.paymentTerms} onChange={(e) => setF({ ...f, paymentTerms: e.target.value })} /></Field><Field label="Lead (days)"><input type="number" min={0} value={f.leadTimeDays} onChange={(e) => setF({ ...f, leadTimeDays: e.target.value })} /></Field><Field label="On-time %"><input type="number" min={0} max={100} value={f.onTimeRate} onChange={(e) => setF({ ...f, onTimeRate: e.target.value })} /></Field></div>
            <button className="btn-primary w-full" disabled={add.isPending}>Save</button>
          </form>
        </Modal>)}
    </>
  );
}
