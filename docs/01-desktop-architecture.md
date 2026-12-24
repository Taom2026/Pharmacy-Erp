# 01 — Desktop-First System Architecture

## 1. Layer Separation Principles

Pharmacy Chain ERP follows strict separation between presentation, privileged native operations, local persistence, and cloud coordination.

```
┌──────────────────────────────────────────────────────────────────────┐
│  React 19 + TypeScript UI Shell (WebView2 on Windows 10/11)          │
│  - Navigation, forms, tables, POS ergonomics, RTL/LTR, Light/Dark    │
│  - Zero direct SQLite access, zero raw filesystem or shell access    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ Typed Tauri v2 IPC Commands (invoke)
┌───────────────────────────────▼──────────────────────────────────────┐
│  Rust Desktop Core (src-tauri/)                                      │
│  - Command authorization & input validation (serde + domain guards)  │
│  - SQLite connection pool, WAL transactions & versioned migrations   │
│  - Native dialogs, Windows printer discovery & ESC/POS / PDF print   │
│  - Barcode scanner HID wedge handler & keyboard shortcut bindings    │
│  - OS Credential Manager (DPAPI / Keyring) for device & sync tokens  │
│  - Local notifications & signed auto-updater verification            │
│  - Background sync scheduler (bounded exponential backoff)           │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
             ┌──────────────────┴──────────────────┐
             ▼                                     ▼
┌─────────────────────────┐           ┌────────────────────────────────┐
│ Branch SQLite Database  │           │ Cloud Backend (NestJS + REST)  │
│ - WAL mode, FK ON       │◄─HTTPS───►│ - PostgreSQL (org-isolated)    │
│ - Local audit log       │ Idempotent│ - Redis (BullMQ sync & jobs)   │
│ - Outbox sync queue     │  Outbox   │ - Auth, Licensing, Backups     │
└─────────────────────────┘           └────────────────────────────────┘
```

## 2. Target Repository Layout (Multi-Platform Ready)

```text
/
├── src/                        # Shared React 19 UI (Desktop-first)
│   ├── app/                    # Shell, layout, router, theme & i18n providers
│   ├── modules/                # 17 permission-gated ERP modules
│   ├── bridge/                 # Typed desktop IPC adapter (Tauri commands)
│   └── components/             # Design system primitives & data grids
├── src-tauri/                  # [Phase 1] Rust desktop host & SQLite engine
│   ├── src/
│   │   ├── commands/           # Scoped Tauri IPC handlers
│   │   ├── db/                 # SQLite pool, migrations, repositories
│   │   ├── hardware/           # Printing, barcode scanner, file dialogs
│   │   ├── security/           # Keyring, DPAPI, CSP, session guard
│   │   └── sync/               # Outbox worker & HTTPS client
│   ├── capabilities/           # Least-privilege Tauri v2 ACL manifests
│   ├── migrations/             # Immutable numbered SQL migration files
│   └── tauri.conf.json         # Window chrome, updater keys, installer spec
├── services/cloud-api/         # [Phase 8] NestJS + PostgreSQL + Redis
├── docs/                       # Phase 0 architecture & acceptance specs
└── .github/                    # PR/issue templates & CI workflows
```

## 3. Native Windows Capabilities Plan (Phase 1+)

| Capability | Native Implementation | Frontend Exposure |
| :--- | :--- | :--- |
| Custom window chrome | Tauri frameless window with `data-tauri-drag-region` | `window_minimize`, `window_toggle_maximize`, `window_close` |
| File open / save dialogs | `tauri-plugin-dialog` | Scoped file pickers returning safe tokens/paths |
| Printing & receipt output | Rust WinSpool enumeration + ESC/POS / PDF spooler | `list_printers`, `print_receipt`, `print_report` |
| Barcode scanner input | HID keyboard wedge timing classifier + focus-free buffer | Typed scan event emitted over Tauri event channel |
| OS notifications | `tauri-plugin-notification` (Windows Toast) | Low-stock, expiry, and sync conflict alerts |
| Secure secrets | Windows Credential Manager via `keyring` crate | Never exposed to JS; used strictly inside Rust |
| Auto-update | `tauri-plugin-updater` with Ed25519 minisign signature | Check/download/prompt UI; user consent required |
| Shutdown safety | Close-request hook flushing WAL checkpoint & active edits | Prevents corrupt writes on Windows exit/logoff |

## 4. Future Platform Compatibility

Business domain models, validation rules, i18n dictionaries, and API DTOs remain platform-agnostic inside TypeScript packages and REST contracts. Future **Web Admin** and **Android Companion** clients will consume the same NestJS REST API without weakening the desktop-first offline SQLite architecture.
