import { api, ApiError } from './api';
import type { InvoicePayload } from './billing';
import type { Invoice } from './types';

const KEY = 'sp.invoiceQueue.v1';
export interface QueuedInvoice { clientId: string; payload: InvoicePayload; preview: Invoice; queuedAt: string; error?: string }

export function readQueue(): QueuedInvoice[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
const write = (q: QueuedInvoice[]) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage full */ } window.dispatchEvent(new Event('sp-queue')); };
export function enqueue(item: QueuedInvoice) { const q = readQueue(); if (!q.some((x) => x.clientId === item.clientId)) q.push(item); write(q); }
export const removeFromQueue = (clientId: string) => write(readQueue().filter((x) => x.clientId !== clientId));

let flushing = false;
/** Replays queued invoices oldest-first. Safe to run repeatedly: the server de-duplicates on clientId. */
export async function flushQueue(): Promise<{ synced: number; failed: number; offline: boolean }> {
  if (flushing) return { synced: 0, failed: 0, offline: false };
  flushing = true;
  let synced = 0, failed = 0, offline = false;
  try {
    for (const item of readQueue()) {
      if (item.error) { failed++; continue; }
      try { await api('POST', '/invoices', item.payload); removeFromQueue(item.clientId); synced++; }
      catch (e) {
        if (e instanceof ApiError && e.isNetwork) { offline = true; break; }
        const msg = e instanceof Error ? e.message : 'Rejected';
        write(readQueue().map((x) => (x.clientId === item.clientId ? { ...x, error: msg } : x)));
        failed++;
      }
    }
  } finally { flushing = false; }
  return { synced, failed, offline };
}
