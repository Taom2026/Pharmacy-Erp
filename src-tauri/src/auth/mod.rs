use crate::db::DatabaseState;
use chrono::Utc;
use rand::RngCore;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tauri::State;

/// Initial primary administrator verifier (PBKDF2-HMAC-SHA256, 120,000 iterations).
/// Plaintext password is NEVER stored in source code, logs, frontend config, or SQLite.
const INITIAL_ADMIN_SALT_HEX: &str = "e924ba3ef896333e23bfc0a0b2681318";
const INITIAL_ADMIN_HASH_HEX: &str =
    "41c211e7d1d4f402e1cbf0f717ccda9fc51c9f0cc71b74acf33af2a887675368";
const PBKDF2_ITERATIONS: u32 = 120_000;
const RATE_LIMIT_KEY: &str = "admin_auth_rate_limit_v1";
const MAX_FAILED_LOGINS: u32 = 5;
const BASE_LOCK_SECS: i64 = 30;
const MAX_LOCK_SECS: i64 = 15 * 60;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LoginRateLimitState {
    failed_attempts: u32,
    locked_until_epoch_secs: Option<i64>,
}

/// Safe public administrator status DTO — never exposes password hashes or salts.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminAccountStatusDto {
    pub initialized: bool,
    pub admin_id: Option<String>,
    pub username: Option<String>,
    pub display_name: Option<String>,
    pub org_id: Option<String>,
    pub is_primary: bool,
    pub is_active: bool,
    pub must_change_password: bool,
    pub initial_setup_completed: bool,
    pub setup_completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminAuthResultDto {
    pub ok: bool,
    pub locked: bool,
    pub retry_after_secs: i64,
    pub account: Option<AdminAccountStatusDto>,
    pub error_ar: Option<String>,
    pub error_en: Option<String>,
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut k_pad = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let h = Sha256::digest(key);
        k_pad[..32].copy_from_slice(&h);
    } else {
        k_pad[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; BLOCK_SIZE];
    let mut opad = [0x5cu8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        ipad[i] ^= k_pad[i];
        opad[i] ^= k_pad[i];
    }

    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(data);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner_hash);
    let mut out = [0u8; 32];
    out.copy_from_slice(&outer.finalize());
    out
}

/// RFC 2898 PBKDF2-HMAC-SHA256 deriving 32 bytes (single block, matches Web Crypto PBKDF2-SHA256).
pub fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let rounds = iterations.max(50_000);
    let mut first_input = Vec::with_capacity(salt.len() + 4);
    first_input.extend_from_slice(salt);
    first_input.extend_from_slice(&1u32.to_be_bytes());

    let mut u = hmac_sha256(password, &first_input);
    let mut t = u;
    for _ in 1..rounds {
        u = hmac_sha256(password, &u);
        for b in 0..32 {
            t[b] ^= u[b];
        }
    }
    t
}

fn verify_pbkdf2_hex(password: &str, salt_hex: &str, expected_hash_hex: &str, iterations: u32) -> bool {
    let Ok(salt) = hex::decode(salt_hex) else {
        return false;
    };
    if expected_hash_hex.len() != 64 || iterations < 50_000 {
        return false;
    }
    let derived_hex = hex::encode(pbkdf2_hmac_sha256(password.as_bytes(), &salt, iterations));
    derived_hex
        .as_bytes()
        .ct_eq(expected_hash_hex.to_ascii_lowercase().as_bytes())
        .unwrap_u8()
        == 1
}

fn hash_new_password(password: &str) -> (String, String, u32) {
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let hash = pbkdf2_hmac_sha256(password.as_bytes(), &salt, PBKDF2_ITERATIONS);
    (hex::encode(hash), hex::encode(salt), PBKDF2_ITERATIONS)
}

fn is_valid_username(raw: &str) -> bool {
    let u = raw.trim().to_ascii_lowercase();
    if u.len() < 3 || u.len() > 32 {
        return false;
    }
    let mut chars = u.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_lowercase() && !first.is_ascii_digit() {
        return false;
    }
    chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '_' || c == '-')
}

fn validate_password_policy(password: &str) -> Result<(), (&'static str, &'static str)> {
    if password.len() < 8 {
        return Err((
            "كلمة المرور يجب أن لا تقل عن 8 أحرف.",
            "Password must be at least 8 characters long.",
        ));
    }
    if password.len() > 128 {
        return Err((
            "كلمة المرور طويلة جداً (الحد الأقصى 128 حرفاً).",
            "Password is too long (max 128 characters).",
        ));
    }
    let has_letter = password.chars().any(|c| c.is_ascii_alphabetic());
    let has_digit = password.chars().any(|c| c.is_ascii_digit());
    if !has_letter || !has_digit {
        return Err((
            "يجب أن تحتوي كلمة المرور على حروف وأرقام معاً.",
            "Password must include both letters and numbers.",
        ));
    }
    Ok(())
}

fn load_rate_limit(conn: &Connection) -> LoginRateLimitState {
    conn.query_row(
        "SELECT value_json FROM app_settings WHERE key = ?1",
        params![RATE_LIMIT_KEY],
        |r| r.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| serde_json::from_str::<LoginRateLimitState>(&s).ok())
    .unwrap_or_default()
}

fn save_rate_limit(conn: &Connection, st: &LoginRateLimitState) {
    if let Ok(json) = serde_json::to_string(st) {
        let _ = conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![RATE_LIMIT_KEY, json, Utc::now().to_rfc3339()],
        );
    }
}

fn append_auth_audit(
    conn: &Connection,
    org_id: &str,
    actor: &str,
    action: &str,
    resource_id: &str,
    summary: &str,
) {
    let branch_id: String = conn
        .query_row(
            "SELECT id FROM branches WHERE organization_id = ?1 ORDER BY is_active DESC, created_at ASC LIMIT 1",
            params![org_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "br-default".to_string());
    let prev_hash: String = conn
        .query_row(
            "SELECT entry_hash FROM audit_logs ORDER BY created_at DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "GENESIS".to_string());
    let id = uuid::Uuid::now_v7().to_string();
    let now = Utc::now().to_rfc3339();
    let mut h = Sha256::new();
    h.update(format!("{prev_hash}|{id}|{org_id}|{branch_id}|{actor}|{action}|system_admin|{resource_id}|{summary}|{now}").as_bytes());
    let entry_hash = hex::encode(h.finalize());
    let _ = conn.execute(
        "INSERT INTO audit_logs (
            id, organization_id, branch_id, actor_user_id, action,
            resource_type, resource_id, summary, prev_entry_hash, entry_hash, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, 'system_admin', ?6, ?7, ?8, ?9, ?10)",
        params![id, org_id, branch_id, actor, action, resource_id, summary, prev_hash, entry_hash, now],
    );
}

fn map_admin_status_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<AdminAccountStatusDto> {
    Ok(AdminAccountStatusDto {
        initialized: true,
        admin_id: Some(r.get(0)?),
        username: Some(r.get(1)?),
        display_name: Some(r.get(2)?),
        org_id: r.get(3)?,
        is_primary: r.get::<_, i64>(4)? == 1,
        is_active: r.get::<_, i64>(5)? == 1,
        must_change_password: r.get::<_, i64>(6)? == 1,
        initial_setup_completed: r.get::<_, i64>(7)? == 1,
        setup_completed_at: r.get(8)?,
    })
}

fn fetch_admin_status(conn: &Connection, admin_id: &str) -> AdminAccountStatusDto {
    let row = conn.query_row(
        "SELECT id, username, display_name, default_org_id, is_primary, is_active,
                must_change_password, initial_setup_completed, setup_completed_at
         FROM system_admins
         WHERE id = ?1
         LIMIT 1",
        params![admin_id],
        map_admin_status_row,
    );
    row.unwrap_or_else(|_| fetch_primary_status(conn))
}

fn fetch_primary_status(conn: &Connection) -> AdminAccountStatusDto {
    let row = conn.query_row(
        "SELECT id, username, display_name, default_org_id, is_primary, is_active,
                must_change_password, initial_setup_completed, setup_completed_at
         FROM system_admins
         ORDER BY is_primary DESC, created_at ASC
         LIMIT 1",
        [],
        map_admin_status_row,
    );
    row.unwrap_or(AdminAccountStatusDto {
        initialized: false,
        admin_id: None,
        username: None,
        display_name: None,
        org_id: None,
        is_primary: false,
        is_active: false,
        must_change_password: true,
        initial_setup_completed: false,
        setup_completed_at: None,
    })
}

/// Idempotently creates the initial primary System Administrator (`admin`) using a precomputed
/// salted PBKDF2-HMAC-SHA256 hash ONLY when the `system_admins` table is completely empty.
/// Never overwrites or resets existing administrator accounts.
pub fn ensure_initial_admin_in_conn(
    conn: &Connection,
    default_org_id: Option<&str>,
) -> Result<AdminAccountStatusDto, String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM system_admins", [], |r| r.get(0))
        .map_err(|_| "Unable to query administrator state".to_string())?;
    if count > 0 {
        return Ok(fetch_primary_status(conn));
    }

    let org_id: Option<String> = default_org_id
        .filter(|o| !o.trim().is_empty())
        .and_then(|o| {
            conn.query_row(
                "SELECT id FROM organizations WHERE id = ?1",
                params![o],
                |r| r.get(0),
            )
            .ok()
        })
        .or_else(|| {
            conn.query_row(
                "SELECT id FROM organizations ORDER BY created_at ASC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .ok()
        });

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO system_admins (
            id, username, display_name, password_hash, salt_hex, iterations,
            is_primary, is_active, must_change_password, initial_setup_completed,
            setup_completed_at, default_org_id, created_at, updated_at, last_login_at
         ) VALUES (?1, 'admin', 'مدير النظام', ?2, ?3, ?4, 1, 1, 1, 0, NULL, ?5, ?6, ?6, NULL)",
        params![
            "sys-admin-primary",
            INITIAL_ADMIN_HASH_HEX,
            INITIAL_ADMIN_SALT_HEX,
            PBKDF2_ITERATIONS,
            org_id,
            now
        ],
    )
    .map_err(|_| "Unable to initialize primary administrator account".to_string())?;

    Ok(fetch_primary_status(conn))
}

#[tauri::command]
pub fn auth_ensure_initial_admin(
    default_org_id: Option<String>,
    db: State<'_, DatabaseState>,
) -> Result<AdminAccountStatusDto, String> {
    let conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    ensure_initial_admin_in_conn(&conn, default_org_id.as_deref())
}

#[tauri::command]
pub fn auth_get_primary_status(db: State<'_, DatabaseState>) -> Result<AdminAccountStatusDto, String> {
    let conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    Ok(fetch_primary_status(&conn))
}

#[tauri::command]
pub fn auth_login(
    username: String,
    password: String,
    db: State<'_, DatabaseState>,
) -> Result<AdminAuthResultDto, String> {
    if username.len() > 64 || password.len() > 256 {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("اسم المستخدم أو كلمة المرور غير صحيحة.".to_string()),
            error_en: Some("Invalid username or password.".to_string()),
        });
    }

    let conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    let mut rl = load_rate_limit(&conn);
    let now_secs = Utc::now().timestamp();
    if let Some(until) = rl.locked_until_epoch_secs {
        if now_secs < until {
            let wait = until - now_secs;
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: true,
                retry_after_secs: wait,
                account: None,
                error_ar: Some(format!("تم قفل الدخول مؤقتاً. حاول بعد {wait} ثانية.")),
                error_en: Some(format!("Login temporarily locked. Try again in {wait}s.")),
            });
        }
    }

    let clean_user = username.trim().to_ascii_lowercase();
    let found = conn.query_row(
        "SELECT id, username, display_name, password_hash, salt_hex, iterations,
                default_org_id, is_primary, is_active, must_change_password,
                initial_setup_completed, setup_completed_at
         FROM system_admins
         WHERE lower(username) = ?1 AND is_active = 1",
        params![clean_user],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, u32>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, i64>(7)? == 1,
                r.get::<_, i64>(8)? == 1,
                r.get::<_, i64>(9)? == 1,
                r.get::<_, i64>(10)? == 1,
                r.get::<_, Option<String>>(11)?,
            ))
        },
    );

    let Ok((
        id,
        stored_user,
        display_name,
        hash_hex,
        salt_hex,
        iters,
        org_id,
        is_primary,
        is_active,
        must_change,
        setup_done,
        setup_at,
    )) = found
    else {
        rl.failed_attempts = rl.failed_attempts.saturating_add(1);
        if rl.failed_attempts >= MAX_FAILED_LOGINS {
            let step = (rl.failed_attempts - MAX_FAILED_LOGINS).min(5);
            let wait = (BASE_LOCK_SECS * (1i64 << step)).min(MAX_LOCK_SECS);
            rl.locked_until_epoch_secs = Some(now_secs + wait);
        }
        save_rate_limit(&conn, &rl);
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: rl.locked_until_epoch_secs.map(|u| now_secs < u).unwrap_or(false),
            retry_after_secs: rl
                .locked_until_epoch_secs
                .map(|u| (u - now_secs).max(0))
                .unwrap_or(0),
            account: None,
            error_ar: Some("اسم المستخدم أو كلمة المرور غير صحيحة.".to_string()),
            error_en: Some("Invalid username or password.".to_string()),
        });
    };

    if !verify_pbkdf2_hex(&password, &salt_hex, &hash_hex, iters) {
        rl.failed_attempts = rl.failed_attempts.saturating_add(1);
        if rl.failed_attempts >= MAX_FAILED_LOGINS {
            let step = (rl.failed_attempts - MAX_FAILED_LOGINS).min(5);
            let wait = (BASE_LOCK_SECS * (1i64 << step)).min(MAX_LOCK_SECS);
            rl.locked_until_epoch_secs = Some(now_secs + wait);
        }
        save_rate_limit(&conn, &rl);
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: rl.locked_until_epoch_secs.map(|u| now_secs < u).unwrap_or(false),
            retry_after_secs: rl
                .locked_until_epoch_secs
                .map(|u| (u - now_secs).max(0))
                .unwrap_or(0),
            account: None,
            error_ar: Some("اسم المستخدم أو كلمة المرور غير صحيحة.".to_string()),
            error_en: Some("Invalid username or password.".to_string()),
        });
    }

    rl.failed_attempts = 0;
    rl.locked_until_epoch_secs = None;
    save_rate_limit(&conn, &rl);

    let now = Utc::now().to_rfc3339();
    let _ = conn.execute(
        "UPDATE system_admins SET last_login_at = ?1 WHERE id = ?2",
        params![now, id],
    );
    if let Some(ref oid) = org_id {
        append_auth_audit(
            &conn,
            oid,
            &stored_user,
            "LOGIN_SUCCESS",
            &id,
            &format!("System administrator \"{stored_user}\" signed in"),
        );
    }

    Ok(AdminAuthResultDto {
        ok: true,
        locked: false,
        retry_after_secs: 0,
        account: Some(AdminAccountStatusDto {
            initialized: true,
            admin_id: Some(id),
            username: Some(stored_user),
            display_name: Some(display_name),
            org_id,
            is_primary,
            is_active,
            must_change_password: must_change,
            initial_setup_completed: setup_done,
            setup_completed_at: setup_at,
        }),
        error_ar: None,
        error_en: None,
    })
}

/// Atomically completes mandatory first-time System Administrator account setup.
/// Requires changing BOTH default username and password and verifying the current password.
#[tauri::command]
pub fn auth_complete_initial_setup(
    admin_id: String,
    current_password: String,
    new_username: String,
    new_display_name: Option<String>,
    new_password: String,
    confirm_password: String,
    db: State<'_, DatabaseState>,
) -> Result<AdminAuthResultDto, String> {
    let clean_new_user = new_username.trim().to_ascii_lowercase();
    if !is_valid_username(&clean_new_user) {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("اسم المستخدم يجب أن يكون بين 3 و32 حرفاً (أحرف إنجليزية وأرقام أو . _ - فقط).".to_string()),
            error_en: Some("Username must be 3–32 characters using lowercase letters, digits, dot, underscore, or hyphen.".to_string()),
        });
    }
    if let Err((ar, en)) = validate_password_policy(&new_password) {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some(ar.to_string()),
            error_en: Some(en.to_string()),
        });
    }
    if new_password != confirm_password {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("تأكيد كلمة المرور الجديدة غير مطابق.".to_string()),
            error_en: Some("New password confirmation does not match.".to_string()),
        });
    }

    let mut conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    let tx = conn.transaction().map_err(|_| "Database transaction error".to_string())?;

    let mut rl = load_rate_limit(&tx);
    let now_secs = Utc::now().timestamp();
    if let Some(until) = rl.locked_until_epoch_secs {
        if now_secs < until {
            let wait = until - now_secs;
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: true,
                retry_after_secs: wait,
                account: None,
                error_ar: Some(format!("تم قفل التحقق مؤقتاً. حاول بعد {wait} ثانية.")),
                error_en: Some(format!("Verification temporarily locked. Try again in {wait}s.")),
            });
        }
    }

    let row = tx.query_row(
        "SELECT id, username, display_name, password_hash, salt_hex, iterations, default_org_id, is_active, initial_setup_completed
         FROM system_admins WHERE id = ?1",
        params![admin_id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, u32>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, i64>(7)? == 1,
                r.get::<_, i64>(8)? == 1,
            ))
        },
    );
    let Ok((id, curr_user, curr_display, curr_hash, curr_salt, curr_iters, org_id, is_active, already_completed)) = row
    else {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("حساب مدير النظام غير موجود.".to_string()),
            error_en: Some("Administrator account not found.".to_string()),
        });
    };
    if !is_active {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("حساب مدير النظام غير نشط.".to_string()),
            error_en: Some("Administrator account is inactive.".to_string()),
        });
    }
    if already_completed {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("تم إكمال الإعداد الأولي لحساب مدير النظام مسبقاً. استخدم إعدادات الحساب لتعديل البيانات.".to_string()),
            error_en: Some("Initial administrator setup has already been completed. Use Account Settings to update credentials.".to_string()),
        });
    }

    if !verify_pbkdf2_hex(&current_password, &curr_salt, &curr_hash, curr_iters) {
        rl.failed_attempts = rl.failed_attempts.saturating_add(1);
        if rl.failed_attempts >= MAX_FAILED_LOGINS {
            let step = (rl.failed_attempts - MAX_FAILED_LOGINS).min(5);
            let wait = (BASE_LOCK_SECS * (1i64 << step)).min(MAX_LOCK_SECS);
            rl.locked_until_epoch_secs = Some(now_secs + wait);
        }
        save_rate_limit(&tx, &rl);
        let _ = tx.commit();
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: rl.locked_until_epoch_secs.map(|u| now_secs < u).unwrap_or(false),
            retry_after_secs: rl
                .locked_until_epoch_secs
                .map(|u| (u - now_secs).max(0))
                .unwrap_or(0),
            account: None,
            error_ar: Some("كلمة المرور الحالية غير صحيحة.".to_string()),
            error_en: Some("Current password is incorrect.".to_string()),
        });
    }
    rl.failed_attempts = 0;
    rl.locked_until_epoch_secs = None;
    save_rate_limit(&tx, &rl);

    if clean_new_user == curr_user.to_ascii_lowercase() || clean_new_user == "admin" {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("يجب تغيير اسم المستخدم الافتراضي إلى اسم مستخدم جديد مختلف.".to_string()),
            error_en: Some("You must change the default username to a new distinct username.".to_string()),
        });
    }

    if verify_pbkdf2_hex(&new_password, &curr_salt, &curr_hash, curr_iters) {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.".to_string()),
            error_en: Some("New password must differ from the current password.".to_string()),
        });
    }

    let dup_admin: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM system_admins WHERE lower(username) = ?1 AND id <> ?2",
            params![clean_new_user, id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let dup_user: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM users WHERE lower(username) = ?1",
            params![clean_new_user],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if dup_admin > 0 || dup_user > 0 {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("اسم المستخدم هذا مستخدم بالفعل. اختر اسماً آخر.".to_string()),
            error_en: Some("This username is already taken. Choose another one.".to_string()),
        });
    }

    let next_display = new_display_name
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 2)
        .unwrap_or(curr_display);
    let (next_hash, next_salt, next_iters) = hash_new_password(&new_password);
    let now = Utc::now().to_rfc3339();

    tx.execute(
        "UPDATE system_admins
         SET username = ?1,
             display_name = ?2,
             password_hash = ?3,
             salt_hex = ?4,
             iterations = ?5,
             must_change_password = 0,
             initial_setup_completed = 1,
             setup_completed_at = ?6,
             updated_at = ?6
         WHERE id = ?7",
        params![
            clean_new_user,
            next_display,
            next_hash,
            next_salt,
            next_iters,
            now,
            id
        ],
    )
    .map_err(|_| "Failed saving updated administrator credentials".to_string())?;

    if let Some(ref oid) = org_id {
        append_auth_audit(
            &tx,
            oid,
            &clean_new_user,
            "INITIAL_ADMIN_SETUP_COMPLETED",
            &id,
            &format!("Primary administrator completed initial account setup (new username: \"{clean_new_user}\")"),
        );
    }
    tx.commit().map_err(|_| "Failed committing initial setup transaction".to_string())?;

    Ok(AdminAuthResultDto {
        ok: true,
        locked: false,
        retry_after_secs: 0,
        account: Some(fetch_admin_status(&conn, &id)),
        error_ar: None,
        error_en: None,
    })
}

/// Updates an authenticated administrator's credentials later from Account Settings.
/// Always verifies the current password when changing username or password.
#[tauri::command]
pub fn auth_update_admin_credentials(
    admin_id: String,
    caller_is_system_admin: bool,
    current_password: String,
    new_username: Option<String>,
    new_display_name: Option<String>,
    new_password: Option<String>,
    db: State<'_, DatabaseState>,
) -> Result<AdminAuthResultDto, String> {
    if !caller_is_system_admin {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("غير مصرح لك بتعديل بيانات حساب مدير النظام.".to_string()),
            error_en: Some("Unauthorized: only a System Administrator can modify admin credentials.".to_string()),
        });
    }

    let mut conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    let tx = conn.transaction().map_err(|_| "Database transaction error".to_string())?;

    let mut rl = load_rate_limit(&tx);
    let now_secs = Utc::now().timestamp();
    if let Some(until) = rl.locked_until_epoch_secs {
        if now_secs < until {
            let wait = until - now_secs;
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: true,
                retry_after_secs: wait,
                account: None,
                error_ar: Some(format!("تم قفل التحقق مؤقتاً. حاول بعد {wait} ثانية.")),
                error_en: Some(format!("Verification temporarily locked. Try again in {wait}s.")),
            });
        }
    }

    let row = tx.query_row(
        "SELECT id, username, display_name, password_hash, salt_hex, iterations, default_org_id
         FROM system_admins WHERE id = ?1 AND is_active = 1",
        params![admin_id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, u32>(5)?,
                r.get::<_, Option<String>>(6)?,
            ))
        },
    );
    let Ok((id, curr_user, curr_display, curr_hash, curr_salt, curr_iters, org_id)) = row else {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("حساب مدير النظام غير موجود.".to_string()),
            error_en: Some("Administrator account not found.".to_string()),
        });
    };

    if !verify_pbkdf2_hex(&current_password, &curr_salt, &curr_hash, curr_iters) {
        rl.failed_attempts = rl.failed_attempts.saturating_add(1);
        if rl.failed_attempts >= MAX_FAILED_LOGINS {
            let step = (rl.failed_attempts - MAX_FAILED_LOGINS).min(5);
            let wait = (BASE_LOCK_SECS * (1i64 << step)).min(MAX_LOCK_SECS);
            rl.locked_until_epoch_secs = Some(now_secs + wait);
        }
        save_rate_limit(&tx, &rl);
        let _ = tx.commit();
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: rl.locked_until_epoch_secs.map(|u| now_secs < u).unwrap_or(false),
            retry_after_secs: rl
                .locked_until_epoch_secs
                .map(|u| (u - now_secs).max(0))
                .unwrap_or(0),
            account: None,
            error_ar: Some("كلمة المرور الحالية غير صحيحة.".to_string()),
            error_en: Some("Current password is incorrect.".to_string()),
        });
    }
    rl.failed_attempts = 0;
    rl.locked_until_epoch_secs = None;
    save_rate_limit(&tx, &rl);

    let next_user = if let Some(raw) = new_username.filter(|s| !s.trim().is_empty()) {
        let u = raw.trim().to_ascii_lowercase();
        if !is_valid_username(&u) {
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: false,
                retry_after_secs: 0,
                account: None,
                error_ar: Some("صيغة اسم المستخدم غير صالحة.".to_string()),
                error_en: Some("Invalid username format.".to_string()),
            });
        }
        let dup_admin: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM system_admins WHERE lower(username) = ?1 AND id <> ?2",
                params![u, id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let dup_user: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM users WHERE lower(username) = ?1",
                params![u],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if dup_admin > 0 || dup_user > 0 {
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: false,
                retry_after_secs: 0,
                account: None,
                error_ar: Some("اسم المستخدم هذا مستخدم بالفعل.".to_string()),
                error_en: Some("Username is already taken.".to_string()),
            });
        }
        u
    } else {
        curr_user
    };

    let next_display = new_display_name
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 2)
        .unwrap_or(curr_display);

    let (next_hash, next_salt, next_iters) = if let Some(pw) = new_password.filter(|s| !s.is_empty()) {
        if let Err((ar, en)) = validate_password_policy(&pw) {
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: false,
                retry_after_secs: 0,
                account: None,
                error_ar: Some(ar.to_string()),
                error_en: Some(en.to_string()),
            });
        }
        if verify_pbkdf2_hex(&pw, &curr_salt, &curr_hash, curr_iters) {
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: false,
                retry_after_secs: 0,
                account: None,
                error_ar: Some("يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.".to_string()),
                error_en: Some("New password must differ from the current password.".to_string()),
            });
        }
        hash_new_password(&pw)
    } else {
        (curr_hash, curr_salt, curr_iters)
    };

    let now = Utc::now().to_rfc3339();
    tx.execute(
        "UPDATE system_admins
         SET username = ?1, display_name = ?2, password_hash = ?3,
             salt_hex = ?4, iterations = ?5, updated_at = ?6
         WHERE id = ?7",
        params![next_user, next_display, next_hash, next_salt, next_iters, now, id],
    )
    .map_err(|_| "Failed updating administrator credentials".to_string())?;

    if let Some(ref oid) = org_id {
        append_auth_audit(
            &tx,
            oid,
            &next_user,
            "ADMIN_CREDENTIALS_UPDATED",
            &id,
            &format!("Administrator \"{next_user}\" updated account credentials"),
        );
    }
    tx.commit().map_err(|_| "Failed committing credentials update".to_string())?;

    Ok(AdminAuthResultDto {
        ok: true,
        locked: false,
        retry_after_secs: 0,
        account: Some(fetch_admin_status(&conn, &id)),
        error_ar: None,
        error_en: None,
    })
}

/// Permanently wipes all operational/business SQLite tables in strict FK leaf-to-parent order
/// inside a single atomic transaction after verifying the caller is an active System Administrator
/// and verifying the administrator's password via PBKDF2-HMAC-SHA256 with persistent rate limiting.
///
/// Strictly preserves: `system_admins`, `organizations`, `branches`, `accounts`, `cashboxes`,
/// `roles`, `permission_definitions`, `schema_migrations`, `system_settings_flags`,
/// `app_settings`, immutable `audit_logs`, and all device licensing files outside SQLite.
#[tauri::command]
pub fn auth_wipe_all_data(
    db: State<'_, DatabaseState>,
    admin_id: String,
    caller_is_system_admin: bool,
    admin_password: String,
) -> Result<AdminAuthResultDto, String> {
    if !caller_is_system_admin {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("غير مصرح لك بحذف جميع البيانات. هذا الإجراء متاح لمدير النظام فقط.".to_string()),
            error_en: Some("Unauthorized: only a System Administrator can wipe all data.".to_string()),
        });
    }

    if admin_password.is_empty() {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("يرجى إدخال كلمة مرور مدير النظام.".to_string()),
            error_en: Some("Please enter the administrator password.".to_string()),
        });
    }

    let mut conn = db.conn.lock().map_err(|_| "Database error".to_string())?;
    let tx = conn.transaction().map_err(|_| "Database transaction error".to_string())?;

    let mut rl = load_rate_limit(&tx);
    let now_secs = Utc::now().timestamp();
    if let Some(until) = rl.locked_until_epoch_secs {
        if now_secs < until {
            let wait = until - now_secs;
            return Ok(AdminAuthResultDto {
                ok: false,
                locked: true,
                retry_after_secs: wait,
                account: None,
                error_ar: Some(format!("تم قفل التحقق مؤقتاً. حاول بعد {wait} ثانية.")),
                error_en: Some(format!("Verification temporarily locked. Try again in {wait}s.")),
            });
        }
    }

    let row = tx.query_row(
        "SELECT id, username, password_hash, salt_hex, iterations, default_org_id
         FROM system_admins WHERE id = ?1 AND is_active = 1",
        params![admin_id],
        |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, u32>(4)?,
                r.get::<_, Option<String>>(5)?,
            ))
        },
    );
    let Ok((id, username, curr_hash, curr_salt, curr_iters, org_id)) = row else {
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: false,
            retry_after_secs: 0,
            account: None,
            error_ar: Some("حساب مدير النظام غير موجود أو غير نشط.".to_string()),
            error_en: Some("Administrator account not found or inactive.".to_string()),
        });
    };

    if !verify_pbkdf2_hex(&admin_password, &curr_salt, &curr_hash, curr_iters) {
        rl.failed_attempts = rl.failed_attempts.saturating_add(1);
        if rl.failed_attempts >= MAX_FAILED_LOGINS {
            let step = (rl.failed_attempts - MAX_FAILED_LOGINS).min(5);
            let wait = (BASE_LOCK_SECS * (1i64 << step)).min(MAX_LOCK_SECS);
            rl.locked_until_epoch_secs = Some(now_secs + wait);
        }
        save_rate_limit(&tx, &rl);
        let _ = tx.commit();
        return Ok(AdminAuthResultDto {
            ok: false,
            locked: rl.locked_until_epoch_secs.map(|u| now_secs < u).unwrap_or(false),
            retry_after_secs: rl
                .locked_until_epoch_secs
                .map(|u| (u - now_secs).max(0))
                .unwrap_or(0),
            account: None,
            error_ar: Some("كلمة مرور مدير النظام غير صحيحة.".to_string()),
            error_en: Some("Administrator password is incorrect.".to_string()),
        });
    }

    rl.failed_attempts = 0;
    rl.locked_until_epoch_secs = None;
    save_rate_limit(&tx, &rl);

    // Leaf-to-parent order respecting all FOREIGN KEY constraints.
    // `audit_logs` is intentionally preserved because trg_audit_no_delete enforces immutability.
    const TABLES_TO_WIPE: &[&str] = &[
        "invoice_payments",
        "medical_claim_payments",
        "medical_claims",
        "medical_claim_submissions",
        "contract_invoice_snapshots",
        "medical_contract_rules",
        "medical_institutions",
        "sales_returns",
        "purchase_returns",
        "sales_lines",
        "sales_invoices",
        "branch_transfers",
        "cash_shifts",
        "journal_lines",
        "journal_entries",
        "stock_movements",
        "inventory_batches",
        "product_units",
        "products",
        "categories",
        "units",
        "warehouses",
        "suppliers",
        "customers",
        "bank_accounts",
        "exchange_rates",
        "sync_conflicts",
        "sync_outbox",
        "user_permissions",
        "user_profiles_ext",
        "users",
        "devices",
    ];

    for table in TABLES_TO_WIPE {
        tx.execute(&format!("DELETE FROM {table}"), [])
            .map_err(|_| format!("Failed clearing table {table}"))?;
    }

    let fallback_org = org_id.unwrap_or_else(|| {
        tx.query_row(
            "SELECT id FROM organizations ORDER BY created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| "org-main".to_string())
    });
    append_auth_audit(
        &tx,
        &fallback_org,
        &username,
        "ALL_DATA_WIPED",
        &id,
        &format!("Administrator \"{username}\" permanently wiped all operational data"),
    );

    tx.commit()
        .map_err(|_| "Failed committing full data wipe".to_string())?;

    Ok(AdminAuthResultDto {
        ok: true,
        locked: false,
        retry_after_secs: 0,
        account: Some(fetch_admin_status(&conn, &id)),
        error_ar: None,
        error_en: None,
    })
}

