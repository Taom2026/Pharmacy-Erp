# 12 — Cloud Auto-Update Architecture (`Windows Desktop`)

## What Is Implemented Now
1. **Cloud API Manifest Endpoint (`services/cloud-api/src/modules/updates/`)**:
   - `GET /api/v1/updates/windows/latest.json?channel=stable|beta&currentVersion=0.4.1`
     - Returns a Tauri v2-compatible JSON manifest (`version`, `notes`, `pub_date`, `platforms["windows-x86_64"].{ url, signature }`).
     - Returns `204 No Content` when no newer **signed** update is configured.
     - Strictly validates `https://` URLs and blocks loopback/private network addresses and embedded URL credentials.
   - `GET /api/v1/updates/status?channel=stable|beta&currentVersion=0.4.1`
     - Returns non-secret update metadata (`configured`, `channel`, `latestVersion`, `pubDate`, `signed`, `updateAvailable`).
   - All values come from server-side environment variables (`UPDATE_*` and `UPDATE_BETA_*` listed in `services/cloud-api/.env.example`).

2. **Desktop Update Manager (`src/store/updaterStore.ts` & `src/components/erp/CloudUpdatesCard.tsx`)**:
   - Accessible under **Settings → Cloud Desktop Auto-Update**.
   - Supports both **GitHub Releases API** (`https://api.github.com/repos/Taom2026/Pharmacy-Erp/releases/latest`) and your self-hosted **Cloud API Tauri manifest**.
   - Enforces `https://`, blocks private/loopback hosts, uses a 10-second request timeout, compares SemVer safely, and validates installer download domains.
   - Displays signature presence (`.sig` asset or manifest `signature`), plain-text release notes, pre-update SQLite snapshot backup trigger, and safe download trigger without bypassing Windows installation consent.
   - Supports optional startup update check when online and surfaces a non-intrusive notice in the header alerts popover.

3. **Native Shell Hook (`src-tauri/src/commands/mod.rs`)**:
   - Added dependency-free `get_app_info` command returning the compiled binary `version`, `os`, and `arch`.
   - `src/bridge/desktopBridge.ts` defines typed `nativeCheckAppUpdate()` / `nativeInstallAppUpdate()` hooks ready to connect to `tauri-plugin-updater` once your signing keypair is generated.

4. **CI Release Signing Hook (`.github/workflows/release-windows.yml`)**:
   - Passes `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` from GitHub repository secrets when configured.

---

## Enabling Full Native Signed One-Click Auto-Updates (Production Checklist)
To avoid breaking CI with a fake placeholder public key, `tauri-plugin-updater` is intentionally **not** hardcoded with a dummy key yet. When ready to ship signed releases:

1. Generate an official Tauri minisign keypair on a secure machine (never commit the private key):
   ```bash
   npx @tauri-apps/cli signer generate -w ~/.tauri/pharmacy-erp.key
   ```
2. Add the **private key** content and password as GitHub Repository Secrets:
   - `TAURI_SIGNING_PRIVATE_KEY`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
3. Add `tauri-plugin-updater = "2"` to `src-tauri/Cargo.toml`, register `.plugin(tauri_plugin_updater::Builder::new().build())` in `src-tauri/src/lib.rs`, and configure `plugins.updater` in `src-tauri/tauri.conf.json` with your **public key** and HTTPS endpoint (`https://api.pharmacychain.sd/api/v1/updates/windows/latest.json`).
4. Add `"updater:default"` to `src-tauri/capabilities/default.json` and implement `update_check` / `update_install_verified` commands calling `app.updater()`.
5. Always test upgrade + rollback compatibility against a copied branch SQLite database before rolling out to all branches.
