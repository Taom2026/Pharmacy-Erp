use base64::engine::general_purpose::{STANDARD as B64_STD, URL_SAFE_NO_PAD as B64_URL};
use base64::Engine;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use p256::ecdsa::{signature::Verifier as P256Verifier, Signature as P256Signature, VerifyingKey as P256VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use super::{
    LICENSE_FORMAT_PREFIX, MAX_LICENSE_BYTES, MAX_REVOCATION_BYTES, REVOCATION_FORMAT_PREFIX,
};

/// Canonical payload signed by the vendor's off-device Ed25519 private key.
/// Never binds to hostname, Windows username, IP address, or MAC address so that
/// benign computer renames and network changes never invalidate a valid license.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LicensePayload {
    pub schema_version: u8,
    pub product: String,
    pub license_id: String,
    pub customer_name: String,
    pub edition: String,
    /// Derived SHA-256 identity of the device's non-exportable CNG ECDSA P-256 public key.
    pub device_id: String,
    /// Uncompressed SEC1 EC point (65 bytes, base64url) exported from Windows CNG.
    pub device_public_key_b64: String,
    pub issued_at: String,
    /// Optional RFC3339 expiration date. `None` means perpetual license (still revocable).
    #[serde(default)]
    pub expires_at: Option<String>,
    /// Optional per-license one-time activation password verifier (never plaintext, never global master key).
    #[serde(default)]
    pub activation_password_salt_b64: Option<String>,
    #[serde(default)]
    pub activation_password_hash_hex: Option<String>,
    #[serde(default)]
    pub activation_password_iterations: Option<u32>,
}

/// Signed offline revocation list payload (`TOMREV1.<payload_b64>.<sig_b64>`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RevocationListPayload {
    pub schema_version: u8,
    pub product: String,
    /// Strictly monotonic sequence number — prevents downgrading to an older revocation list.
    pub sequence: u64,
    pub issued_at: String,
    pub revoked_license_ids: Vec<String>,
}

/// Derive a deterministic device ID and human-friendly enrollment code from the device's public key bytes.
pub fn derive_device_identity(device_pubkey_sec1: &[u8]) -> (String, String, String) {
    let mut hasher = Sha256::new();
    hasher.update(b"TOM-PHARMACY-ERP-DEVICE-ID-V1|");
    hasher.update(device_pubkey_sec1);
    let digest = hasher.finalize();
    let full_hex = hex::encode(digest);
    let fp = full_hex[..16].to_uppercase();
    let req_code = format!(
        "TOM-DEV-{}-{}-{}-{}",
        &fp[0..4],
        &fp[4..8],
        &fp[8..12],
        &fp[12..16]
    );
    (full_hex, req_code, fp)
}

/// Returns the compile-time embedded vendor Ed25519 **public** verification key.
/// Private signing keys are NEVER embedded in the application binary or repository.
pub fn load_embedded_vendor_public_key() -> Result<VerifyingKey, String> {
    let raw_b64 = option_env!("TOM_LICENSE_PUBLIC_KEY_B64")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Vendor public verification key is not configured in this build.".to_string())?;
    parse_vendor_public_key_b64(raw_b64)
}

pub fn parse_vendor_public_key_b64(b64: &str) -> Result<VerifyingKey, String> {
    let bytes = B64_STD
        .decode(b64.trim())
        .or_else(|_| B64_URL.decode(b64.trim()))
        .map_err(|_| "Invalid vendor public key base64 encoding.".to_string())?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Vendor Ed25519 public key must be exactly 32 bytes.".to_string())?;
    VerifyingKey::from_bytes(&arr)
        .map_err(|_| "Invalid Ed25519 vendor public key bytes.".to_string())
}

/// Verifies a vendor-signed `TOMLIC1.<payload_b64url>.<sig_b64url>` envelope strictly before deserializing.
pub fn verify_license_envelope(
    token: &str,
    vendor_pubkey: &VerifyingKey,
) -> Result<(LicensePayload, String), String> {
    let cleaned = token.trim();
    if cleaned.is_empty() {
        return Err("Activation license key is empty.".to_string());
    }
    if cleaned.len() > MAX_LICENSE_BYTES {
        return Err("Activation license key exceeds maximum allowed size.".to_string());
    }
    let parts: Vec<&str> = cleaned.split('.').collect();
    if parts.len() != 3 || parts[0] != LICENSE_FORMAT_PREFIX {
        return Err("Invalid license format. Expected TOMLIC1.<payload>.<signature>.".to_string());
    }

    let payload_bytes = B64_URL
        .decode(parts[1])
        .map_err(|_| "Invalid license payload encoding.".to_string())?;
    let sig_bytes = B64_URL
        .decode(parts[2])
        .map_err(|_| "Invalid license signature encoding.".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "License signature must be exactly 64 bytes (Ed25519).".to_string())?;
    let signature = Signature::from_bytes(&sig_arr);

    // Canonical signed message includes domain prefix + exact base64url payload bytes
    let mut signed_msg = Vec::with_capacity(LICENSE_FORMAT_PREFIX.len() + 1 + parts[1].len());
    signed_msg.extend_from_slice(LICENSE_FORMAT_PREFIX.as_bytes());
    signed_msg.push(b'.');
    signed_msg.extend_from_slice(parts[1].as_bytes());

    vendor_pubkey
        .verify(&signed_msg, &signature)
        .map_err(|_| "License signature verification failed.".to_string())?;

    let payload: LicensePayload = serde_json::from_slice(&payload_bytes)
        .map_err(|_| "License payload JSON is corrupted.".to_string())?;

    if payload.schema_version != 1 {
        return Err(format!("Unsupported license schema version: {}", payload.schema_version));
    }
    if payload.product != "sd.pharmacychain.erp" {
        return Err("License does not belong to TOM Pharmacy ERP.".to_string());
    }
    if payload.license_id.trim().is_empty() || payload.device_id.len() != 64 {
        return Err("License payload is missing valid identity fields.".to_string());
    }
    // Validate embedded device public key parses as uncompressed/compressed SEC1 P-256 point
    let dev_pub_bytes = decode_device_pubkey_b64(&payload.device_public_key_b64)?;
    let (derived_id, _, _) = derive_device_identity(&dev_pub_bytes);
    if derived_id.as_bytes().ct_eq(payload.device_id.as_bytes()).unwrap_u8() != 1 {
        return Err("License device_id does not match embedded device public key.".to_string());
    }

    Ok((payload, cleaned.to_string()))
}

pub fn verify_revocation_envelope(
    token: &str,
    vendor_pubkey: &VerifyingKey,
) -> Result<RevocationListPayload, String> {
    let cleaned = token.trim();
    if cleaned.is_empty() || cleaned.len() > MAX_REVOCATION_BYTES {
        return Err("Revocation list file is empty or too large.".to_string());
    }
    let parts: Vec<&str> = cleaned.split('.').collect();
    if parts.len() != 3 || parts[0] != REVOCATION_FORMAT_PREFIX {
        return Err("Invalid revocation list format. Expected TOMREV1.<payload>.<signature>.".to_string());
    }

    let payload_bytes = B64_URL
        .decode(parts[1])
        .map_err(|_| "Invalid revocation list encoding.".to_string())?;
    let sig_bytes = B64_URL
        .decode(parts[2])
        .map_err(|_| "Invalid revocation list signature encoding.".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "Revocation list signature must be 64 bytes.".to_string())?;
    let signature = Signature::from_bytes(&sig_arr);

    let mut signed_msg = Vec::with_capacity(REVOCATION_FORMAT_PREFIX.len() + 1 + parts[1].len());
    signed_msg.extend_from_slice(REVOCATION_FORMAT_PREFIX.as_bytes());
    signed_msg.push(b'.');
    signed_msg.extend_from_slice(parts[1].as_bytes());

    vendor_pubkey
        .verify(&signed_msg, &signature)
        .map_err(|_| "Revocation list signature verification failed.".to_string())?;

    let payload: RevocationListPayload = serde_json::from_slice(&payload_bytes)
        .map_err(|_| "Revocation list payload JSON is invalid.".to_string())?;
    if payload.schema_version != 1 || payload.product != "sd.pharmacychain.erp" {
        return Err("Revocation list does not match TOM Pharmacy ERP.".to_string());
    }
    Ok(payload)
}

pub fn decode_device_pubkey_b64(b64: &str) -> Result<Vec<u8>, String> {
    let bytes = B64_URL
        .decode(b64.trim())
        .or_else(|_| B64_STD.decode(b64.trim()))
        .map_err(|_| "Invalid device public key base64.".to_string())?;
    // Verify it is a valid P-256 SEC1 public key
    P256VerifyingKey::from_sec1_bytes(&bytes)
        .map_err(|_| "Device public key is not a valid ECDSA P-256 SEC1 point.".to_string())?;
    Ok(bytes)
}

/// Verifies a raw 64-byte IEEE-P1363 `(r || s)` ECDSA P-256 signature over `message`
/// (the format returned by Windows CNG `NCryptSignHash`).
pub fn verify_device_challenge_signature(
    device_pubkey_sec1: &[u8],
    message: &[u8],
    raw_sig_64: &[u8],
) -> Result<(), String> {
    if raw_sig_64.len() != 64 {
        return Err("Device signature must be 64 bytes (ECDSA P-256 r||s).".to_string());
    }
    let vk = P256VerifyingKey::from_sec1_bytes(device_pubkey_sec1)
        .map_err(|_| "Invalid device P-256 public key.".to_string())?;
    let sig = P256Signature::from_slice(raw_sig_64)
        .map_err(|_| "Invalid device ECDSA signature encoding.".to_string())?;
    vk.verify(message, &sig)
        .map_err(|_| "Device private key possession proof failed.".to_string())
}

/// Iterated salted SHA-256 key-stretching verifier for optional per-license activation passwords.
/// Never compares plaintext secrets or stores passwords.
pub fn derive_activation_password_hash(password: &str, salt: &[u8], iterations: u32) -> String {
    let rounds = iterations.clamp(10_000, 500_000);
    let mut state = [0u8; 32];
    let mut init = Sha256::new();
    init.update(b"TOM-ACT-PW-V1|");
    init.update(salt);
    init.update(password.trim().as_bytes());
    state.copy_from_slice(&init.finalize());

    for i in 0..rounds {
        let mut h = Sha256::new();
        h.update(state);
        h.update(salt);
        h.update(i.to_le_bytes());
        state.copy_from_slice(&h.finalize());
    }
    hex::encode(state)
}

pub fn verify_optional_activation_password(
    payload: &LicensePayload,
    supplied_password: Option<&str>,
) -> Result<(), String> {
    let (Some(salt_b64), Some(expected_hex)) = (
        payload.activation_password_salt_b64.as_deref(),
        payload.activation_password_hash_hex.as_deref(),
    ) else {
        return Ok(());
    };
    let provided = supplied_password
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "This license requires its matching activation password.".to_string())?;
    let salt = B64_STD
        .decode(salt_b64.trim())
        .or_else(|_| B64_URL.decode(salt_b64.trim()))
        .map_err(|_| "License activation password salt is corrupted.".to_string())?;
    let iters = payload.activation_password_iterations.unwrap_or(80_000);
    let derived = derive_activation_password_hash(provided, &salt, iters);
    let ok = derived.len() == expected_hex.len()
        && derived
            .as_bytes()
            .ct_eq(expected_hex.to_ascii_lowercase().as_bytes())
            .unwrap_u8()
            == 1;
    if !ok {
        return Err("Invalid activation password for this license.".to_string());
    }
    Ok(())
}

/// Checks RFC3339 expiration safely against UTC time.
pub fn is_license_expired(payload: &LicensePayload, now_rfc3339: &str) -> Result<bool, String> {
    let Some(exp) = payload.expires_at.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(false);
    };
    let exp_dt = chrono::DateTime::parse_from_rfc3339(exp)
        .map_err(|_| "Invalid license expiration timestamp.".to_string())?;
    let now_dt = chrono::DateTime::parse_from_rfc3339(now_rfc3339)
        .map_err(|_| "Invalid current clock timestamp.".to_string())?;
    Ok(now_dt > exp_dt)
}

/// Official installation password verifier (salted 120,000-round SHA-256 hash).
/// Plaintext password is NEVER stored in source code, binaries, SQLite, or backups.
/// Can be rotated at build time via `TOM_INSTALL_PASSWORD_SALT_B64`,
/// `TOM_INSTALL_PASSWORD_HASH_HEX`, and `TOM_INSTALL_PASSWORD_ITERATIONS`.
pub const DEFAULT_INSTALL_PASSWORD_SALT_B64: &str =
    "8O5J8j+tyCBDk174VjMXdvuH4uZHQ3Z2JLbrrfDKjWk=";
pub const DEFAULT_INSTALL_PASSWORD_ITERATIONS: u32 = 120_000;
pub const DEFAULT_INSTALL_PASSWORD_HASH_HEX: &str =
    "f5ee1ac83dd9f4fdff56262402d7d22176b830216ed3dedbcfe5611ed06088ec";

pub const INSTALL_ACTIVATION_PREFIX: &str = "TOMACT2.";

/// Local DPAPI-sealed activation record bound to this Windows computer's CNG P-256 key.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstallActivationRecord {
    pub schema_version: u8,
    pub product: String,
    pub method: String,
    pub device_id: String,
    pub device_public_key_b64: String,
    pub activated_at: String,
}

/// Constant-time verification of the installation password against the configured salted hash.
pub fn verify_install_password(
    supplied_password: &str,
    verifier_override: Option<(&str, &str, u32)>,
) -> Result<(), String> {
    let provided = supplied_password.trim();
    if provided.is_empty() {
        return Err("يرجى إدخال كلمة مرور التثبيت. / Please enter the installation password.".to_string());
    }
    if provided.len() > 256 {
        return Err("كلمة مرور التثبيت تتجاوز الطول المسموح. / Installation password exceeds maximum length.".to_string());
    }

    let (salt_b64, expected_hex, iters) = if let Some(ov) = verifier_override {
        ov
    } else {
        let salt_env = option_env!("TOM_INSTALL_PASSWORD_SALT_B64")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_INSTALL_PASSWORD_SALT_B64);
        let hash_env = option_env!("TOM_INSTALL_PASSWORD_HASH_HEX")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_INSTALL_PASSWORD_HASH_HEX);
        let iter_env = option_env!("TOM_INSTALL_PASSWORD_ITERATIONS")
            .and_then(|s| s.trim().parse::<u32>().ok())
            .unwrap_or(DEFAULT_INSTALL_PASSWORD_ITERATIONS);
        (salt_env, hash_env, iter_env)
    };

    let salt = B64_STD
        .decode(salt_b64.trim())
        .or_else(|_| B64_URL.decode(salt_b64.trim()))
        .map_err(|_| "Installation password verifier salt is corrupted.".to_string())?;
    let derived = derive_activation_password_hash(provided, &salt, iters);
    let expected_lower = expected_hex.trim().to_ascii_lowercase();
    let ok = derived.len() == expected_lower.len()
        && derived.as_bytes().ct_eq(expected_lower.as_bytes()).unwrap_u8() == 1;
    if !ok {
        return Err("كلمة مرور التثبيت غير صحيحة. / Invalid installation password.".to_string());
    }
    Ok(())
}

