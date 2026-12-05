import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ReactNode } from 'react';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import Billing from './pages/Billing';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Invoices from './pages/Invoices';
import Login from './pages/Login';
import Margins from './pages/Margins';
import Merchants from './pages/Merchants';
import Register from './pages/Register';
import Team from './pages/Team';

function Protected({ children, owner }: { children: ReactNode; owner?: boolean }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner label="Signing you in…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (owner && user.role !== 'OWNER') return <Navigate to="/billing" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<Protected owner><Dashboard /></Protected>} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="billing" element={<Billing />} />
        <Route path="invoices" element={<Invoices />} />
        <Route path="merchants" element={<Protected owner><Merchants /></Protected>} />
        <Route path="margins" element={<Protected owner><Margins /></Protected>} />
        <Route path="team" element={<Protected owner><Team /></Protected>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
