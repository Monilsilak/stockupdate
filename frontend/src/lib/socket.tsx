import { useQueryClient } from '@tanstack/react-query';
import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { getToken } from './api';
import { useAuth } from './auth';
import { useToast } from '../components/Toast';

const Ctx = createContext<{ live: boolean; online: number }>({ live: false, online: 0 });
export const useLive = () => useContext(Ctx);

/** One socket per signed-in session. Server events invalidate react-query caches so every screen updates live. */
export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [live, setLive] = useState(false);
  const [online, setOnline] = useState(0);

  useEffect(() => {
    if (!user) return;
    const s: Socket = io({ auth: { token: getToken() }, transports: ['websocket', 'polling'] });
    const refresh = () => ['variants', 'warnings', 'dashboard', 'invoices', 'compare', 'margins', 'dead'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    s.on('connect', () => setLive(true));
    s.on('disconnect', () => setLive(false));
    s.on('connect_error', () => setLive(false));
    s.on('presence', (p: { online: number }) => setOnline(p.online));
    s.on('inventory:updated', refresh);
    s.on('invoice:created', refresh);
    s.on('price:updated', refresh);
    s.on('alert:stock', (a: { level: string; label: string; stock: number; baseUnit: string }) =>
      toast(`${a.level === 'CRITICAL' ? '🔴 Critical' : '🟠 Low'} stock: ${a.label} (${a.stock} ${a.baseUnit} left)`, a.level === 'CRITICAL' ? 'error' : 'warn'));
    return () => { s.close(); setLive(false); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <Ctx.Provider value={{ live, online }}>{children}</Ctx.Provider>;
}
