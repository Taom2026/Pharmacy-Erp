# 07 — GitHub Workflow & CI Quality Gates

## 1. Branching Model

- `main`: Protected production-ready branch. Requires passing CI, PR review, and zero unresolved security findings.
- `develop`: Integration branch for approved phases.
- `feature/<phase>-<slug>`: Short-lived feature branches (e.g., `feature/p1-tauri-sqlite-init`).
- `hotfix/<slug>`: Emergency fixes branched from `main` and merged back to `main` and `develop`.

## 2. Mandatory CI Checks (`.github/workflows/ci.yml`)

1. **Frontend Type Check**: `npm run lint` (`tsc --noEmit`).
2. **React Production Build**: `npm run build` (`vite build`).
3. **Rust Compilation & Check** *(Windows runner)*: `cargo check --manifest-path src-tauri/Cargo.toml` (activates in Phase 1).
4. **SQLite Migration Tests** *(Windows runner)*: Fresh database upgrade + checksum verification + rollback check (activates in Phase 1).
5. **Dependency Security Audit**: `npm audit --audit-level=high` and `cargo audit` (Phase 1+).
6. **Windows Packaging Validation** *(release tag on `windows-latest`)*: Builds unsigned CI validation artifact before release signing.

## 3. Repository Hygiene Rules

Never commit:
- `.env` files containing real credentials or tokens.
- Ed25519 signing private keys or Windows code-signing `.pfx` certificates.
- Real customer SQLite `.db`, `.db-wal`, `.db-shm` files.
- Production database dumps or backup archives.
