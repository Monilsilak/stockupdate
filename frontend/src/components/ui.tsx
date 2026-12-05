import { ReactNode, useEffect } from 'react';
import { AlertTriangle, Inbox, Loader2, X } from 'lucide-react';
import type { Status } from '../lib/types';

export const Spinner = ({ label = 'Loading…' }: { label?: string }) => (
  <div className="flex items-center justify-center gap-2 py-16 text-slate-500"><Loader2 className="animate-spin" size={18} /> {label}</div>
);
export const ErrorBox = ({ error, retry }: { error: unknown; retry?: () => void }) => (
  <div className="card flex flex-col items-center gap-2 py-10 text-center">
    <AlertTriangle className="text-danger" />
    <p className="text-sm font-semibold">{error instanceof Error ? error.message : 'Something went wrong'}</p>
    {retry && <button className="btn-ghost" onClick={retry}>Try again</button>}
  </div>
);
export const Empty = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="flex flex-col items-center gap-1 py-12 text-center text-slate-500"><Inbox /><p className="font-semibold">{title}</p>{hint && <p className="text-sm">{hint}</p>}</div>
);

export const StatusChip = ({ s }: { s: Status }) => {
  const c = { HEALTHY: 'bg-best/15 text-emerald-700 dark:text-emerald-400', LOW: 'bg-warn/20 text-amber-700 dark:text-amber-400', CRITICAL: 'bg-danger/15 text-rose-700 dark:text-rose-400' }[s];
  return <span className={`chip ${c}`}>{s === 'HEALTHY' ? 'Healthy' : s === 'LOW' ? 'Low' : 'Critical'}</span>;
};

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  const c = tone === 'bad' ? 'text-danger' : tone === 'warn' ? 'text-warn' : tone === 'good' ? 'text-best' : '';
  return (
    <div className="card">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${c}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl dark:bg-slate-900 sm:rounded-2xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2><button aria-label="Close" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <div><label>{label}</label>{children}{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>
);
export const PageHeader = ({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h1 className="text-xl font-bold sm:text-2xl">{title}</h1>{sub && <p className="text-sm text-slate-500">{sub}</p>}</div>{actions}</div>
);
export const chartColors = ['#6366F1', '#10B981', '#F59E0B', '#F43F5E', '#06B6D4', '#A855F7', '#84CC16', '#F97316'];
