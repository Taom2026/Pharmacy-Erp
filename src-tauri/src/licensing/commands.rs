use std::sync::Arc;
use tauri::State;

use super::service::LicenseService;
use super::{
    DeviceRequestDto, LicenseStatusDto, OnlineRevocationCheckResultDto,
    RevocationImportResultDto, MAX_LICENSE_BYTES, MAX_REVOCATION_BYTES,
};

pub struct ManagedLicenseService(pub Arc<LicenseService>);

#[tauri::command]
pub fn license_get_status(lic: State<'_, ManagedLicenseService>) -> LicenseStatusDto {
    lic.0.verify_status()
}

#[tauri::command]
pub fn license_get_device_request(
    lic: State<'_, ManagedLicenseService>,
) -> Result<DeviceRequestDto, String> {
    lic.0.get_device_request()
}

#[tauri::command]
pub fn license_activate_key(
    license_key: String,
    activation_password: Option<String>,
    lic: State<'_, ManagedLicenseService>,
) -> Result<LicenseStatusDto, String> {
    if license_key.len() > MAX_LICENSE_BYTES {
        return Err("Activation key payload exceeds maximum allowed size.".to_string());
    }
    if let Some(ref pw) = activation_password {
        if pw.len() > 256 {
            return Err("Activation password exceeds maximum length.".to_string());
        }
    }
    lic.0
        .activate_with_license(&license_key, activation_password.as_deref())
}

#[tauri::command]
pub fn license_import_revocation_list(
    revocation_token: String,
    lic: State<'_, ManagedLicenseService>,
) -> Result<RevocationImportResultDto, String> {
    if revocation_token.len() > MAX_REVOCATION_BYTES {
        return Err("Revocation list payload exceeds maximum allowed size.".to_string());
    }
    lic.0.import_revocation_list(&revocation_token)
}

#[tauri::command]
pub fn license_activate_password(
    install_password: String,
    lic: State<'_, ManagedLicenseService>,
) -> Result<LicenseStatusDto, String> {
    if install_password.len() > 256 {
        return Err("Installation password exceeds maximum length.".to_string());
    }
    lic.0.activate_with_password(&install_password)
}

#[tauri::command]
pub fn license_check_online_revocation(
    lic: State<'_, ManagedLicenseService>,
) -> OnlineRevocationCheckResultDto {
    lic.0.check_online_revocation()
}
