import { useQuery } from '@tanstack/react-query';
import { BarChart3, Boxes, FilePlus2, LayoutDashboard, LogOut, Moon, Receipt, Store, Sun, TrendingDown, Users, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { get } from '../lib/api';
import { flushQueue, readQueue } from '../lib/offlineQueue';
import { useLive } from '../lib/socket';
import { useTheme } from '../lib/theme';
import { useToast } from './Toast';

const nav = [
  { to: '/', label: 'Command Center', short: 'Home', icon: LayoutDashboard, owner: true, end: true },
  { to: '/inventory', label: 'Inventory', short: 'Stock', icon: Boxes },
  { to: '/billing', label: 'Quick Bill', short: 'Bill', icon: FilePlus2 },
  { to: '/invoices', label: 'Invoices', short: 'Invoices', icon: Receipt },
  { to: '/merchants', label: 'Merchants', short: 'Vendors', icon: Store, owner: true },
  { to: '/margins', label: 'Margins & Trends', short: 'Margins', icon: TrendingDown, owner: true },
  { to: '/team', label: 'Team', short: 'Team', icon: Users, owner: true },
];

export function LivePill() {
  const { live, online } = useLive();
  return (
    <span title={live ? `${online} online` : 'Reconnecting…'} className={`chip gap-1.5 ${live ? 'bg-best/15 text-emerald-700 dark:text-emerald-400' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'}`}>
      <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-best' : 'bg-slate-400'}`} />{live ? 'LIVE' : 'OFFLINE'}
    </span>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const toast = useToast();
  const owner = user?.role === 'OWNER';
  const items = nav.filter((n) => !n.owner || owner);
  const [pending, setPending] = useState(readQueue().length);
  const [offline, setOffline] = useState(!navigator.onLine);

  const { data: warn } = useQuery({ queryKey: ['warnings'], queryFn: () => get('/stock/warnings'), refetchInterval: 60000 });
  const alerts = (warn?.counts?.critical ?? 0) + (warn?.counts?.low ?? 0);

  useEffect(() => {
    const sync = async () => {
      setPending(readQueue().length);
      if (!readQueue().length || !navigator.onLine) return;
      const r = await flushQueue();
      if (r.synced) toast(`Synced ${r.synced} offline invoice${r.synced > 1 ? 's' : ''}`);
      if (r.failed) toast(`${r.failed} offline invoice(s) need attention — see Invoices`, 'warn');
      setPending(readQueue().length);
    };
    const on = () => { setOffline(false); sync(); };
    const off = () => setOffline(true);
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('sp-queue', () => setPending(readQueue().length));
    sync();
    const t = setInterval(sync, 30000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="mb-6 flex items-center gap-2 text-lg font-extrabold"><BarChart3 className="text-brand" /> StockPulse</div>
        <nav className="flex flex-1 flex-col gap-1">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${isActive ? 'bg-brand text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              <n.icon size={18} /> {n.label}
              {n.to === '/inventory' && alerts > 0 && <span className="ml-auto rounded-full bg-danger px-2 text-xs text-white">{alerts}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
          <div className="font-semibold">{user?.name}</div>
          <div className="mb-2 text-xs text-slate-500">{user?.email} · {user?.role}</div>
          <button onClick={logout} className="btn-ghost w-full"><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-2 font-extrabold lg:hidden"><BarChart3 className="text-brand" size={20} /> StockPulse</div>
          <div className="hidden text-sm text-slate-500 lg:block">Welcome back, <b className="text-slate-900 dark:text-white">{user?.name}</b></div>
          <div className="flex items-center gap-2">
            {pending > 0 && <span className="chip bg-warn/20 text-amber-700 dark:text-amber-400">{pending} unsynced</span>}
            <LivePill />
            <button aria-label="Toggle dark mode" onClick={toggle} className="rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <button aria-label="Sign out" onClick={logout} className="rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"><LogOut size={18} /></button>
          </div>
        </header>
        {offline && <div className="flex items-center justify-center gap-2 bg-warn px-3 py-1.5 text-sm font-semibold text-slate-900"><WifiOff size={16} /> You're offline — bills are saved on this device and sync automatically.</div>}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 lg:pb-8"><Outlet /></main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-slate-900 lg:hidden">
        {items.slice(0, 5).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? 'text-brand' : 'text-slate-500'}`}>
            <n.icon size={20} />{n.short}
            {n.to === '/inventory' && alerts > 0 && <span className="absolute right-[28%] top-1 h-2.5 w-2.5 rounded-full bg-danger" />}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
