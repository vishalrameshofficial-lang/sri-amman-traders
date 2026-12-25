# Sri Amman Traders ERP

A complete, server-rendered ERP for **Sri Amman Traders** covering GST invoicing, materials & price history, inventory, purchases, customers/suppliers, payments, expenses, financial reports, PDF/Excel exports, employee permissions and an owner audit trail.

Built with **Next.js 15 (App Router) + TypeScript + Tailwind CSS + Prisma + PostgreSQL (Supabase-compatible)**. Authentication is custom (Argon2id + opaque server-side sessions) and does **not** use Supabase Auth.

> The dashboard, reports and lists show only real data from the database. The seed script creates the company settings row and a default warehouse — it does **not** create materials, prices, customers, suppliers, invoices, payments or expenses.

---

## 1. Feature overview

| Area | What it does |
| --- | --- |
| **Dashboard** | Month KPIs (revenue excl. GST, collections, outstanding, expenses; gross/net profit only with `canViewProfit`), recent invoices, low-stock list, invoice status chart. |
| **Billing** | Draft → finalize workflow, manual line editing, customer-specific agreed prices, effective-dated material prices, cost snapshotting, sequential FY invoice numbers, immutable finalized invoices, cancel with stock/ledger reversal. |
| **Invoice PDF** | A4 PDF generated with PDFKit: company header/logo, GSTIN, invoice number/date, transport, vendor code, customer details + GSTIN/state/state code, line items with HSN/ACS, qty, rate, amount, CGST/SGST/IGST split, grand total, amount in words, authorised signature, terms. |
| **Materials & Pricing** | Materials with HSN/ACS, unit, GST rate, selling price, purchase cost (owner/cost-visible roles only), stock across warehouses, price history, scheduled future price changes, customer-specific agreed prices. |
| **Inventory** | Per-warehouse stock balances, stock movements ledger, manual adjustments (owner or `canManageInventory`). |
| **Purchases** | Supplier purchase entry with items, warehouse, stock-in movements and supplier payable tracking; cancellation reverses stock and ledger. |
| **Customers / Suppliers** | Full contact, GSTIN/state details, credit limits, outstanding/advance summary; customer price agreements. |
| **Payments** | Customer receipts allocated to outstanding invoices, supplier payments, advance handling, payment history. |
| **Expenses** | Categorised operating expenses with optional private receipt upload (PDF/JPG/PNG/WEBP) and deletion (audited). |
| **Reports** | Date-range P&L (revenue excl. GST, GST collected, collections, receivables, COGS, gross profit, operating expenses, net profit), monthly trend, expense breakdown, GST rate summary, payment methods, top customers/materials, invoice & expense listings. Exports: full report PDF/Excel plus invoices/payments/stock Excel. |
| **Employees** | Staff accounts with granular permissions, activation/deactivation, password reset. Deactivation/reset revokes sessions immediately. |
| **Settings** | Company profile, bank details, invoice prefix, FY start month, default GST rate, logo upload, warehouses. |
| **Audit log** | Owner-only, append-only record of logins, CRUD on business documents, payments, settings, employee changes, uploads with old/new values. |

### Roles & permissions

There are two roles: `OWNER` (all permissions) and `EMPLOYEE` (explicit permission set).

| Permission key | Default for new employees |
| --- | --- |
| `canCreateInvoice` | ✅ |
| `canViewMaterials` | ✅ |
| `canChangePrice` | ❌ |
| `canChangeGst` | ❌ |
| `canManageCustomers` | ✅ |
| `canRecordPayment` | ✅ |
| `canViewProfit` | ❌ |
| `canManageInventory` | ❌ |
| `canManagePurchases` | ❌ |
| `canManageSuppliers` | ❌ |
| `canManageExpenses` | ❌ |
| `canManageEmployees` | ❌ |

Notable guardrails:

- Purchase cost, scheduled costs, price history, invoice cost fields and profit/report data are redacted server-side unless the actor has `canChangePrice` / `canViewProfit` as appropriate.
- An employee cannot grant permissions they do not hold themselves, cannot edit the owner account or their own account, and cannot modify the owner's permissions.
- Employee management, settings, warehouses and audit log are owner-only / `canManageEmployees`-gated as appropriate.
- `canChangePrice`/`canChangeGst` gate manual unit-price and GST overrides on invoice lines.

---

## 2. Tech stack

- Next.js 15.5 (App Router, React 19), TypeScript (strict)
- Tailwind CSS 3.4 + shadcn/ui-style primitives (Radix primitives, CVA, lucide-react), Recharts for charts, Sonner for toasts
- PostgreSQL via Prisma 6 (`pgbouncer=true` pooled URL for the app, direct URL for migrations)
- Custom auth: `argon2` (Argon2id), opaque random session tokens hashed with SHA-256 in the database, HTTP-only cookie
- Zod validation, Decimal.js for money/GST math
- PDFKit (PDF invoices/reports), ExcelJS (Excel exports)
- File storage: Supabase Storage REST API when configured, otherwise private local `storage/` directory (never under `public/`)

---

## 3. Project structure

```
prisma/
  schema.prisma          # All models, enums, indexes
  migrations/            # SQL migrations
  seed.ts                # Idempotent baseline seed (settings + default warehouse only)
scripts/
  create-owner.ts        # Protected CLI owner bootstrap (npm run setup:owner)
  workflow-test.ts       # End-to-end backend workflow test (WIPES the target DB)
src/
  app/
    (app)/               # Authenticated pages: dashboard, billing, customers, suppliers,
                         # materials, inventory, purchases, payments, expenses, reports,
                         # employees, settings, audit
    api/                 # Route handlers (auth, invoices, billing/catalog, payments,
                         # expenses, uploads, files, materials, customers, suppliers,
                         # purchases, inventory, warehouses, employees, settings, reports,
                         # audit, dashboard, health)
    login/               # Sign-in page
  components/            # UI primitives + feature clients (billing builder, reports charts, etc.)
  lib/                   # api wrapper, auth, permissions, validation, gst, pdf, excel,
                         # storage, dates, rate-limit, redact, audit, owner-setup, constants
  services/              # Transactional business logic (billing, payment, purchase, reports, ...)
  types/                 # Shared DTO types
  middleware.ts          # Fast cookie-presence gate for protected pages
test-output/             # Generated sample PDFs/XLSX from the workflow test (git-ignored)
storage/                 # Local private file storage fallback (git-ignored)
```

---

## 4. Prerequisites

- Node.js 20+ (22 LTS recommended) and npm
- A PostgreSQL database (PostgreSQL 15+): either a Supabase project or any PostgreSQL instance
- Optional (production file storage): a Supabase project with **Storage** enabled and a service-role key

---

## 5. Environment variables

Copy `.env.example` to `.env.local` and fill in values.

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | yes | `development` or `production` (in production the session cookie is marked `Secure` and HSTS is sent). |
| `APP_NAME`, `APP_URL` | no | Informational / deployment metadata. |
| `DATABASE_URL` | yes | PostgreSQL connection for the app. On Supabase use the pooled connection string (port 6543, `pgbouncer=true&connection_limit=1`). |
| `DIRECT_URL` | yes | Direct PostgreSQL connection (port 5432) used by Prisma migrations. For local Postgres the same URL as `DATABASE_URL`. |
| `SESSION_SECRET` | no | Optional, reserved for deployment-level signing/integrations. Opaque sessions do not need it — random tokens are stored hashed in the database. |
| `SESSION_TTL_HOURS` | no | Session lifetime in hours, default `168` (7 days). |
| `DEFAULT_CURRENCY`, `DEFAULT_COUNTRY` | no | Informational; the app uses INR / India. |
| `DEFAULT_STATE`, `DEFAULT_STATE_CODE` | no | Used by seed; defaults to Tamil Nadu / `33`. |
| `INVOICE_PREFIX`, `INVOICE_FINANCIAL_YEAR_START_MONTH` | no | Seed defaults for invoice numbering (`SAT`, April). Editable later in Settings. |
| `COMPANY_NAME`, `COMPANY_LEGAL_NAME` | no | Optional seed overrides for the company settings row. |
| `UPLOAD_MAX_SIZE_MB` | no | Max upload size, default 10 MB. |
| `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` | CLI only | Used only by `npm run setup:owner` (shell env vars or temporary `.env.local` entries). Do not keep them in `.env.local` after setup. |
| `SUPABASE_URL` | optional | Base URL of your Supabase project (e.g. `https://<ref>.supabase.co`). Together with the service-role key enables Supabase Storage. |
| `SUPABASE_SERVICE_ROLE_KEY` | optional | Supabase service-role key. **Server-only — never prefix with `NEXT_PUBLIC_` or expose to the browser.** |
| `SUPABASE_STORAGE_BUCKET_RECEIPTS` | no | Defaults to `receipts`. |
| `SUPABASE_STORAGE_BUCKET_INVOICES` | no | Defaults to `invoices`. |
| `SUPABASE_STORAGE_BUCKET_ASSETS` | no | Defaults to `company-assets`. |
| `STORAGE_DIR` | no | Local storage directory when Supabase Storage is not configured. Defaults to `./storage`. |

Never expose `DATABASE_URL`, `DIRECT_URL`, `SESSION_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` to the client. The app never reads `NEXT_PUBLIC_*` secrets.

### Current local development configuration

This workspace was built and tested **without** real Supabase credentials (none were provided) and **without** handwritten invoice reference images. The local `.env.local` points at a PostgreSQL 17 Docker container:

```
DATABASE_URL="postgresql://postgres:postgres@localhost:55432/sri_amman_traders?schema=public"
DIRECT_URL="postgresql://postgres:postgres@localhost:55432/sri_amman_traders?schema=public"
```

Storage falls back to the local private `storage/` folder. The code paths for Supabase Postgres and Supabase Storage follow the official connection/Storage REST APIs, but must be validated against your real Supabase project when credentials are available.

---

## 6. Local setup

```powershell
cd sri-amman-traders
npm install
Copy-Item .env.example .env.local    # edit values
npm run db:generate                  # prisma generate
npm run db:deploy                    # apply migrations (prisma migrate deploy)
npm run seed                         # baseline settings + default warehouse only

# Create the first owner (CLI only, no HTTP endpoint)
$env:OWNER_NAME="Owner Name"; $env:OWNER_EMAIL="owner@example.com"; $env:OWNER_PASSWORD="Owner#Password123"
npm run setup:owner
Remove-Item Env:OWNER_NAME, Env:OWNER_EMAIL, Env:OWNER_PASSWORD

npm run dev                          # http://localhost:3000
```

Production-style local run:

```powershell
npm run build
npm run start
```

`setup:owner` refuses to run if an owner already exists (serialised with a Postgres advisory lock). Password policy: at least 10 characters, with lowercase, uppercase, digit and special character.

### Starting a local PostgreSQL with Docker (optional)

```powershell
docker run --name sat-postgres -e POSTGRES_PASSWORD=postgres -p 55432:5432 -d postgres:17
docker exec sat-postgres createdb -U postgres sri_amman_traders
```

Then set both URLs to `postgresql://postgres:postgres@localhost:55432/sri_amman_traders?schema=public`.

---

## 7. Connecting Supabase

1. Create a Supabase project.
2. **Database**: In *Project Settings → Database → Connection string*, copy:
   - Pooled (transaction, port 6543) → `DATABASE_URL` (append `?pgbouncer=true&connection_limit=1` as shown in `.env.example`).
   - Direct (port 5432) → `DIRECT_URL`.
3. Apply migrations with `npm run db:deploy` (uses `DIRECT_URL`), then run `npm run seed`.
4. **Storage** (optional but recommended for production): create a Storage service-role key under *Project Settings → API*, then set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and optionally the bucket names. The app auto-creates the buckets as **private** (`public: false`) if missing and accesses them only through server routes with the service-role key. Files are never exposed via public URLs; downloads go through `/api/files` with per-request permission checks.
5. Configure Auth is **not** needed — the app does not use Supabase Auth.
6. If Supabase Storage is not configured, uploads stay on the server's local disk (`storage/`). On ephemeral/serverless hosts you must configure Supabase Storage (or a persistent disk), otherwise uploads are lost on redeploy.

---

## 8. Authentication & security model

- **Passwords**: Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`), strength-checked server-side.
- **Sessions**: 32-byte random opaque token in the `sat_session` cookie; only its SHA-256 hash is stored in `sessions`. Cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, with expiry (default 7 days, `SESSION_TTL_HOURS`). Logout and deactivation/password-reset delete server-side sessions.
- **CSRF / origin checks**: state-changing API requests (`POST`/`PUT`/`PATCH`/`DELETE`) require a same-origin `Origin` (or `Referer`) header when present; mismatches are rejected with 403.
- **Login throttling**: failed logins are limited per `IP|email` (5 failures per 15 minutes → 429). The limiter is in-memory and fits a single Node instance; for multi-instance serverless deployments swap it for a shared store.
- **Server-side authorization**: every API route and every page re-checks the session and permissions on the server. `src/middleware.ts` is only a fast cookie-presence gate.
- **Cost & profit privacy**: server-side DTO redaction hides purchase cost, scheduled costs, price history and invoice cost snapshots from roles lacking the relevant permission; the billing catalog never includes purchase cost.
- **Uploads**: MIME allow-list (PDF, PNG, JPEG, WEBP), size limit, magic-byte verification, random UUID filenames, private storage, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store` on file responses.
- **Security headers** (all routes): `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, HSTS in production, `poweredByHeader: false`.
- **Invoice finalization** is a single database transaction: permission checks, effective-dated price/GST resolution, stock check and deduction, item snapshotting (name, HSN, price, GST, cost), customer outstanding update, per-financial-year invoice sequence, and audit log. Any failure rolls the whole thing back. Finalized invoices reject edits/deletes (409) and can only be cancelled by the owner, which reverses stock and ledger entries and keeps the invoice number intact.
- **Audit log** records actor, action, entity, old/new JSON values, optional reason, IP and timestamp for logins, invoice lifecycle, payments, expenses, purchases, inventory adjustments, settings/warehouse changes, employee changes and uploads.

---

## 9. Business rules implemented

- **Pricing resolution** for a customer/material/date: active customer-specific agreed price (effective-dated) → material selling price (effective-dated `MaterialPrice` schedule, falling back to current price). Manual overrides require `canChangePrice`.
- **GST**: intra-state (customer state code equals company state code) splits tax into CGST + SGST equally; inter-state applies IGST. Customer state code defaults from the selected state. GST overrides require `canChangeGst`.
- **Invoice numbers**: `PREFIX/FY/0001` per financial year (e.g. `SAT/2026-27/0001`), generated inside the finalize transaction using an atomic `InvoiceSequence` row. Drafts have no invoice number until finalized.
- **Stock**: maintained in `stock_balances` per material/warehouse and `stock_movements` ledger; purchases add stock, finalized invoices deduct, cancellations and purchase cancellations reverse.
- **Payments**: customer receipts can be allocated across outstanding invoices (or recorded as advance); over-allocation is rejected. Invoice statuses: `DRAFT`, `FINALIZED`, `PARTIALLY_PAID`, `PAID`, `CANCELLED`.
- **Reporting definitions**: revenue is net of GST (taxable value of finalized/partially paid/paid invoices, excluding cancelled); GST collected is tracked separately from revenue; collections are actual customer receipts; receivables are invoice outstanding amounts; COGS uses snapshotted line costs; gross profit = revenue − COGS; net profit = gross profit − operating expenses. Reports are gated behind `canViewProfit`.
- **Currency**: INR throughout, formatted with Indian number grouping; money rounded half-up to 2 decimals.

---

## 10. Testing

### Backend end-to-end workflow test

```powershell
npm run test:workflow
```

> ⚠️ **This script WIPES the target database** (truncates all application tables) and creates throwaway test accounts and records. Run it only against a dedicated test database, never production.

It exercises the full business flow (owner bootstrap, employees & permissions, suppliers, customers, materials & price schedules, purchases, inventory adjustments, invoices, finalize/cancel rules, payments/allocations, expenses, settings/logo, reports, Excel/PDF exports, audit logs) and writes sample PDFs/XLSX to `test-output/`. The local dev database currently contains test fixture data from this script (`owner@test.local` / `Owner#Password123` plus sample employees/customers/materials) — run `npm run db:reset` or point `.env.local` at a fresh database for a clean start.

### HTTP/UI production smoke test

After `npm run build && npm run start`, a 216-assertion smoke test was run against `http://localhost:3000` covering:

- unauthenticated redirects/401s, login page rendering, `Origin` CSRF rejection, wrong-password handling, cookie `HttpOnly`/`SameSite=Lax`/`Secure`/`Path=/` attributes, tampered-token rejection
- owner access to every page and API, cost redaction in the billing catalog
- receipt upload validation (magic-byte + MIME + size), private file download headers, expense CRUD
- logo upload + settings update, invalid settings rejection
- draft invoice creation → finalize (sequence number, stock, totals, cost snapshot) → PDF (with and without logo) → partial payment allocation → over-allocation rejection
- report KPIs, charts and all PDF/Excel exports
- employee creation, default permission set, login, page/API permission denials, price/GST override denials, cost redaction, employee invoice create/finalize, owner cancel, deactivation revoking live sessions
- audit log entries and filters, logout/session revocation

---

## 11. Deployment

Works on any Node.js host (VPS, Render, Railway, Fly) or Vercel. Requirements:

1. Set all environment variables from section 5 in the hosting provider (server-side only).
2. Build: `npm run build`. Start: `npm run start` (or platform default).
3. Run `npm run db:deploy` during release/build step against `DIRECT_URL` (requires network access to the database).
4. Run `npm run seed` once (idempotent), then bootstrap the owner via `npm run setup:owner` from a trusted shell/one-off job with `OWNER_*` env vars. There is no public owner-registration route.
5. Configure Supabase Storage for uploads on serverless hosts (local disk is ephemeral). On hosts with persistent disks, `STORAGE_DIR` can point to a mounted volume.
6. **Serverless note**: the login rate limiter is in-memory per instance. For multi-instance serverless deployment, back it with a shared store (e.g. Redis/Upstash) before exposing to the internet.
7. **Backups**: enable Supabase point-in-time recovery / daily backups for the database, and back up Storage objects (Supabase Storage or the `storage/` volume) on a schedule. Because the audit log is append-only in the DB, database backups cover it too.

---

## 12. Notes, assumptions & known limitations

- No Supabase project credentials were available in this environment, so schema/migrations were validated against a local PostgreSQL 17 instance (port 55432) and uploads against the local private storage fallback. When you connect your Supabase project, run `npm run db:deploy` and then upload a logo and a receipt to verify Storage in one pass.
- No handwritten invoice images were supplied, so the PDF invoice layout follows the required field list from the specification (company header, GSTIN, invoice no./date, transport, vendor code, bill-to with GSTIN/state/state code, HSN/ACS, qty, rate, amount, CGST/SGST/IGST, grand total, amount in words, authorised signature). Compare a generated PDF with your physical stationery and adjust branding/company details under **Settings → Company Profile**, **Bank Details**, **Logo** before going live.
- The local database contains workflow/smoke test data only — no real business prices, customers or invoices were invented.
- The smoke test script itself lives outside the repository in the temporary tools folder; the reusable in-repo automated test is `npm run test:workflow`, and sample generated documents remain in `sri-amman-traders/test-output/`.

---

## 13. Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server. |
| `npm run build` | Generate Prisma client and build Next.js. |
| `npm run start` | Start production server. |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`). |
| `npm run db:generate` | `prisma generate`. |
| `npm run db:validate` | Validate Prisma schema with `.env.local`. |
| `npm run db:migrate` | Create/apply migrations in development. |
| `npm run db:deploy` | Apply committed migrations (production). |
| `npm run db:studio` | Launch Prisma Studio. |
| `npm run db:reset` | Reset local database and re-run migrations + seed (**destructive**). |
| `npm run seed` | Idempotent baseline seed (company settings + default warehouse only). |
| `npm run setup:owner` | Protected CLI bootstrap of the first owner account. |
| `npm run test:workflow` | End-to-end backend workflow test (**wipes target DB**). |
