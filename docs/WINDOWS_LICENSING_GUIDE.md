# TOM Pharmacy ERP — Windows Desktop Device-Bound Licensing Guide

> **Scope:** Windows Desktop (`Tauri v2` + `Rust` + `NSIS/MSI`) **only**. Android and mobile builds are untouched.
> **Verification Status:** Automated TypeScript helper tests run in this workspace; Rust `cargo test` and physical two-PC Windows transfer testing **must be executed on Windows hardware / CI** before claiming full two-PC protection verified.

---

## 1. Architecture Overview

| Layer | Component | Responsibility |
| --- | --- | --- |
| **Windows CNG** | `src-tauri/src/licensing/windows_keystore.rs` | Creates/opens a **non-exportable** persisted machine `ECDSA_P256` key (`NCRYPT_MACHINE_KEY_FLAG`, `NCRYPT_EXPORT_POLICY_PROPERTY = 0`) named `TOM_Pharmacy_ERP_Device_Key_P256_v1`. |
| **Windows DPAPI** | `src-tauri/src/licensing/windows_keystore.rs` | Seals `device.license` and `security_state.dpapi` with `CRYPTPROTECT_LOCAL_MACHINE \| CRYPTPROTECT_UI_FORBIDDEN` + static app entropy. |
| **Vendor Signature** | `src-tauri/src/licensing/envelope.rs` | Verifies Ed25519 signatures using **only** the embedded public key (`option_env!("TOM_LICENSE_PUBLIC_KEY_B64")`). Private signing keys never enter the repo or installer. |
| **Runtime Gate** | `src/App.tsx` + `src/components/ActivationScreen.tsx` | Fails closed on desktop startup; blocks First-Run Setup, Login, and every ERP module until Rust performs a live random 32-byte nonce ECDSA challenge-response check. |
| **Off-Device Issuer** | `tools/license-issuer/` | Standalone CLI (never bundled into installer) to generate vendor keys, issue device-bound `.tomlic` licenses, and sign monotonic `.tomrev` revocation lists. |

**Storage Isolation:**
- License artifacts live strictly at `%ProgramData%\TOM Pharmacy ERP\licensing\`:
  - `device.license` (DPAPI-sealed signed `TOMLIC1` envelope)
  - `security_state.dpapi` (DPAPI-sealed failed attempt counter, lockout timestamp, monotonic revocation sequence, revoked ID set)
- **SQLite (`branch_erp.db`), `localStorage`, and JSON/VACUUM backups never store license keys, DPAPI blobs, or private keys.**

---

## 2. Vendor Key Setup (One-Time, Offline)

Run the standalone CLI on a **secure offline administrator workstation**:

```powershell
cd tools\license-issuer
cargo run --release -- keygen --out-dir C:\SecureKeys\TOM-ERP
```

1. Store `vendor_ed25519_private.key` in an encrypted offline vault / HSM backup. **Never commit it to Git or share it.**
2. Copy the printed `TOM_LICENSE_PUBLIC_KEY_B64` value.
3. Add it as a **GitHub Actions Repository Secret** named `TOM_LICENSE_PUBLIC_KEY_B64`.
   `.github/workflows/release-windows.yml` injects it automatically during Windows NSIS/MSI builds.

---

## 3. Issuing a Device-Bound License

1. On the customer's Windows PC, open **TOM Pharmacy ERP**.
2. On the **Activation Screen**, click **Download Request** to save `device_request_<fingerprint>.json`.
   (Contains only the P-256 public key — no hostname, Windows username, IP, MAC address, or private key.)
3. On the offline vendor workstation:

```powershell
cd tools\license-issuer
cargo run --release -- issue `
  --private-key C:\SecureKeys\TOM-ERP\vendor_ed25519_private.key `
  --request C:\Transfer\device_request_AAAABBBBCCCCDDDD.json `
  --license-id LIC-2026-0001 `
  --customer "Al-Nile Central Pharmacy" `
  --edition "Enterprise" `
  --password "OneTime#ActivationPassword" `
  --out C:\Transfer\LIC-2026-0001.tomlic
```

- `--password` is optional and per-license only (stored inside the signed payload as salted iterated SHA-256 hash — never plaintext, never a global master password).
- `--expires <RFC3339>` is optional (omit for perpetual, still revocable).

4. On the customer PC, paste the `TOMLIC1...` token or import `LIC-2026-0001.tomlic`, enter the one-time activation password (if issued with one), and click **Activate This Computer**.

> **Note:** On first launch on Windows, creating the machine-wide CNG key (`NCRYPT_MACHINE_KEY_FLAG`) may require running activation **once as Administrator**.

---

## 4. Offline Revocation & Recovery

### Importing a Signed Revocation List (`.tomrev`)
```powershell
cd tools\license-issuer
cargo run --release -- revoke `
  --private-key C:\SecureKeys\TOM-ERP\vendor_ed25519_private.key `
  --sequence 2 `
  --ids LIC-2026-0001,LIC-2026-0007 `
  --out C:\Transfer\revocation_v2.tomrev
```
In the desktop app: **Settings → Device License → Import Revocation List (.tomrev)**.
The backend enforces **strictly monotonic `sequence` numbers** so older lists cannot downgrade newer revocations.

### Hardware Replacement / Windows Reinstall
1. Revoke the old `licenseId` with a newer `.tomrev`.
2. Export the pharmacy's SQLite/JSON backup (all records remain safe).
3. Install on the new/reinstalled PC, download its new `device_request.json`, and issue a fresh `.tomlic`.
4. Activate and restore the pharmacy backup — restoring a backup never transfers activation from another PC.

---

## 5. Automated Rust Tests (Run on Windows / CI)

```powershell
cd src-tauri
cargo test licensing::tests
```

Verify all 8 unit tests pass:
- `first_launch_requires_activation_and_valid_license_activates`
- `tampered_signature_and_wrong_vendor_key_rejected`
- `copied_license_file_and_wrong_device_token_are_rejected`
- `failed_private_key_challenge_blocks_activation_status`
- `optional_activation_password_is_enforced_without_plaintext_storage`
- `expired_license_is_rejected`
- `revocation_list_enforces_monotonic_sequence_and_revokes_device`
- `persistent_rate_limiter_locks_after_max_failed_attempts`

Also confirm Windows compilation:
```powershell
cargo check --target x86_64-pc-windows-msvc
```

---

## 6. Two-PC Physical Windows Transfer Test Protocol (13 Scenarios)

Perform on **two physically separate Windows 10/11 PCs** (**PC-A** and **PC-B**) before claiming device-bound transfer protection verified:

| # | Test Scenario | Expected Result | Status |
| --- | --- | --- | --- |
| 1 | Fresh install on **PC-A** | Dedicated Activation Screen blocks Setup, Login, and ERP. | Pending Windows test |
| 2 | Enter valid `.tomlic` issued for **PC-A** (plus optional password) | Activates cleanly; Settings → Device License shows `Activated & Bound`. | Pending Windows test |
| 3 | Restart app on **PC-A** (offline) | Starts directly into Setup/Login after live CNG challenge-response. | Pending Windows test |
| 4 | Rename **PC-A** computer name and reboot | Activation remains valid (not bound to hostname/username/MAC). | Pending Windows test |
| 5 | Install newer compatible NSIS/MSI update on **PC-A** | Activation and all SQLite pharmacy records remain intact. | Pending Windows test |
| 6 | Copy installation folder from **PC-A** to **PC-B** | **PC-B** shows Activation Screen (unauthorized). | Pending Windows test |
| 7 | Copy `branch_erp.db` from **PC-A** to **PC-B** | **PC-B** remains blocked until **PC-B** receives its own license. | Pending Windows test |
| 8 | Copy `%ProgramData%\TOM Pharmacy ERP\licensing\device.license` from **PC-A** to **PC-B** | **PC-B** shows `Wrong Computer` (DPAPI unseal fails). | Pending Windows test |
| 9 | Paste/import **PC-A**'s raw `.tomlic` file on **PC-B** | Rejected (`License is bound to a different computer`). | Pending Windows test |
| 10 | Restore ERP JSON backup from **PC-A** onto unactivated **PC-B** | Does NOT bypass activation. | Pending Windows test |
| 11 | Attempt 5 invalid tokens on **PC-B** and restart app | Rate limiter persists across restart (`Retry in ...`). | Pending Windows test |
| 12 | Modify 1 byte inside **PC-A**'s `.tomlic` or import tampered `.tomrev` | Signature verification rejects immediately. | Pending Windows test |
| 13 | Import signed `.tomrev` (higher `sequence`) revoking **PC-A**'s `licenseId`, then try older sequence | **PC-A** locks out with `License Revoked`; older `.tomrev` rejected. | Pending Windows test |

---

## 7. Honest Security Limitations

- **Local Administrator / Kernel Reverse Engineering:** No purely offline desktop software can completely prevent an attacker with local Administrator privileges and a debugger from patching the executable binary itself. Code-signing the Windows installer and verifying updates reduces casual tampering.
- **Offline Revocation Delay:** Without a configured HTTPS revocation server, an offline PC learns of a revocation only when a newer signed `.tomrev` list is imported.
- **Deleting `security_state.dpapi`:** A local administrator who deletes `security_state.dpapi` can reset the local offline revocation sequence/rate limiter (though they still cannot decrypt `device.license` on another PC or forge a vendor Ed25519 signature).
- **Clock Rollback:** Purely offline time checks depend on the local Windows system clock for time-limited (`--expires`) licenses.
