# 08 — Development Phases & Acceptance Checklists

## Phase Roadmap

| Phase | Scope | Status |
| :--- | :--- | :--- |
| Phase 0 | Architecture, repository inspection, DB design, isolation, offline sync, security model, UI system, GitHub CI | **Prepared · Awaiting Approval** |
| Phase 1 | Tauri v2 desktop shell, React shell, SQLite + migrations, settings persistence, login foundation, audit foundation | Blocked (Awaiting Phase 0 Approval) |
| Phase 2 | Organizations, branches, users, permissions, device registry | Planned |
| Phase 3 | Products, medicines, categories, units & conversions, barcode management | Planned |
| Phase 4 | Inventory, batches, expiry tracking, warehouses, transfers, stocktaking | Planned |
| Phase 5 | Suppliers, purchasing, purchase returns | Planned |
| Phase 6 | POS, sales, sales returns, cash shifts, Windows printing | Planned |
| Phase 7 | Double-entry accounting, GL, journals, cashboxes, banks, financial statements | Planned |
| Phase 8 | Cloud backend (NestJS + PostgreSQL + Redis), offline sync engine, conflict resolution | Planned |
| Phase 9 | Consolidated reporting, analytics, encrypted backup & restore | Planned |
| Phase 10 | Windows installer (`.msi`/NSIS), signed auto-update, QA & security audit | Planned |

## Phase 0 Acceptance Checklist

- [x] Repository & host environment inspected honestly (`docs/00-repository-inspection.md`)
- [x] Desktop-first Tauri / Rust / SQLite / NestJS architecture documented (`docs/01-desktop-architecture.md`)
- [x] Database architecture & all 20 SQLite domains documented (`docs/02-database-architecture.md`)
- [x] Organization isolation, branch databases & licensing documented (`docs/03-organization-isolation.md`)
- [x] Offline-first outbox & conflict resolution architecture documented (`docs/04-offline-sync-architecture.md`)
- [x] Security model & 8-role RBAC matrix documented (`docs/05-security-model.md`)
- [x] Bilingual RTL/LTR UI design system documented (`docs/06-ui-design-system.md`)
- [x] GitHub workflow, PR/issue templates & CI workflow prepared (`docs/07-github-workflow.md`, `.github/`)
- [x] Interactive Phase 0 Desktop ERP review shell built for visual & functional verification (`src/`)
- [ ] **User approval to proceed to Phase 1**

## Phase 1 Acceptance Checklist (Not Started)

- [ ] Windows desktop application launches via Tauri v2 shell on Windows 10/11
- [ ] SQLite database opens in WAL mode with `foreign_keys = ON`
- [ ] Versioned migrations run safely & preserve data across restart
- [ ] Language, theme, and window preferences persist in local SQLite
- [ ] Login foundation & local hash-chained audit events recorded
- [ ] Offline status reflected accurately from native connectivity check
- [ ] Rust compilation & Windows packaging verified on Windows runner
