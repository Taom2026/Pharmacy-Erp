# 03 — Organization Isolation, Branch Databases & Licensing

## 1. Hard Multi-Tenant Isolation

Each pharmacy organization is strictly independent:
- Zero cross-organization reads, writes, or catalog sharing.
- Separate users, roles, suppliers, customers, branches, warehouses, inventory batches, and chart of accounts.
- Every cloud PostgreSQL query runs inside a tenant context enforcing `organization_id` via both **application guards** and **PostgreSQL Row-Level Security (RLS)**.
- Each desktop installation binds its local encrypted SQLite database to exactly one authorized `organization_id` and `branch_id` pair.

## 2. Independent Branch Architecture

| Concern | Local Branch Node | Organization HQ (Cloud) |
| :--- | :--- | :--- |
| Primary database | Dedicated SQLite file per branch | Isolated logical tenant / schema in PostgreSQL |
| Offline continuity | Full POS, inventory, cashbox, receipts, audit | Queues changes until branch reconnects |
| Cross-branch stock transfer | Dispatches immutable `transfer_out` event | Routes and reconciles with target branch `transfer_in` |
| Reporting | Instant branch operational reports | Consolidated multi-branch P&L, stock & expiry reports |

## 3. Separate Product Catalog per Organization

- Each organization owns its own medicine catalog: local trade names (Arabic & English), scientific/generic names, ATC class, manufacturer, custom barcodes, tax class, and independent pricing tiers.
- Supports Excel/CSV bulk import with preview, duplicate-barcode validation, and rollback-safe staging tables.
- Supports clean CSV/Excel export via native Windows save dialogs.

## 4. Commercial Licensing Model

| Plan | Billing Cycle | Limits | Offline Grace Policy |
| :--- | :--- | :--- | :--- |
| Monthly Subscription | Monthly | Configurable branch count & active users | Signed Ed25519 token cached locally with grace window |
| Annual Subscription | Yearly | Configurable branch count & active users | Signed Ed25519 token renewed on sync |
| Lifetime License | One-time | Fixed org/branch/user cap + optional support renewal | Hardware-bound signed license certificate |

Security rules for licensing:
- Licenses are signed server-side with an asymmetric private key; the desktop client embeds **only the public verification key**.
- Clock rollback tampering is flagged via monotonic last-seen UTC timestamps stored in the audit chain.
- Expired licenses never delete or lock access to historical financial/export data; they restrict new transactional issuance according to policy until renewed.
