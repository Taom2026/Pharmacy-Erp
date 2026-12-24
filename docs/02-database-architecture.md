# 02 — Local SQLite Database Architecture

## 1. Engine Configuration & Durability

Every branch terminal runs a dedicated SQLite database configured on open:

```sql
PRAGMA journal_mode = WAL;          -- Concurrent reads during writes, crash resilience
PRAGMA synchronous = FULL;          -- Strict durability for financial & stock records
PRAGMA foreign_keys = ON;           -- Enforce referential integrity on every connection
PRAGMA busy_timeout = 5000;         -- Avoid transient lock failures under burst POS writes
PRAGMA temp_store = MEMORY;
```

## 2. Migration & Preservation Rules

- Versioned SQL migration files (`0001_initial_core.sql`, `0002_catalog.sql`, ...), tracked in `schema_migrations (version, checksum, applied_at)`.
- Migrations run inside explicit SQLite transactions before the main workspace opens.
- Checksum verification rejects silently altered migration files.
- **Never** drop, recreate, or overwrite the branch database during application updates.
- Automated pre-migration compressed backup saved to the app data backup directory before applying any schema upgrade.
- Startup integrity verification executes `PRAGMA integrity_check;` and alerts administrators immediately on corruption.

## 3. Initial 20 Database Domains

| # | Domain | Core Tables | Key Constraints & Strategy |
| :--- | :--- | :--- | :--- |
| 1 | Organization context | `organizations`, `org_settings` | Tenant UUID, default currency `SDG`, license tier |
| 2 | Branch context | `branches`, `branch_settings` | Independent `branch_db_id`, timezone `Africa/Khartoum` |
| 3 | Users & permissions | `users`, `roles`, `permissions`, `role_permissions`, `user_branch_roles` | Scoped per org/branch; password hash Argon2id |
| 4 | Device registry | `devices`, `device_sessions` | Hardware fingerprint hash, revocation flag, last seen |
| 5 | Products | `products`, `product_barcodes`, `product_prices` | Isolated per `organization_id`; multi-barcode support |
| 6 | Product categories | `categories` | Hierarchical `parent_id`, Arabic & English names |
| 7 | Units & conversions | `units`, `product_units` | Box / Strip / Tablet conversion factors (exact rational) |
| 8 | Warehouses | `warehouses`, `storage_locations` | Dispensing shelf, cold-chain fridge, main store |
| 9 | Inventory batches | `inventory_batches` | Lot number, `expiry_date`, cost basis, quarantine status |
| 10 | Stock movements | `stock_movements` | Immutable append-only ledger (FEFO allocation) |
| 11 | Suppliers | `suppliers`, `supplier_contacts` | Credit terms, SDG/USD ledger reference |
| 12 | Customers | `customers`, `customer_insurance_profiles` | Chronic profiles, credit limit, balance check |
| 13 | Purchases | `purchase_orders`, `purchase_invoices`, `purchase_lines`, `purchase_returns` | Draft → Posted (immutable) → Reversed |
| 14 | Sales / POS | `cash_shifts`, `sales_invoices`, `sales_lines`, `sales_returns`, `prescriptions` | Offline sequential receipt ID + UUID idempotency |
| 15 | Accounting | `accounts`, `fiscal_periods`, `journal_entries`, `journal_lines`, `currencies`, `exchange_rates` | Double-entry balanced check (`SUM(debit) == SUM(credit)`) |
| 16 | Cashboxes | `cashboxes`, `cashbox_transactions` | Linked to GL asset account and shift |
| 17 | Banks | `bank_accounts`, `bank_transactions` | Multi-currency Sudanese banks (SDG / USD / SAR) |
| 18 | Audit logs | `audit_logs` | Append-only hash-chained event trail (actor, device, diff) |
| 19 | Sync events | `sync_outbox`, `sync_inbox`, `sync_conflicts`, `sync_state` | Unique `event_id`, `idempotency_key`, monotonic cursor |
| 20 | Application settings | `app_settings` | Theme, language (`ar`/`en`), printer defaults, window state |

## 4. Monetary & Quantity Precision

- Monetary amounts are stored as **signed integer minor units** (`INTEGER`, e.g., piasters) with explicit `currency_code` (`SDG` default) to eliminate floating-point rounding errors.
- Exchange rates use scaled fixed-point integers (`rate_scaled`, scale `1e6`) with effective date timestamps.
- Quantities are stored in the **base dispensing unit** as exact scaled integers (`qty_base`) alongside the human-facing unit conversion snapshot on each invoice line.

## 5. Standard Audit & Sync Columns

Operational tables include:
- `id TEXT PRIMARY KEY` (UUIDv7 for time-ordered locality and offline uniqueness)
- `organization_id TEXT NOT NULL`
- `branch_id TEXT NOT NULL`
- `created_at TEXT NOT NULL` (UTC ISO-8601)
- `created_by TEXT NOT NULL`
- `version INTEGER NOT NULL DEFAULT 1`
- `sync_status TEXT NOT NULL DEFAULT 'pending'`
