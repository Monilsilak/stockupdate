import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { config } from './config';
import { verifyToken } from './middleware/auth';
import type { StockStatus } from './lib/stock';

let io: Server | null = null;

export function initSocket(server: HttpServer) {
  io = new Server(server, {
    cors: { origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(','), credentials: true },
    pingInterval: 10000, pingTimeout: 8000,
  });
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) return next(new Error('unauthorized'));
      socket.data.user = verifyToken(token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    io!.emit('presence', { online: io!.engine.clientsCount });
    socket.on('disconnect', () => setTimeout(() => io?.emit('presence', { online: io!.engine.clientsCount }), 50));
  });
  return io;
}

export interface InventoryUpdate { variantId: string; stock: number; status: StockStatus; reason: 'SALE' | 'PURCHASE' | 'DAMAGE' | 'RETURN' | 'EDIT' }
export interface StockAlert { level: 'LOW' | 'CRITICAL'; variantId: string; label: string; sku: string; stock: number; baseUnit: string }

export const emitInventoryUpdated = (u: InventoryUpdate) => io?.emit('inventory:updated', u);
export const emitStockAlert = (a: StockAlert) => io?.emit('alert:stock', a);
export const emitPriceUpdated = (p: { variantId: string; sellingPrice: number }) => io?.emit('price:updated', p);
export const emitInvoiceCreated = (p: { id: string; numberLabel: string; total: number }) => io?.emit('invoice:created', p);
