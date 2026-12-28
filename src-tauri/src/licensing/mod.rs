pub mod commands;
pub mod envelope;
pub mod service;
pub mod windows_keystore;

#[cfg(test)]
mod tests;

use serde::{Deserialize, Serialize};

pub const LICENSE_FORMAT_PREFIX: &str = "TOMLIC1";
pub const REVOCATION_FORMAT_PREFIX: &str = "TOMREV1";
pub const MAX_LICENSE_BYTES: usize = 16 * 1024;
pub const MAX_REVOCATION_BYTES: usize = 256 * 1024;
pub const MAX_FAILED_ATTEMPTS: u32 = 5;
pub const BASE_COOLDOWN_SECS: i64 = 30;
pub const MAX_COOLDOWN_SECS: i64 = 15 * 60;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LicenseStatusKind {
    Active,
    ActivationRequired,
    InvalidSignature,
    WrongDevice,
    Expired,
    Revoked,
    RateLimited,
    KeystoreUnavailable,
    VendorKeyUnconfigured,
}

/// Safe public license status DTO sent to the React frontend.
/// Never includes private keys, raw DPAPI blobs, password hashes, or vendor secrets.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseStatusDto {
    pub valid: bool,
    pub status: LicenseStatusKind,
    pub message_ar: String,
    pub message_en: String,
    pub device_request_code: Option<String>,
    pub device_key_fingerprint: Option<String>,
    pub license_id: Option<String>,
    pub customer_name: Option<String>,
    pub edition: Option<String>,
    pub issued_at: Option<String>,
    pub expires_at: Option<String>,
    pub offline_mode: bool,
    pub revocation_sequence: u64,
    pub last_revocation_check_at: Option<String>,
    pub remaining_attempts: u32,
    pub locked_until_epoch_secs: Option<i64>,
    pub requires_activation_password: bool,
    pub platform_supported: bool,
}

/// Safe device enrollment request generated locally from the machine's CNG public key.
/// Contains NO private key material, username, hostname, IP, or MAC address.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRequestDto {
    pub schema_version: u8,
    pub product: String,
    pub device_id: String,
    pub device_request_code: String,
    pub device_public_key_spki_b64: String,
    pub device_key_fingerprint: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevocationImportResultDto {
    pub ok: bool,
    pub sequence: u64,
    pub revoked_count: usize,
    pub current_device_revoked: bool,
    pub message_ar: String,
    pub message_en: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineRevocationCheckResultDto {
    pub checked: bool,
    pub offline: bool,
    pub revoked: bool,
    pub message_ar: String,
    pub message_en: String,
}
