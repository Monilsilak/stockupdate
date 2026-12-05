import { BarChart3, ShieldCheck, Zap, LineChart } from 'lucide-react';
import { ReactNode } from 'react';
import { useTheme } from '../lib/theme';
import { Moon, Sun } from 'lucide-react';

export default function AuthLayout({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  const { dark, toggle } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-gradient-to-br from-brand via-indigo-600 to-slate-900 p-10 text-white lg:flex">
        <div className="flex items-center gap-2 text-xl font-extrabold"><BarChart3 /> StockPulse</div>
        <div>
          <h2 className="text-3xl font-extrabold leading-tight">Know your stock.<br />Protect your margin.</h2>
          <ul className="mt-6 space-y-4 text-indigo-100">
            <li className="flex gap-3"><Zap className="shrink-0" /> Live FIFO billing that never oversells — works offline too.</li>
            <li className="flex gap-3"><LineChart className="shrink-0" /> Best-merchant scoring and price-trend comparison.</li>
            <li className="flex gap-3"><ShieldCheck className="shrink-0" /> Margin-leakage alerts: discounts, wastage and cost hikes.</li>
          </ul>
        </div>
        <p className="text-xs text-indigo-200">MongoDB · Express · React · Node · Docker</p>
      </div>
      <div className="relative flex items-center justify-center p-5">
        <button aria-label="Toggle dark mode" onClick={toggle} className="absolute right-4 top-4 rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-2 text-xl font-extrabold lg:hidden"><BarChart3 className="text-brand" /> StockPulse</div>
          <h1 className="text-2xl font-extrabold">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-slate-500">{sub}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
