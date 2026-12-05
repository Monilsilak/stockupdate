import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In dev, /api and /socket.io are proxied to the backend. In Docker, nginx does the same.
const target = process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': target, '/socket.io': { target, ws: true } } },
});
