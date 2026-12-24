# Pharmacy Chain ERP — Release `v0.3.0` (Complete Professional Edition)

## Summary
Version **`v0.3.0`** closes the remaining operational, accounting, security, and deployment gaps identified after `v0.2.0`.

## Completed Capabilities
1. **Authentication & RBAC Hardening**
   - Salted SHA-256 PIN verification (`hashEmployeePin`) with 5-attempt lockout timer on login.
   - Admin PIN reset and employee activate/deactivate controls inside `EmployeesView`.
   - Strict RBAC module guard in `App.tsx` and permission-filtered Quick Actions on `DashboardView`.
   - License limit enforcement (`maxBranches`, `maxUsers`) when adding branches or employees.
2. **Sales, Purchasing, Inventory & Treasury**
   - **POS**: Enter barcode quick-add, `F9` checkout shortcut, `Rx` prescription warning banner, Sales Returns.
   - **Products**: Duplicate barcode protection, inline Edit Medicine (barcode/price/cost/reorder/Rx), visible CSV import summary (`imported` / `skippedDuplicates`).
   - **Inventory**: Fixed live `daysUntil` date computation, branch-switch safe transfer state, inter-branch transfer history table, CSV export for batches & movements.
   - **Purchasing**: Purchase Returns (`PRET-*`) reversing inventory batch qty, AP/Cash, and GL `1200`.
   - **Treasury & Credit**: Customer Credit Collection (`RCV-*`), Supplier AP Payment (`PAY-*`), Cashbox Shift Open/Reconcile/Close lifecycle, Add Bank Account, Cash ↔ Bank Transfer (`CBT-*`), Quick Operating Expense Voucher (`EXP-*`, GL `5100`), Multi-Currency Exchange Rates (`USD`/`SAR` vs `SDG`).
3. **Financial Reporting & Audit Integrity**
   - Live **Trial Balance**, **Income Statement (P&L)**, **Balance Sheet** (`Assets = Liabilities + Equity + Net Profit`), and **Inventory Valuation & Near-Expiry Risk** with CSV export and Print support.
   - **Audit Chain Integrity Verifier** (`verifyAuditChain`) validating every `prevHash → entryHash` link across the append-only log, plus action filter and CSV export.
   - Added GL `5100` (Operating Expenses) to newly provisioned organizations and Red Sea seed data.
4. **Deployment Infrastructure (`services/cloud-api/` & `src-tauri/`)**
   - Added multi-stage non-root `Dockerfile` and `docker-compose.yml` (PostgreSQL 16 with RLS schema + Redis 7 + NestJS API, environment-only secrets).
   - Bumped versions across frontend, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `services/cloud-api/package.json` to `0.3.0`.

## Security Audit Findings Fixed in `v0.3.0`
- **CONFIRMED (Fixed)**: Login accepted any 4-character PIN → replaced with salted SHA-256 verification and 5-attempt lockout.
- **CONFIRMED (Fixed)**: Unauthorized modules could remain active in `App.tsx` or be navigated from Dashboard quick actions → enforced strict RBAC check.
- **CONFIRMED (Fixed)**: Duplicate product barcodes allowed on create → enforced uniqueness via `addProductValidated` and `updateProduct`.
- **CONFIRMED (Fixed)**: Hardcoded date `2026-12-24` in expiry calculations → replaced with live local system date.

## Honest Runtime Boundaries
- The current preview host is Linux (`Node.js` only; no `rustc`/`cargo`/Tauri CLI/PostgreSQL/Docker).
- Native Windows installer (`.exe`/`.msi`) must be compiled on Windows CI via `.github/workflows/release-windows.yml` tagged `v0.3.0`.
- Cloud API Docker stack must be deployed with a real `.env` containing `POSTGRES_PASSWORD` and `LICENSE_SIGNING_PRIVATE_KEY_PEM`.
