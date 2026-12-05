import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Printer, ScanLine, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Spinner } from '../components/ui';
import { useToast } from '../components/Toast';
import { ApiError, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildPayload, CartLine, computeCart, DiscType, localInvoice, newClientId } from '../lib/billing';
import { inr, qtyFmt } from '../lib/format';
import { printInvoice } from '../lib/invoicePdf';
import { enqueue } from '../lib/offlineQueue';
import type { Invoice, Variant } from '../lib/types';

export default function Billing() {
  const { user } = useAuth();
  const qc = useQueryClient(); const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['variants'], queryFn: () => get<{ variants: Variant[] }>('/variants'), staleTime: 60_000 });
  const [q, setQ] = useState(''); const [cart, setCart] = useState<CartLine[]>([]);
  const [cust, setCust] = useState(''); const [phone, setPhone] = useState('');
  const [invType, setInvType] = useState<DiscType>('PCT'); const [invVal, setInvVal] = useState(0);
  const [done, setDone] = useState<Invoice | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const variants = data?.variants ?? [];

  useEffect(() => { searchRef.current?.focus(); }, []);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return variants.filter((v) => v.label.toLowerCase().includes(s) || v.sku.toLowerCase().includes(s) || v.barcode === q.trim()).slice(0, 8);
  }, [q, variants]);

  const totals = useMemo(() => computeCart(cart, invType, invVal), [cart, invType, invVal]);

  function add(v: Variant) {
    if (v.stock <= 0) return toast(`${v.label} is out of stock`, 'error');
    setCart((c) => {
      const i = c.findIndex((l) => l.variant.id === v.id && l.unitName === v.baseUnit);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { key: newClientId(), variant: v, unitName: v.baseUnit, unitFactor: 1, qty: 1, discType: 'PCT', discValue: 0 }];
    });
    setQ(''); searchRef.current?.focus();
  }
  // USB / camera barcode scanners "type" the code and press Enter
  function onEnter() {
    const code = q.trim();
    const exact = variants.find((v) => v.barcode === code || v.sku.toLowerCase() === code.toLowerCase());
    if (exact) add(exact); else if (results.length === 1) add(results[0]); else if (code) toast('No product matches that code', 'warn');
  }
  const upd = (key: string, p: Partial<CartLine>) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const overstock = (l: CartLine) => l.qty * l.unitFactor > l.variant.stock + 1e-9;
  const blocked = !cart.length || cart.some((l) => l.qty <= 0 || overstock(l));

  const save = useMutation({
    mutationFn: async () => {
      const clientId = newClientId();
      const payload = buildPayload(cart, invType, invVal, cust, phone, clientId);
      try {
        const r = await post<{ invoice: Invoice }>('/invoices', payload);
        return { invoice: r.invoice, offline: false };
      } catch (e) {
        if (e instanceof ApiError && e.isNetwork) {
          const preview = localInvoice(cart, totals, cust, phone, user?.name ?? '', clientId) as unknown as Invoice;
          enqueue({ clientId, payload, preview, queuedAt: new Date().toISOString() });
          return { invoice: preview, offline: true };
        }
        throw e;
      }
    },
    onSuccess: ({ invoice, offline }) => {
      setDone(invoice); setCart([]); setCust(''); setPhone(''); setInvVal(0);
      toast(offline ? 'Offline — bill saved on this device, will sync automatically' : `Invoice ${invoice.numberLabel} created`, offline ? 'warn' : 'ok');
      ['variants', 'warnings', 'dashboard', 'invoices'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => { toast((e as Error).message, 'error'); qc.invalidateQueries({ queryKey: ['variants'] }); },
  });

  if (isLoading) return <Spinner />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div>
        <div className="relative">
          <ScanLine size={18} className="absolute left-3 top-3 text-slate-400" />
          <input ref={searchRef} className="!pl-10 !py-3 !text-base" placeholder="Scan barcode or search item…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onEnter()} aria-label="Search items" />
          {results.length > 0 && (
            <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
              {results.map((v) => (
                <button key={v.id} onClick={() => add(v)} disabled={v.stock <= 0} className="flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800">
                  <div><div className="text-sm font-semibold">{v.label}</div><div className="text-xs text-slate-500">{v.sku} · {qtyFmt(v.stock)} {v.baseUnit} in stock</div></div><b className="text-sm">{inr(v.sellingPrice)}/{v.baseUnit}</b>
                </button>))}
            </div>)}
        </div>

        <div className="mt-4 space-y-3">
          {!cart.length && <div className="card py-14 text-center text-slate-500"><ScanLine className="mx-auto mb-2" />Cart is empty — scan or search to add items.</div>}
          {cart.map((l, i) => {
            const c = totals.lines[i];
            return (
              <div key={l.key} className={`card ${overstock(l) ? 'border-danger' : ''}`}>
                <div className="flex items-start justify-between gap-2"><div><div className="font-semibold">{l.variant.label}</div><div className="text-xs text-slate-500">{inr(c.unitPrice)}/{l.unitName} · GST {l.variant.gstPercent}% · {qtyFmt(l.variant.stock)} {l.variant.baseUnit} available</div></div>
                  <button aria-label="Remove" onClick={() => setCart((x) => x.filter((y) => y.key !== l.key))} className="text-slate-400 hover:text-danger"><Trash2 size={18} /></button></div>
                <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
                  <div><label>Qty</label><div className="flex items-center gap-1"><button className="btn-ghost !p-2" aria-label="Less" onClick={() => upd(l.key, { qty: Math.max(0, +(l.qty - 1).toFixed(3)) })}><Minus size={14} /></button><input type="number" step="any" min="0" value={l.qty || ''} onChange={(e) => upd(l.key, { qty: Number(e.target.value) })} className="text-center" /><button className="btn-ghost !p-2" aria-label="More" onClick={() => upd(l.key, { qty: +(l.qty + 1).toFixed(3) })}><Plus size={14} /></button></div></div>
                  <div><label>Unit</label><select value={l.unitName} onChange={(e) => upd(l.key, { unitName: e.target.value, unitFactor: l.variant.units.find((u) => u.name === e.target.value)?.factor ?? 1 })}>{l.variant.units.map((u) => <option key={u.name}>{u.name}</option>)}</select></div>
                  <div><label>Discount</label><div className="flex"><input type="number" min="0" value={l.discValue || ''} onChange={(e) => upd(l.key, { discValue: Number(e.target.value) })} className="rounded-r-none" /><select value={l.discType} onChange={(e) => upd(l.key, { discType: e.target.value as DiscType })} className="!w-16 rounded-l-none"><option value="PCT">%</option><option value="AMT">₹</option></select></div></div>
                  <div className="text-right"><div className="text-xs text-slate-500">Line total</div><div className="text-lg font-bold">{inr(c.total)}</div></div>
                </div>
                {overstock(l) && <p className="mt-2 text-xs font-semibold text-danger">Only {qtyFmt(l.variant.stock)} {l.variant.baseUnit} in stock — reduce quantity.</p>}
              </div>);
          })}
        </div>
      </div>

      <aside className="card h-fit space-y-3 lg:sticky lg:top-20">
        <h2 className="font-bold">Bill summary</h2>
        <div className="grid grid-cols-2 gap-2"><input placeholder="Customer (optional)" value={cust} onChange={(e) => setCust(e.target.value)} /><input placeholder="Phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div><label>Invoice discount</label><div className="flex"><input type="number" min="0" value={invVal || ''} onChange={(e) => setInvVal(Number(e.target.value))} className="rounded-r-none" /><select value={invType} onChange={(e) => setInvType(e.target.value as DiscType)} className="!w-16 rounded-l-none"><option value="PCT">%</option><option value="AMT">₹</option></select></div></div>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{inr(totals.subtotal)}</dd></div>
          {totals.itemDiscount + totals.invoiceDiscount > 0 && <div className="flex justify-between text-best"><dt>Discount</dt><dd>− {inr(totals.itemDiscount + totals.invoiceDiscount)}</dd></div>}
          <div className="flex justify-between"><dt className="text-slate-500">Taxable</dt><dd>{inr(totals.taxable)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">GST</dt><dd>{inr(totals.gst)}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-2 text-xl font-extrabold dark:border-slate-700"><dt>Total</dt><dd>{inr(totals.total)}</dd></div>
        </dl>
        <button className="btn-primary w-full !py-3 !text-base" disabled={blocked || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Create invoice'}</button>
      </aside>

      {done && (
        <Modal title={done.pending ? 'Saved offline' : `Invoice ${done.numberLabel}`} onClose={() => setDone(null)}>
          <p className="mb-1 text-3xl font-extrabold">{inr(done.total)}</p>
          <p className="mb-4 text-sm text-slate-500">{done.pending ? 'Will sync automatically when the connection returns.' : 'Stock updated and recorded in the ledger.'}</p>
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => printInvoice(done)}><Printer size={16} /> Print / PDF</button><button className="btn-ghost flex-1" onClick={() => { setDone(null); searchRef.current?.focus(); }}>New bill</button></div>
        </Modal>)}
    </div>
  );
}
