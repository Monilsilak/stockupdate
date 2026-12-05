import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ToastProvider } from './components/Toast';
import { AuthProvider } from './lib/auth';
import { SocketProvider } from './lib/socket';
import { ThemeProvider } from './lib/theme';
import './index.css';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true } } });
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <ThemeProvider><ToastProvider><BrowserRouter><AuthProvider><SocketProvider><App /></SocketProvider></AuthProvider></BrowserRouter></ToastProvider></ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
