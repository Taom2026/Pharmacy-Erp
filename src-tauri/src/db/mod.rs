use chrono::Utc;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use thiserror::Error;

const MIGRATION_0001: &str = include_str!("../../migrations/0001_initial_core.sql");
const MIGRATION_0002: &str = include_str!("../../migrations/0002_returns_transfers_shifts.sql");
const MIGRATION_0003: &str = include_str!("../../migrations/0003_optional_branches_and_rbac.sql");
const MIGRATION_0004: &str = include_str!("../../migrations/0004_medical_contracts.sql");
const MIGRATION_0005: &str = include_str!("../../migrations/0005_bank_payments_and_optional_rx.sql");
const MIGRATION_0006: &str = include_str!("../../migrations/0006_admin_initial_setup.sql");
const MIGRATION_0007: &str = include_str!("../../migrations/0007_bank_metadata_and_audit_indexes.sql");
const MIGRATION_0008: &str = include_str!("../../migrations/0008_medicine_packaging_units.sql");

#[derive(Error, Debug)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Migration checksum mismatch for version {0}")]
    ChecksumMismatch(i64),
    #[error("Database integrity check failed: {0}")]
    IntegrityFailed(String),
    #[error("Database mutex poisoned")]
    LockPoisoned,
}

pub struct DatabaseState {
    pub conn: Mutex<Connection>,
    pub db_path: PathBuf,
}

impl DatabaseState {
    pub fn open_and_migrate(app_data_dir: &Path) -> Result<Self, DbError> {
        std::fs::create_dir_all(app_data_dir)?;
        let db_path = app_data_dir.join("branch_erp.db");
        let mut conn = Connection::open(&db_path)?;

        // Enforce WAL durability, strict foreign keys, and lock timeout.
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )?;

        let integrity: String = conn.query_row("PRAGMA integrity_check;", [], |r| r.get(0))?;
        if integrity.to_lowercase() != "ok" {
            return Err(DbError::IntegrityFailed(integrity));
        }

        apply_migrations(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            db_path,
        })
    }

    pub fn checkpoint_wal(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::LockPoisoned)?;
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        Ok(())
    }
}

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

fn apply_migrations(conn: &mut Connection) -> Result<(), DbError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            checksum_sha256 TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )?;

    let migrations: &[(i64, &str, &str)] = &[
        (1, "0001_initial_core", MIGRATION_0001),
        (2, "0002_returns_transfers_shifts", MIGRATION_0002),
        (3, "0003_optional_branches_and_rbac", MIGRATION_0003),
        (4, "0004_medical_contracts", MIGRATION_0004),
        (5, "0005_bank_payments_and_optional_rx", MIGRATION_0005),
        (6, "0006_admin_initial_setup", MIGRATION_0006),
        (7, "0007_bank_metadata_and_audit_indexes", MIGRATION_0007),
        (8, "0008_medicine_packaging_units", MIGRATION_0008),
    ];

    for (version, name, sql) in migrations {
        let checksum = sha256_hex(sql);
        let existing: Option<String> = conn
            .query_row(
                "SELECT checksum_sha256 FROM schema_migrations WHERE version = ?1",
                params![version],
                |r| r.get(0),
            )
            .ok();

        if let Some(stored_checksum) = existing {
            if stored_checksum != checksum {
                return Err(DbError::ChecksumMismatch(*version));
            }
            continue;
        }

        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, checksum_sha256, applied_at) VALUES (?1, ?2, ?3, ?4)",
            params![version, name, checksum, Utc::now().to_rfc3339()],
        )?;
        tx.commit()?;
    }

    Ok(())
}
