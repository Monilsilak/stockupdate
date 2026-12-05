import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, PackagePlus, Plus, Search, Trash2, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Empty, ErrorBox, Field, Modal, PageHeader, Spinner, StatusChip } from '../components/ui';
import { useToast } from '../components/Toast';
import { get, patch, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { inr, pct, qtyFmt } from '../lib/format';
import type { Merchant, Variant, Warning } from '../lib/types';

function WarningCard({ w, owner, onBuy }: { w: Warning; owner: boolean; onBuy: (w: Warning) => void }) {
  const crit = w.status === 'CRITICAL';
  return (
    <div className={`card border-l-4 ${crit ? 'border-l-danger' : 'border-l-warn'}`}>
      <div className="flex items-start justify-between gap-2">
        <div><div className="font-bold">{w.label}</div><div className="text-xs text-slate-500">{w.sku} · {w.category}</div></div>
        <StatusChip s={w.status} />
      </div>
      <div className="mt-2 text-sm"><b>{qtyFmt(w.stock)}</b> {w.baseUnit} left · {w.daysOfCover === null ? 'no recent sales' : `~${w.daysOfCover}d cover`}</div>
      {owner && w.bestMerchant && (
        <div className="mt-2 rounded-xl bg-best/10 p-2 text-xs"><span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400"><Trophy size={13} /> Best: {w.bestMerchant.name}</span>
          <div className="text-slate-600 dark:text-slate-300">{inr(w.bestMerchant.latestPrice)}/{w.baseUnit} · {w.bestMerchant.leadTimeDays}d lead · {pct(w.bestMerchant.savingsVsMarketPct ?? 0)} below market</div></div>)}
      {owner && <button className="btn-primary mt-3 w-full" onClick={() => onBuy(w)}><PackagePlus size={16} /> Reorder {qtyFmt(w.suggestedReorderQty)} {w.baseUnit}{w.estimatedCost ? ` · ≈${inr(w.estimatedCost, 0)}` : ''}</button>}
    </div>
  );
}

function PurchaseModal({ variant, suggested, bestId, onClose }: { variant: Variant; suggested?: number; bestId?: string; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const { data: ms } = useQuery({ queryKey: ['merchants'], queryFn: () => get<{ merchants: Merchant[] }>('/merchants') });
  const [merchantId, setMerchantId] = useState(bestId ?? '');
  const [unitName, setUnitName] = useState(variant.baseUnit);
  const [qty, setQty] = useState(String(suggested ?? ''));
  const [cost, setCost] = useState(String(variant.lastCost ? +(variant.lastCost).toFixed(2) : ''));
  const factor = variant.units.find((u) => u.name === unitName)?.factor ?? 1;
  const m = useMutation({
    mutationFn: () => post('/purchases', { merchantId: merchantId || ms?.merchants[0]?.id, items: [{ variantId: variant.id, qty: Number(qty), unitName, unitCost: Number(cost) }] }),
    onSuccess: () => { ['variants', 'warnings', 'compare', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); toast('Purchase recorded — stock updated'); onClose(); },
    onError: (e) => toast((e as Error).message, 'error'),
  });
  return (
    <Modal title={`Record purchase · ${variant.label}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <Field label="Merchant"><select required value={merchantId || ms?.merchants[0]?.id || ''} onChange={(e) => setMerchantId(e.target.value)}>{ms?.merchants.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === bestId ? ' 🏆 best' : ''}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Buying unit"><select value={unitName} onChange={(e) => setUnitName(e.target.value)}>{variant.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></Field>
          <Field label="Quantity"><input type="number" step="any" min="0" required value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        </div>
        <Field label={`Cost per ${unitName} (excl. GST)`} hint={factor !== 1 ? `= ${inr(Number(cost || 0) / factor, 2)} per ${variant.baseUnit}` : undefined}><input type="number" step="any" min="0" required value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        <p className="text-xs text-slate-500">Adds {qtyFmt(Number(qty || 0) * factor)} {variant.baseUnit} as a new FIFO batch.</p>
        <button className="btn-primary w-full" disabled={m.isPending || !Number(qty) || !Number(cost)}>Record purchase</button>
      </form>
    </Modal>
  );
}

function ProductModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [p, setP] = useState({ name: '', category: '', baseUnit: 'piece', gstPercent: '18' });
  const [units, setUnits] = useState<{ name: string; factor: string }[]>([]);
  const [vs, setVs] = useState([{ sku: '', size: '', sellingPrice: '', min: '10', crit: '3' }]);
  const m = useMutation({
    mutationFn: () => post('/products', {
      name: p.name, category: p.category, baseUnit: p.baseUnit, gstPercent: Number(p.gstPercent),
      units: units.filter((u) => u.name && Number(u.factor) > 0).map((u) => ({ name: u.name, factor: Number(u.factor) })),
      variants: vs.map((v) => ({ sku: v.sku, attributes: v.size ? { variant: v.size } : {}, sellingPrice: Number(v.sellingPrice), minStockThreshold: Number(v.min), criticalThreshold: Number(v.crit) })),
    }),
    onSuccess: () => { ['variants', 'warnings'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); qc.invalidateQueries({ queryKey: ['categories'] }); toast('Product added — record a purchase to add stock'); onClose(); },
    onError: (e) => toast((e as Error).message, 'error'),
  });
  return (
    <Modal title="Add product" onClose={onClose} wide>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Name"><input required value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field><Field label="Category"><input required value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })} /></Field>
          <Field label="Base unit (stock is stored in this)"><select value={p.baseUnit} onChange={(e) => setP({ ...p, baseUnit: e.target.value })}>{['piece', 'kg', 'meter', 'litre'].map((u) => <option key={u}>{u}</option>)}</select></Field><Field label="GST %"><input type="number" min="0" max="100" value={p.gstPercent} onChange={(e) => setP({ ...p, gstPercent: e.target.value })} /></Field></div>
        <div><label>Extra units (e.g. box = 12 piece)</label>
          {units.map((u, i) => <div key={i} className="mb-2 flex gap-2"><input placeholder="name" value={u.name} onChange={(e) => setUnits(units.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /><input type="number" step="any" placeholder={`${p.baseUnit}s in 1`} value={u.factor} onChange={(e) => setUnits(units.map((x, j) => (j === i ? { ...x, factor: e.target.value } : x)))} /><button type="button" aria-label="Remove unit" onClick={() => setUnits(units.filter((_, j) => j !== i))}><Trash2 size={16} /></button></div>)}
          <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => setUnits([...units, { name: '', factor: '' }])}>+ Add unit</button></div>
        <div><label>Variants</label>
          {vs.map((v, i) => <div key={i} className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-5"><input required placeholder="SKU" value={v.sku} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, sku: e.target.value } : x)))} /><input placeholder="Size / colour" value={v.size} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))} /><input required type="number" step="any" placeholder={`Price/${p.baseUnit}`} value={v.sellingPrice} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, sellingPrice: e.target.value } : x)))} /><input type="number" placeholder="Low at" value={v.min} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))} /><input type="number" placeholder="Critical at" value={v.crit} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, crit: e.target.value } : x)))} /></div>)}
          <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => setVs([...vs, { sku: '', size: '', sellingPrice: '', min: '10', crit: '3' }])}>+ Add variant</button></div>
        <button className="btn-primary w-full" disabled={m.isPending}>Save product</button>
      </form>
    </Modal>
  );
}

function DamageModal({ variant, onClose }: { variant: Variant; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [qty, setQty] = useState(''); const [unitName, setUnitName] = useState(variant.baseUnit); const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => post('/stock/damage', { variantId: variant.id, qty: Number(qty), unitName, reason }),
    onSuccess: () => { ['variants', 'warnings', 'margins'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); toast('Wastage logged'); onClose(); }, onError: (e) => toast((e as Error).message, 'error'),
  });
  return (
    <Modal title={`Log damage / off-cut · ${variant.label}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid grid-cols-2 gap-3"><Field label="Quantity"><input type="number" step="any" min="0" required value={qty} onChange={(e) => setQty(e.target.value)} /></Field><Field label="Unit"><select value={unitName} onChange={(e) => setUnitName(e.target.value)}>{variant.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></Field></div>
        <Field label="Reason"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Broken in transit, cut-piece…" /></Field>
        <button className="btn-danger w-full" disabled={m.isPending || !Number(qty)}>Remove from stock</button>
      </form>
    </Modal>
  );
}

export default function Inventory() {
  const { user } = useAuth();
  const owner = user?.role === 'OWNER';
  const [search, setSearch] = useState(''); const [cat, setCat] = useState(''); const [status, setStatus] = useState('');
  const [buy, setBuy] = useState<{ v: Variant; q?: number; best?: string } | null>(null);
  const [dmg, setDmg] = useState<Variant | null>(null); const [adding, setAdding] = useState(false);
  const qc = useQueryClient(); const toast = useToast();
  const vq = useQuery({ queryKey: ['variants'], queryFn: () => get<{ variants: Variant[] }>('/variants') });
  const wq = useQuery({ queryKey: ['warnings'], queryFn: () => get<{ critical: Warning[]; low: Warning[]; counts: { critical: number; low: number } }>('/stock/warnings') });
  const price = useMutation({ mutationFn: (v: { id: string; sellingPrice: number }) => patch(`/variants/${v.id}`, { sellingPrice: v.sellingPrice }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['variants'] }); toast('Price updated'); }, onError: (e) => toast((e as Error).message, 'error') });

  const cats = useMemo(() => [...new Set(vq.data?.variants.map((v) => v.category))].sort(), [vq.data]);
  const rows = useMemo(() => (vq.data?.variants ?? []).filter((v) => (!cat || v.category === cat) && (!status || v.status === status) && (!search || v.label.toLowerCase().includes(search.toLowerCase()) || v.sku.toLowerCase().includes(search.toLowerCase()) || v.barcode === search)), [vq.data, search, cat, status]);
  const byId = useMemo(() => new Map((vq.data?.variants ?? []).map((v) => [v.id, v])), [vq.data]);

  if (vq.isLoading) return <Spinner />;
  if (vq.error || !vq.data) return <ErrorBox error={vq.error} retry={vq.refetch} />;
  const w = wq.data;
  return (
    <>
      <PageHeader title="Inventory & Stock Warnings" sub={`${vq.data.variants.length} products`} actions={owner && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add product</button>} />
      {w && (w.critical.length + w.low.length > 0) && (
        <section className="mb-5">
          {w.critical.length > 0 && <><h2 className="mb-2 flex items-center gap-2 font-bold text-danger"><AlertOctagon size={18} /> Critical ({w.critical.length})</h2><div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{w.critical.map((x) => <WarningCard key={x.id} w={x} owner={owner} onBuy={(ww) => byId.get(ww.id) && setBuy({ v: byId.get(ww.id)!, q: ww.suggestedReorderQty, best: ww.bestMerchant?.merchantId })} />)}</div></>}
          {w.low.length > 0 && <><h2 className="mb-2 flex items-center gap-2 font-bold text-warn"><AlertTriangle size={18} /> Running low ({w.low.length})</h2><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{w.low.map((x) => <WarningCard key={x.id} w={x} owner={owner} onBuy={(ww) => byId.get(ww.id) && setBuy({ v: byId.get(ww.id)!, q: ww.suggestedReorderQty, best: ww.bestMerchant?.merchantId })} />)}</div></>}
        </section>)}
      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_180px_160px]">
        <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-slate-400" /><input className="!pl-9" placeholder="Search name, SKU or barcode" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All status</option><option value="CRITICAL">Critical</option><option value="LOW">Low</option><option value="HEALTHY">Healthy</option></select>
      </div>
      {!rows.length ? <Empty title="No products match" /> : (
        <div className="card overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">Product</th><th className="th text-right">Stock</th><th className="th">Status</th><th className="th text-right">Price/unit</th>{owner && <><th className="th text-right">Avg cost</th><th className="th text-right">Margin</th></>}<th className="th" /></tr></thead><tbody>
          {rows.map((v) => (
            <tr key={v.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td"><div className="font-semibold">{v.label}</div><div className="text-xs text-slate-500">{v.sku} · {v.category}</div></td>
              <td className="td text-right font-semibold">{qtyFmt(v.stock)} <span className="font-normal text-slate-500">{v.baseUnit}</span></td><td className="td"><StatusChip s={v.status} /></td>
              <td className="td text-right">{owner ? <button title="Edit price" className="underline decoration-dotted" onClick={() => { const n = prompt(`New selling price per ${v.baseUnit} (excl. GST)`, String(v.sellingPrice)); if (n && Number(n) > 0) price.mutate({ id: v.id, sellingPrice: Number(n) }); }}>{inr(v.sellingPrice)}</button> : inr(v.sellingPrice)}</td>
              {owner && <><td className="td text-right">{v.avgCost ? inr(v.avgCost) : '—'}</td><td className={`td text-right ${v.marginPct !== undefined && v.marginPct < 12 ? 'text-danger' : ''}`}>{v.marginPct !== undefined ? pct(v.marginPct) : '—'}</td></>}
              <td className="td text-right whitespace-nowrap">{owner && <button className="btn-ghost !px-2.5 !py-1 !text-xs" onClick={() => setBuy({ v })}>+ Stock</button>} <button className="btn-ghost !px-2.5 !py-1 !text-xs" onClick={() => setDmg(v)}>Damage</button></td></tr>))}
        </tbody></table></div>)}
      {buy && <PurchaseModal variant={buy.v} suggested={buy.q} bestId={buy.best} onClose={() => setBuy(null)} />}
      {dmg && <DamageModal variant={dmg} onClose={() => setDmg(null)} />}
      {adding && <ProductModal onClose={() => setAdding(false)} />}
    </>
  );
}
