import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Empty, ErrorBox, Modal, PageHeader, Spinner } from '../components/ui';
import { get } from '../lib/api';
import { fmtDateTime, inr, qtyFmt } from '../lib/format';
import { printInvoice } from '../lib/invoicePdf';
import { QueuedInvoice, readQueue, removeFromQueue } from '../lib/offlineQueue';
import type { Invoice } from '../lib/types';
import { useAuth } from '../lib/auth';

export default function Invoices() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState<Invoice | null>(null);
  const [queue, setQueue] = useState<QueuedInvoice[]>(readQueue());
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['invoices', search], queryFn: () => get<{ invoices: Invoice[] }>(`/invoices?limit=100${search ? `&search=${encodeURIComponent(search)}` : ''}`) });
  return (
    <>
      <PageHeader title="Invoices" sub={user?.role === 'OWNER' ? 'All invoices' : 'Your invoices'} actions={<div className="w-56"><input placeholder="Search # or customer" value={search} onChange={(e) => setSearch(e.target.value)} /></div>} />
      {queue.length > 0 && (
        <div className="card mb-4 border-warn/50">
          <h2 className="mb-2 font-bold">Waiting to sync ({queue.length})</h2>
          {queue.map((q) => (
            <div key={q.clientId} className="flex items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0 dark:border-slate-800">
              <button className="text-left" onClick={() => setSel(q.preview)}><b>{q.preview.customerName ?? 'Walk-in'}</b> · {inr(q.preview.total)}{q.error && <div className="text-xs text-danger">Rejected: {q.error}</div>}</button>
              {q.error && <button className="btn-ghost !py-1 !text-xs" onClick={() => { removeFromQueue(q.clientId); setQueue(readQueue()); }}>Discard</button>}
            </div>))}
        </div>)}
      {isLoading ? <Spinner /> : error ? <ErrorBox error={error} retry={refetch} /> : !data?.invoices.length ? <Empty title="No invoices yet" hint="Create one from Quick Bill." /> : (
        <div className="card overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">Invoice</th><th className="th">Customer</th><th className="th">Date</th><th className="th">By</th><th className="th text-right">Total</th></tr></thead><tbody>
          {data.invoices.map((i) => (
            <tr key={i.id} onClick={() => setSel(i)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
              <td className="td font-semibold">{i.numberLabel}</td><td className="td">{i.customerName ?? 'Walk-in'}</td><td className="td">{fmtDateTime(i.createdAt)}</td><td className="td">{i.createdBy}</td><td className="td text-right font-bold">{inr(i.total)}</td></tr>))}
        </tbody></table></div>)}
      {sel && (
        <Modal title={`${sel.numberLabel} · ${inr(sel.total)}`} onClose={() => setSel(null)} wide>
          <div className="mb-3 text-sm text-slate-500">{sel.customerName ?? 'Walk-in'} · {fmtDateTime(sel.createdAt)} · {sel.createdBy}</div>
          <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Item</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">GST</th><th className="th text-right">Amount</th>{sel.items[0]?.cogs !== undefined && <th className="th text-right">Cost</th>}</tr></thead><tbody>
            {sel.items.map((it) => <tr key={it.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td">{it.description}</td><td className="td text-right">{qtyFmt(it.qty)} {it.unitName}</td><td className="td text-right">{inr(it.unitPrice)}</td><td className="td text-right">{it.gstPercent}%</td><td className="td text-right font-semibold">{inr(it.lineTotal)}</td>{it.cogs !== undefined && <td className="td text-right text-slate-500">{inr(it.cogs)}</td>}</tr>)}
          </tbody></table></div>
          <button className="btn-primary mt-4 w-full" onClick={() => printInvoice(sel)}><Printer size={16} /> Print / Save as PDF</button>
        </Modal>)}
    </>
  );
}
