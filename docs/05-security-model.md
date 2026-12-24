# 05 — Desktop Security Model & RBAC Matrix

## 1. Security Principles

- **Deny by Default**: Every Tauri command and NestJS endpoint rejects requests without an authenticated, authorized session matching `organization_id` and `branch_id`.
- **Zero Secrets in Frontend**: API tokens, device keys, and encryption keys live strictly in Windows Credential Manager (DPAPI) via Rust — never in React state, `.env` client vars, or `localStorage`.
- **Strict Tauri v2 Capabilities**: No unrestricted `shell`, `fs:write-all`, or arbitrary HTTP origins allowed in capability manifests.
- **Strict Content Security Policy (CSP)**: Disallow inline script execution (`script-src 'self'`), remote scripts, and insecure HTTP endpoints.
- **Encrypted Sensitive Storage**: SQLCipher (or OS-level encrypted key envelope for sensitive columns/backups) protects local branch data at rest on stolen laptops.
- **Password Security**: Argon2id hashing with per-user salt; constant-time verification; account lockout backoff after repeated failures.
- **Signed Auto-Updates**: Updates downloaded strictly over HTTPS and verified with an Ed25519 signature before presenting the install prompt.

## 2. Role-Based Access Control (8 Target Roles)

| Module | Owner | Chain Admin | Branch Mgr | Pharmacist | Cashier | Accountant | Inventory Mgr | Auditor |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Dashboard | Full | Full | Full | Read | Shift | Full | Stock | Read |
| Organizations | Full | Manage | — | — | — | — | — | Read |
| Branches | Full | Full | Read | — | — | Read | Read | Read |
| Products & Medicines | Full | Full | Edit | Read | Read | Read | Edit | Read |
| Inventory | Full | Full | Full | Read | — | Read | Full | Read |
| Purchasing | Full | Full | Approve | — | — | Post | Create | Read |
| Sales / POS | Full | Full | Full | Dispense | Sell | Read | — | Read |
| Customers | Full | Full | Full | Read | Create | Read | — | Read |
| Suppliers | Full | Full | Edit | — | — | Read | Edit | Read |
| Prescriptions | Full | Read | Read | Full | — | — | — | Read |
| Accounting | Full | Read | — | — | — | Full | — | Read |
| Cashboxes | Full | Full | Full | — | Own Shift | Full | — | Read |
| Banks | Full | Read | — | — | — | Full | — | Read |
| Employees | Full | Full | Branch | — | — | Payroll | — | Read |
| Reports | Full | Full | Branch | Rx | Own Shift | Financial | Inventory | Full |
| Audit Logs | Read | Read | Branch | — | — | Finance | Stock | Full |
| Settings | Full | Org | Branch | Prefs | Prefs | Prefs | Prefs | Prefs |

## 3. Audit Trail Integrity

Every security-sensitive action writes an append-only audit entry containing:
`event_id`, `organization_id`, `branch_id`, `actor_user_id`, `device_id`, `action`, `resource_type`, `resource_id`, `before_hash`, `after_hash`, `prev_entry_hash`, `created_at_utc`.
No UI action or ordinary user role can edit or delete audit records.
