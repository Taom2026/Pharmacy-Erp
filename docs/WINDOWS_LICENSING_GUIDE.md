# TOM Pharmacy ERP — Windows Desktop Installation Password Guide

> **Scope:** Windows Desktop (`Tauri v2` + `Rust` + `NSIS/MSI`) **only**. Android and mobile builds are untouched.
> **Verification Status:** Automated TypeScript helper tests run in this workspace; Rust `cargo test` and physical two-PC Windows transfer testing must be executed on Windows hardware / CI.

## 1. How It Works

Instead of issuing per-device `.tomlic` files or exporting `device_request.json`, Windows Desktop installation is protected by a single **approved installation password** verified in the Rust backend and then **bound locally to the computer**:

1. **First Launch on a Windows PC:**
   - The app opens a dedicated **Installation Password** screen (`ActivationScreen.tsx`).
   - Setup, Login, and all ERP modules stay blocked until Rust verifies the password.
   - Enter the approved installation password once (never stored in plaintext in the repo, binary, SQLite, or backups).
2. **Cryptographic Verification & Rate Limiting:**
   - Verified in constant time (`subtle::ConstantTimeEq`) against a salted **120,000-round SHA-256** hash in `src-tauri/src/licensing/envelope.rs`.
   - Persistent rate limiter (`security_state.dpapi`) locks activation after **5 failed attempts** with exponential cooldown (`30s` up to `15m`).
3. **Device Binding (Windows CNG + DPAPI):**
   - Once accepted, Rust generates/opens a non-exportable machine `ECDSA_P256` key in Windows CNG and runs a live 32-byte nonce challenge-response.
   - It seals a `TOMACT2.` activation record using Windows DPAPI (`CRYPTPROTECT_LOCAL_MACHINE`) at `%ProgramData%\TOM Pharmacy ERP\licensing\device.license`.
   - Subsequent offline launches and compatible app updates succeed immediately without asking for the password again.
   - Copying the installation folder, SQLite database, or `device.license` to another Windows PC fails DPAPI/CNG verification and prompts for the installation password again.

## 2. Rotating the Installation Password

To rotate the password in future releases **without committing plaintext or editing Rust code**:
1. Compute a new salted 120,000-round SHA-256 hash using the `TOM-ACT-PW-V1|` domain prefix.
2. Set these optional GitHub Actions repository secrets:
   - `TOM_INSTALL_PASSWORD_SALT_B64`
   - `TOM_INSTALL_PASSWORD_HASH_HEX`
   - `TOM_INSTALL_PASSWORD_ITERATIONS`
3. Rebuild the Windows installer via `.github/workflows/release-windows.yml`.

## 3. Automated Tests (Run on Windows / CI)

```powershell
cd src-tauri
cargo test licensing::tests
```

Includes tests for:
- `install_password_activates_device_and_persists_offline`
- `copied_install_activation_file_is_rejected_on_second_pc`
- `install_password_rate_limiter_locks_after_max_failed_attempts`
