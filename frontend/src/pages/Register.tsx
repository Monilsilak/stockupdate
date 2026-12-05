import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { get } from '../lib/api';
import { useAuth } from '../lib/auth';
import AuthLayout from './AuthLayout';

const strength = (p: string) => {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) s++;
  return s;
};

export default function Register() {
  const { user, register } = useAuth();
  const nav = useNavigate();
  const { data: setup } = useQuery({ queryKey: ['setup'], queryFn: () => get<{ needsOwner: boolean }>('/auth/setup-status'), retry: 1 });
  const [f, setF] = useState({ name: '', email: '', password: '', confirm: '', inviteCode: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  if (user) return <Navigate to="/" replace />;
  const first = setup?.needsOwner === true;
  const st = strength(f.password);
  const mismatch = f.confirm.length > 0 && f.confirm !== f.password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (f.password !== f.confirm) return setError('Passwords do not match');
    setBusy(true);
    try { await register({ name: f.name.trim(), email: f.email.trim(), password: f.password, inviteCode: first ? undefined : f.inviteCode.trim() }); nav('/', { replace: true }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Registration failed'); }
    finally { setBusy(false); }
  }

  return (
    <AuthLayout title="Create your account" sub={first ? 'You are the first user — your account will be the shop OWNER.' : 'Join your shop as a staff member using the invite code from the owner.'}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm font-medium text-rose-700 dark:text-rose-300">{error}</div>}
        <div><label htmlFor="name">Full name</label><input id="name" autoComplete="name" required value={f.name} onChange={set('name')} placeholder="Asha Patel" /></div>
        <div><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" required value={f.email} onChange={set('email')} placeholder="you@shop.com" /></div>
        <div>
          <label htmlFor="password">Password</label>
          <div className="relative">
            <input id="password" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} value={f.password} onChange={set('password')} placeholder="At least 8 characters" className="pr-11" />
            <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
          {f.password && (
            <div className="mt-2 flex items-center gap-2" aria-label={`Password strength ${st} of 4`}>
              {[1, 2, 3, 4].map((i) => <div key={i} className={`h-1.5 flex-1 rounded-full ${i <= st ? (st <= 1 ? 'bg-danger' : st <= 2 ? 'bg-warn' : 'bg-best') : 'bg-slate-200 dark:bg-slate-700'}`} />)}
              <span className="w-12 text-xs text-slate-500">{['', 'Weak', 'Fair', 'Good', 'Strong'][st]}</span>
            </div>
          )}
        </div>
        <div><label htmlFor="confirm">Confirm password</label><input id="confirm" type={show ? 'text' : 'password'} autoComplete="new-password" required value={f.confirm} onChange={set('confirm')} />{mismatch && <p className="mt-1 text-xs text-danger">Passwords do not match</p>}</div>
        {setup && !first && (
          <div><label htmlFor="invite">Shop invite code</label><input id="invite" required value={f.inviteCode} onChange={set('inviteCode')} placeholder="Ask the shop owner" /><p className="mt-1 text-xs text-slate-500">The owner can find it under Team.</p></div>
        )}
        <button className="btn-primary w-full" disabled={busy || !f.name || !f.email || f.password.length < 8 || mismatch || !f.confirm || (!first && !f.inviteCode)}>
          {busy && <Loader2 className="animate-spin" size={16} />} {first ? 'Create owner account' : 'Create account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-500">Already registered? <Link to="/login" className="font-semibold text-brand hover:underline">Sign in</Link></p>
    </AuthLayout>
  );
}
