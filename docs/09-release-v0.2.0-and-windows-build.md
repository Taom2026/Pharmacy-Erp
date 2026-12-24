# Release Notes — Pharmacy Chain ERP v0.2.0

Date: 2026-12-24

## What Changed in v0.2.0

1. **Cloud Backend Foundation (`services/cloud-api/`)**:
   - Added NestJS + TypeScript REST API (`POST /api/v1/sync/push`, `GET /api/v1/sync/pull`, `POST /api/v1/licensing/verify`, `GET /api/v1/health`).
   - Added PostgreSQL multi-tenant schema (`services/cloud-api/sql/0001_cloud_schema.sql`) with **Row-Level Security (RLS)** isolating every tenant by `organization_id`.
   - Added Ed25519 asymmetric license signing/verification service (`LICENSE_SIGNING_PRIVATE_KEY_PEM` read strictly from server env).

2. **SQLite Migration v2 (`src-tauri/migrations/0002_returns_transfers_shifts.sql`)**:
   - Additive migration preserving all v0.1.0 tables and user records.
   - Adds `sales_returns`, `purchase_returns`, `branch_transfers`, `cash_shifts`, `product_units`, `exchange_rates`, and `sync_conflicts`.

3. **Integrated Desktop Features (v0.2.0)**:
   - **Sales Returns** with automatic inventory restoration (`return_in`) and balanced reversal double-entry journal postings.
   - **Inter-Branch Stock Transfers** within the same organization (paired `transfer_out` + `transfer_in` movements, audit log, and outbox event).
   - **Cash Shift Reconciliation** (open/close shift, counted vs. expected GL cashbox balance, automatic variance journal entry).
   - **Bulk CSV Medicine Import** with duplicate-barcode validation.
   - **Multi-Currency Exchange Rates** (`SDG` default, `USD`, `SAR`) in Banks & Currencies.
   - **Financial Statements**: Trial Balance, **Income Statement (P&L)**, and **Inventory Valuation & Near-Expiry Risk Report** with CSV exports.
   - **Backup Restoration (`JSON`)** with schema validation + **Sync Conflict Resolution** UI.

## Building the Native Windows `.exe` / `.msi` Installer

Because the current Linux host does not have `rustc`, `cargo`, or MSVC/WebView2 tools installed, build the native Windows installer on Windows 10/11 or via GitHub Actions:

```powershell
# On Windows 10/11 with Rust + Node.js 22 + WebView2 Build Tools
npm ci
npm run lint
npx @tauri-apps/cli@latest build
```

Or connect your GitHub repository and push tag `v0.2.0` to trigger `.github/workflows/release-windows.yml` on `windows-latest`.
