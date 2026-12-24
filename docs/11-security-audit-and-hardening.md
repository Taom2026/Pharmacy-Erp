# 11 — Security Audit, Data Integrity & Hardening Report (`v0.4.1`)

## Scope
Targeted code review and automated hardening of the **Pharmacy Chain ERP** workspace prior to external Windows/Tauri packaging and Cloud API deployment.

All findings below are classified per audit discipline:
- **CONFIRMED**: Verified directly in source code and remediated in `v0.4.1`.
- **NEEDS_VALIDATION**: Requires native Windows runtime, Rust toolchain, PostgreSQL/Redis, or Docker environment outside this Linux preview host.

---

## Confirmed Findings & Remediations (`v0.4.1`)

### 1. FEFO Allocation Dispensing Expired Stock (P0 — Patient Safety)
- **Severity**: Critical (P0)
- **Affected Files**: `src/store/erpStore.ts`, `src/components/erp/CoreOpsViews.tsx`
- **Root Cause**: `postSaleTransaction` sorted branch batches by `expiryDate` ascending without excluding batches where `expiryDate < today`. `postBranchTransfer` likewise permitted transferring expired lots between branches, and `PosSalesView` counted expired stock in available inventory.
- **Fix**:
  - Added exported `localTodayIso()` (`YYYY-MM-DD`, local calendar date) in `src/store/erpStore.ts`.
  - Excluded expired batches (`expiryDate < todayIso`) from FEFO allocation in `postSaleTransaction` and reported sellable vs. expired-blocked quantities when refusing sale.
  - Blocked non-integer or non-positive quantities in `postSaleTransaction` and `postBranchTransfer`, and blocked transferring expired batches in `postBranchTransfer`.
  - Updated `PosSalesView` to show sellable stock separately from blocked expired quantities, and `InventoryView` to add an expiry filter (`all` / `healthy` / `near_expiry` / `expired`), mark expired lots explicitly, and exclude expired lots from the branch-transfer selector.
  - Added low-stock indicator in `ProductsView` based on active branch sellable (non-expired) stock vs. `reorderLevel`.

### 2. Cross-Tenant Lookup & Credit Limit Enforcement Gaps (P0 — Tenant Isolation & Financial Integrity)
- **Severity**: Critical (P0)
- **Affected File**: `src/store/erpStore.ts`
- **Root Cause**:
  - `postSaleTransaction` could resolve a `customerId` or `prescriptionId` without strictly matching `orgId`, and did not reject an already-dispensed prescription or missing customer on credit sales.
  - `postSalesReturn` updated customer balance without verifying `orgId`.
  - Credit sales did not enforce `customer.creditLimitMinor` when configured (`> 0`).
- **Fix**:
  - Enforced `orgId` scoping on customer and prescription lookups in `postSaleTransaction` and `postSalesReturn`.
  - Rejected credit sales missing a valid same-organization customer or exceeding `customer.creditLimitMinor` (when `> 0`).
  - Rejected already-dispensed prescriptions during checkout.

### 3. Cross-Tenant Sync Cursor Leak (P1 — Multi-Tenant Cloud API)
- **Severity**: High (P1)
- **Affected File**: `services/cloud-api/src/modules/sync/sync.service.ts`
- **Root Cause**: `pullDelta` returned the global sequence counter `this.seq` instead of a tenant-scoped cursor, leaking activity progression across organizations.
- **Fix**: Returned `tenantCursor` derived from the last event `seq` returned for that organization (or `sinceSeq` if none).

### 4. Uncaught Crypto Exceptions in License Verification (P1 — Cloud API Stability)
- **Severity**: High (P1)
- **Affected File**: `services/cloud-api/src/modules/licensing/licensing.service.ts`
- **Root Cause**: `verifyLicense` could throw on empty, malformed, or incompatible base64 signatures / PEM keys instead of failing closed.
- **Fix**: Wrapped signature verification in `try/catch` and failed closed by returning `false`.

### 5. Permissive Backup Restore & State Loader Validation (P1 — Data Integrity)
- **Severity**: High (P1)
- **Affected File**: `src/store/erpStore.ts`
- **Root Cause**: `loadErpState` and `restoreErpStateFromJson` performed shallow structural checks and did not strictly validate `schemaVersion === ERP_SCHEMA_VERSION`, non-empty `organizations`/`branches`, or all core arrays before replacing state.
- **Fix**: Enforced strict schema version, non-empty tenant/branch arrays, and core array validation in both `loadErpState` and `restoreErpStateFromJson`, with safe defaults for optional extension arrays (`purchaseReturns`, `salesReturns`, `branchTransfers`, `shiftHistory`, `vouchers`, `exchangeRates`).

### 6. Stale Disabled-User Session Persistence (P1 — Access Control)
- **Severity**: High (P1)
- **Affected File**: `src/App.tsx`
- **Root Cause**: If an active signed-in employee was disabled (`isActive = false`) or removed while holding a session in `pharmacy_erp_session_v1`, the session remained mounted.
- **Fix**: Added an active-employee guard `useEffect` that clears `pharmacy_erp_session_v1` and returns the user to the login screen immediately.

### 7. Cashbox Shift Reconciliation Empty-Input False Shortage (P2 — Accounting Accuracy)
- **Severity**: Medium (P2)
- **Affected File**: `src/components/erp/FinanceAdminViews.tsx`
- **Root Cause**: `Number(countedMap[cb.id] ?? bal.netMinor / 100)` converted a cleared empty string `""` into `0`, posting a false cash shortage journal on shift close.
- **Fix**: Trimmed input, defaulted blank input to expected ledger balance (`bal.netMinor / 100`), rejected non-finite or negative entries with a clear error message, and surfaced `!res.ok` errors.

### 8. Print Engine & POS `F9` Modal Collision (P3/P4 — Usability & Printing)
- **Severity**: Low-Medium (P3/P4)
- **Affected Files**: `src/index.css`, `src/components/DesktopSidebar.tsx`, `src/components/TitleBar.tsx`, `src/components/DesktopStatusBar.tsx`, `src/components/erp/CoreOpsViews.tsx`
- **Fix**:
  - Added `@media print` stylesheet hiding `.no-print`, navigation chrome, and buttons while flattening dialogs onto clean white/black printable layout.
  - Added `no-print` class to shell chrome components.
  - Guarded the POS `F9` checkout shortcut against active dialogs (`[role="dialog"]`), receipt preview modal, key repeat, modifier keys, and `<textarea>`/`<select>` focus.

---

## Items Requiring External Runtime Validation (`NEEDS_VALIDATION`)
This development host runs Linux with Node.js/npm only (no `rustc`/`cargo`/Tauri CLI, Windows OS, PostgreSQL, Redis, or Docker). The following items were **not** executed here and must be verified in CI or on a target Windows/Docker environment:
1. `cargo check` / `tauri build` for Windows `.exe` / `.msi` installers and `#[cfg(target_os = "windows")]` PowerShell printer discovery (`list_windows_printers`).
2. SQLite `VACUUM INTO` snapshot creation (`db_backup_snapshot`) on Windows NTFS paths and WAL recovery tests.
3. NestJS Cloud API compilation/runtime against live PostgreSQL and Redis via `services/cloud-api/docker-compose.yml`.
4. Physical thermal receipt printer, barcode label printer, and USB HID barcode scanner tests on Windows 10/11.
5. Production authentication hardening: server-side JWT/Argon2 password verification, HTTPS enforcement, and hardware-bound signed license keys before real multi-branch rollout.
