# 00 — Repository Inspection Report

Date: 2026-12-24
Phase: 0 (Architecture & Foundation Planning)
Target Product: **Pharmacy Chain ERP** (Windows Desktop First · Sudan)

## 1. Inspection Findings

| Check Item | Verified Result | Classification |
| :--- | :--- | :--- |
| Git repository & GitHub remote | Not initialized (`fatal: not a git repository`). No remote connected. | Requires Action |
| Existing application source | Starter template only: `src/App.tsx` renders an empty `<div></div>`; `src/index.css` contains only `@import "tailwindcss";`. | Clean Slate |
| Frontend framework | React `19.0.1`, Vite `8.3.0`, TypeScript `7.0.2`, Tailwind CSS `4.3.3`, `lucide-react` `0.546.0`. | Compatible |
| Desktop shell (Tauri / Rust) | Not present. No `src-tauri/`, `Cargo.toml`, or Tauri configuration exists. | Pending Phase 1 |
| Host toolchain (`rustc`, `cargo`, `tauri`) | Not installed on the current Linux host container (`rustc: not found`). Node.js `v22.24.0` and `npm` are available. | Environment Limitation |
| Local database (SQLite) | Not present. No schema files or migration runner exist yet. | Pending Phase 1 |
| Cloud backend (NestJS / PostgreSQL / Redis) | Not present. Express `4.21.2` exists in `package.json` template dependencies only. | Pending Phase 8 |
| Existing business features to preserve | None. No custom pharmacy logic, user data, or database files exist. | Safe to Architect |

## 2. Architectural Conflicts Identified

1. **Browser-First Template vs. Windows Desktop First**: The starter repository is a pure web SPA served on port 3000 inside an iframe. It must be wrapped by Tauri v2 (`src-tauri/`) with Rust IPC commands for SQLite, OS keyring, printing, file dialogs, notifications, and update verification.
2. **Missing Native Build Host**: Windows `.exe` / `.msi` / NSIS packaging and Rust compilation **cannot** be executed on this Linux host without Rust, MSVC/WebView2 build tools, or a Windows GitHub Actions runner (`windows-latest`). No installer is claimed to exist at this stage.
3. **No Git / CI Foundation**: Because no `.git` repository or GitHub remote is connected, Phase 0 introduces the complete `.github/` templates and CI workflow definitions so they take effect immediately once connected to GitHub.
4. **No Native `window.alert` / Browser Storage Fallback**: Business data must never rely on browser `localStorage` as the system of record for production ERP transactions. SQLite (WAL mode) accessed solely via controlled Rust Tauri commands is the approved local store.

## 3. Preservation Plan

- Keep the existing `React 19`, `Vite 8`, `TypeScript`, and `Tailwind CSS v4` frontend toolchain untouched and build the desktop-first shell directly inside `src/`.
- Preserve `vite.config.ts` server constraints (including `DISABLE_HMR` handling and `copy-unbundled-src-assets`).
- Keep `metadata.json` permissions clean and avoid unnecessary dependencies until Phase 1 is explicitly approved.
