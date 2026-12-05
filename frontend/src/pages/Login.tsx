import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import AuthLayout from './AuthLayout';

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string; registered?: boolean } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to={user.role === 'OWNER' ? '/' : '/billing'} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(''); setBusy(true);
    try { await login(email.trim(), password); nav(loc.state?.from ?? '/', { replace: true }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Login failed'); }
    finally { setBusy(false); }
  }
  return (
    <AuthLayout title="Welcome back" sub="Sign in to your StockPulse account.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-rose-700 dark:text-rose-300">{error}</div>}
        <div><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@shop.com" /></div>
        <div>
          <label htmlFor="password">Password</label>
          <div className="relative">
            <input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="pr-11" />
            <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </div>
        <button className="btn-primary w-full" disabled={busy || !email || !password}>{busy && <Loader2 className="animate-spin" size={16} />} Sign in</button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-500">New here? <Link to="/register" className="font-semibold text-brand hover:underline">Create an account</Link></p>
    </AuthLayout>
  );
}
