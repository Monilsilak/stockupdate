# StockPulse — MERN edition

Multi-unit inventory · live FIFO billing · supplier intelligence · margin-leakage analytics, for a hardware / building-supplies shop.
**MongoDB · Express · React · Node.js (TypeScript) · Socket.io · Docker**

Includes **Register** and **Login** pages (JWT auth, bcrypt, role-based access: OWNER / STAFF).

---

## 1. Run it (Docker is the only thing you need)

1. Install **Docker Desktop** (Windows / Mac) or Docker Engine + Compose (Linux): https://docs.docker.com/get-docker/
   Start it and wait until it says "Docker is running".
2. Unzip this folder, open a terminal **inside** it (the folder containing `docker-compose.yml`).
3. Run:

   ```bash
   docker compose up --build
   ```
   The first build takes a few minutes. Wait until you see `StockPulse API listening on :4000`.
4. Open **http://localhost:3000**

To stop: press `Ctrl+C`, then `docker compose down` (your data stays in a Docker volume).
To wipe all data and start over: `docker compose down -v`.

### Demo logins (12 months of generated demo data load on first start)

| Role  | Email                    | Password   |
|-------|--------------------------|------------|
| Owner | owner@stockpulse.dev     | owner123   |
| Staff | staff@stockpulse.dev     | staff123   |

### Register page

* **First account ever** on an empty database becomes the **OWNER**.
* Afterwards, new accounts must enter the **shop invite code** (default `stockpulse-staff`; owner sees it under **Team**) and join as **STAFF**. The owner can promote/disable people on the Team page.
* With the demo data loaded, an owner already exists — so register as staff with the invite code, or start with an empty database:

### Use your real data instead of demo data

```bash
# put this in a file named .env next to docker-compose.yml, then:  docker compose down -v && docker compose up --build
SEED_DEMO_DATA=false
```
Open the app → Register → you are the owner. Add merchants, products, and record purchases.
Already running with demo data? `docker compose exec backend node dist/seed/cli.js clean` removes everything.

Change `JWT_SECRET` and `STAFF_INVITE_CODE` in `.env` (see `.env.example`) before putting this anywhere public.

---

## 2. What's inside

| Feature | Where |
|---|---|
| Register / Login, JWT, bcrypt, rate-limited auth, no account enumeration | `backend/src/routes/auth.ts`, `frontend/src/pages/Login.tsx`, `Register.tsx` |
| Role-based access (OWNER sees costs, margins, merchants, team; STAFF bills and views stock) enforced **on the server** | `middleware/auth.ts`, route guards |
| Multi-unit products (stock in a base unit; boxes/rolls/pallets via conversion factors), variants (size/grade/…) | `models.ts`, Inventory page |
| Stock warnings: Healthy / Low / Critical with days-of-cover and suggested reorder qty | `services/inventory.ts` |
| **Best-merchant engine**: 50% price (avg + latest), 25% price stability, 25% delivery (lead time + on-time rate); price-trend chart | `services/merchants.ts`, Merchants page |
| **FIFO billing**: consumes oldest purchase batches, records COGS, GST per line, item + invoice discounts, never oversells | `services/billing.ts`, `stockOps.ts` |
| **Atomic** stock updates: MongoDB multi-document transactions (replica set) **plus** conditional updates (`stock >= qty`) | `db.ts` (`runAtomic`) |
| Append-only **stock ledger** (app-level immutability) | `models.ts` |
| **Offline billing**: bills queue in the browser and sync later; server de-duplicates with a client-generated id | `lib/offlineQueue.ts`, `Invoice.clientId` |
| **Margin-leakage** detection (over-discounting, cost hike with stale price, wastage) with suggested prices | `services/analytics.ts`, Margins page |
| Seasonal demand (12-month category curves), dead-stock buckets (30/60/90 days) | Margins page |
| Live updates via **Socket.io** (LIVE pill, stock alerts, auto-refresh) | `socket.ts`, `frontend/src/lib/socket.tsx` |
| Invoice print / Save-as-PDF, barcode-scanner friendly (type + Enter), dark/light mode, mobile layout | Billing / Invoices pages |

### Architecture

```
Browser (React + Vite + Tailwind + React Query)
   │  http://localhost:3000  → nginx serves the SPA and proxies /api and /socket.io
   ▼
Express API (TypeScript, zod validation, JWT)  ◄──► Socket.io
   ▼
MongoDB 7 (single-node replica set → transactions)
```

### Project layout

```
docker-compose.yml        mongo + backend + frontend
backend/   Express API, Mongoose models, services, seed, scripts/smoke.ts
frontend/  React app (Vite), nginx.conf, Dockerfile
```

### Useful commands

```bash
docker compose logs -f backend                       # API logs
docker compose exec backend node dist/seed/cli.js user "Name" email@x.com Password1 STAFF   # add a user
docker compose exec backend node dist/seed/cli.js            # reload demo data (replaces everything)
```

Without Docker (needs Node 20+ and a MongoDB replica set): `cd backend && cp .env.example .env && npm i && npm run dev`, and `cd frontend && npm i && npm run dev` (http://localhost:5173, proxies to :4000).
API smoke test (backend running with demo data): `cd backend && API=http://localhost:4000 npm run smoke`.

---

## 3. Honest notes

* All demo data is **synthetic** (generated by a seeded simulation) — don't present it as real shop data.
* Sales **returns** are not implemented in this edition.
* Ledger immutability is enforced in application code (MongoDB has no triggers); someone with direct database access could still alter it.
* The offline queue lives in the browser's localStorage (web only; not a native mobile app).
* The invoice PDF uses the browser print dialog (choose "Save as PDF").

## 4. Resume bullets (adapt to what you actually built / can explain)

* Built **StockPulse**, a full-stack MERN (TypeScript) inventory & billing platform with JWT auth and OWNER/STAFF role-based access, fully containerised with Docker Compose (MongoDB replica set, Express API, React/nginx).
* Implemented **FIFO stock costing** with atomic billing via MongoDB multi-document transactions and idempotent offline-invoice sync (client-generated IDs), preventing overselling under concurrent sales.
* Designed a **supplier scoring engine** (price, price stability, delivery reliability) and **margin-leakage analytics** (discounting, cost hikes, wastage) with seasonal and dead-stock reports.
* Added real-time updates with Socket.io, zod-validated REST APIs, rate-limited auth, and a responsive React UI with dark mode and charts (Recharts).

Interview prep: be ready to explain *why* a replica set is needed (transactions), how FIFO batches are consumed, how idempotency works (`clientId`), and how you'd add returns, tests and CI.
