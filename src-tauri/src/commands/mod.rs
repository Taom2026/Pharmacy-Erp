use crate::db::DatabaseState;
use chrono::Utc;
use rusqlite::params;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{State, Window};
use uuid::Uuid;

#[derive(Serialize)]
pub struct DbHealthReport {
    pub status: String,
    pub wal_mode: String,
    pub applied_migrations: i64,
    pub pending_sync_count: i64,
}

#[tauri::command]
pub fn window_minimize(window: Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_toggle_maximize(window: Window) -> Result<(), String> {
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn window_close(window: Window, db: State<'_, DatabaseState>) -> Result<(), String> {
    let _ = db.checkpoint_wal();
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn db_health_check(db: State<'_, DatabaseState>) -> Result<DbHealthReport, String> {
    let conn = db.conn.lock().map_err(|_| "Database lock error".to_string())?;
    let integrity: String = conn
        .query_row("PRAGMA integrity_check;", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let wal_mode: String = conn
        .query_row("PRAGMA journal_mode;", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let applied_migrations: i64 = conn
        .query_row("SELECT COUNT(*) FROM schema_migrations;", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let pending_sync_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sync_outbox WHERE status IN ('pending', 'retry_wait');",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    Ok(DbHealthReport {
        status: integrity,
        wal_mode,
        applied_migrations,
        pending_sync_count,
    })
}

#[tauri::command]
pub fn settings_get(key: String, db: State<'_, DatabaseState>) -> Result<Option<String>, String> {
    if key.is_empty() || key.len() > 64 {
        return Err("Invalid settings key".into());
    }
    let conn = db.conn.lock().map_err(|_| "Database lock error".to_string())?;
    let val = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .ok();
    Ok(val)
}

#[tauri::command]
pub fn settings_set(
    key: String,
    value_json: String,
    db: State<'_, DatabaseState>,
) -> Result<(), String> {
    if key.is_empty() || key.len() > 64 {
        return Err("Invalid settings key".into());
    }
    // Reject non-JSON payloads
    serde_json::from_str::<serde_json::Value>(&value_json)
        .map_err(|_| "Settings value must be valid JSON".to_string())?;

    let conn = db.conn.lock().map_err(|_| "Database lock error".to_string())?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
        params![key, value_json, Utc::now().to_rfc3339()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn audit_append(
    organization_id: String,
    branch_id: String,
    actor_user_id: String,
    action: String,
    resource_type: String,
    resource_id: String,
    summary: String,
    db: State<'_, DatabaseState>,
) -> Result<String, String> {
    let conn = db.conn.lock().map_err(|_| "Database lock error".to_string())?;
    let prev_hash: String = conn
        .query_row(
            "SELECT entry_hash FROM audit_logs ORDER BY created_at DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "GENESIS".to_string());

    let id = Uuid::now_v7().to_string();
    let created_at = Utc::now().to_rfc3339();
    let mut hasher = Sha256::new();
    hasher.update(
        format!(
            "{prev_hash}|{id}|{organization_id}|{branch_id}|{actor_user_id}|{action}|{resource_type}|{resource_id}|{summary}|{created_at}"
        )
        .as_bytes(),
    );
    let entry_hash = hex::encode(hasher.finalize());

    conn.execute(
        "INSERT INTO audit_logs (id, organization_id, branch_id, actor_user_id, action, resource_type, resource_id, summary, prev_entry_hash, entry_hash, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            id,
            organization_id,
            branch_id,
            actor_user_id,
            action,
            resource_type,
            resource_id,
            summary,
            prev_hash,
            entry_hash,
            created_at
        ],
    )
    .map_err(|e| e.to_string())?;

    Ok(entry_hash)
}

#[derive(Serialize)]
pub struct BackupSnapshotReport {
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub created_at: String,
}

#[tauri::command]
pub fn db_backup_snapshot(db: State<'_, DatabaseState>) -> Result<BackupSnapshotReport, String> {
    let parent = db
        .db_path
        .parent()
        .ok_or_else(|| "Unable to resolve database directory".to_string())?;
    let backups_dir = parent.join("backups");
    std::fs::create_dir_all(&backups_dir).map_err(|e| e.to_string())?;

    let now = Utc::now();
    let file_name = format!(
        "pharmacy_erp_snapshot_{}_{:03}.db",
        now.format("%Y%m%d_%H%M%S"),
        now.timestamp_subsec_millis()
    );
    let target_path = backups_dir.join(&file_name);
    let target_str = target_path
        .to_str()
        .ok_or_else(|| "Non-UTF8 backup path".to_string())?
        .to_string();

    {
        let conn = db.conn.lock().map_err(|_| "Database lock error".to_string())?;
        conn.execute("VACUUM INTO ?1;", params![target_str])
            .map_err(|e| e.to_string())?;
    }

    let bytes = std::fs::read(&target_path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let sha256 = hex::encode(hasher.finalize());

    Ok(BackupSnapshotReport {
        file_name,
        size_bytes: bytes.len() as u64,
        sha256,
        created_at: now.to_rfc3339(),
    })
}

#[tauri::command]
pub fn list_windows_printers() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-Printer | Select-Object -ExpandProperty Name",
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let printers = String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        Ok(printers)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[derive(Serialize)]
pub struct AppInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

