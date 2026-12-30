use std::path::PathBuf;

/// Static application-specific entropy bound into Windows DPAPI blobs so even
/// another process on the same machine without this entropy cannot trivially unseal.
#[cfg(target_os = "windows")]
const DPAPI_ENTROPY: &[u8] = b"TOM-PHARMACY-ERP::DPAPI-LICENSE-V1::sd.pharmacychain.erp";

#[cfg(target_os = "windows")]
const CNG_KEY_NAME: &str = "TOM_Pharmacy_ERP_Device_Key_P256_v1";

/// Abstraction over platform-native non-exportable asymmetric device key storage & blob sealing.
/// Production Windows builds use **Windows CNG (`ECDSA_P256`) + Windows DPAPI (`LOCAL_MACHINE`)**.
pub trait DeviceKeyProvider: Send + Sync {
    fn platform_supported(&self) -> bool;
    /// Returns the existing device P-256 public key (uncompressed SEC1, 65 bytes), creating a
    /// non-exportable persisted key if none exists yet on this computer.
    fn ensure_device_public_key(&self) -> Result<Vec<u8>, String>;
    /// Signs an arbitrary message (hashed internally via SHA-256) using the device's protected
    /// non-exportable private key, returning the 64-byte IEEE-P1363 `(r || s)` signature.
    fn sign_challenge(&self, message: &[u8]) -> Result<Vec<u8>, String>;
    /// Seals arbitrary bytes to the current Windows machine using DPAPI.
    fn seal_blob(&self, plaintext: &[u8]) -> Result<Vec<u8>, String>;
    /// Unseals bytes previously sealed on the SAME Windows machine. Fails on any other PC.
    fn unseal_blob(&self, ciphertext: &[u8]) -> Result<Vec<u8>, String>;
}

/// Resolves the machine-scoped licensing storage directory strictly outside SQLite and backups.
/// Prefers `%ProgramData%\TOM Pharmacy ERP\licensing` when already populated or writable,
/// and falls back to the app data directory for non-administrator Windows accounts.
pub fn resolve_license_dir(fallback_app_data: &std::path::Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(pd) = std::env::var_os("ProgramData") {
            let candidate = PathBuf::from(pd).join("TOM Pharmacy ERP").join("licensing");
            if candidate.join("device.license").exists() {
                return candidate;
            }
            if std::fs::create_dir_all(&candidate).is_ok() {
                let probe = candidate.join(".write_probe");
                if std::fs::write(&probe, b"ok").is_ok() {
                    let _ = std::fs::remove_file(&probe);
                    return candidate;
                }
            }
        }
    }
    fallback_app_data.join("licensing")
}

pub struct WindowsCngDpapiProvider;

impl WindowsCngDpapiProvider {
    pub fn new() -> Self {
        Self
    }
}

impl Default for WindowsCngDpapiProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::{CNG_KEY_NAME, DPAPI_ENTROPY};
    use sha2::{Digest, Sha256};
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, BCRYPT_ECCPUBLIC_BLOB, BCRYPT_ECCKEY_BLOB,
        CRYPTPROTECT_LOCAL_MACHINE, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        MS_KEY_STORAGE_PROVIDER, NCryptCreatePersistedKey, NCryptExportKey, NCryptFinalizeKey,
        NCryptFreeObject, NCryptOpenKey, NCryptOpenStorageProvider, NCryptSetProperty,
        NCryptSignHash, NCRYPT_ECDSA_P256_ALGORITHM, NCRYPT_EXPORT_POLICY_PROPERTY,
        NCRYPT_KEY_HANDLE, NCRYPT_MACHINE_KEY_FLAG, NCRYPT_PROV_HANDLE,
    };

    const NCRYPT_SILENT_FLAG: u32 = 0x0000_0040;
    const NTE_PERM: i32 = 0x8009_0010u32 as i32; // Access denied
    const NTE_EXISTS: i32 = 0x8009_000Fu32 as i32; // Key already exists
    const E_ACCESSDENIED: i32 = 0x8007_0005u32 as i32; // Win32 access denied

    fn is_access_denied(status: i32) -> bool {
        status == NTE_PERM || status == E_ACCESSDENIED
    }

    enum FinalizeResult {
        Ok,
        AccessDenied(i32),
        Exists(i32),
        Err { step: &'static str, status: i32 },
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn open_provider() -> Result<NCRYPT_PROV_HANDLE, String> {
        let mut prov: NCRYPT_PROV_HANDLE = 0;
        let status = unsafe { NCryptOpenStorageProvider(&mut prov, MS_KEY_STORAGE_PROVIDER, 0) };
        if status != 0 || prov == 0 {
            return Err(format!("NCryptOpenStorageProvider failed: 0x{status:08X}"));
        }
        Ok(prov)
    }

    fn finalize_new_key(key: NCRYPT_KEY_HANDLE) -> FinalizeResult {
        // Explicitly disable key export (0 = non-exportable private key)
        let export_policy: u32 = 0;
        let prop_status = unsafe {
            NCryptSetProperty(
                key,
                NCRYPT_EXPORT_POLICY_PROPERTY,
                &export_policy as *const u32 as *const u8,
                std::mem::size_of::<u32>() as u32,
                0,
            )
        };
        if prop_status != 0 {
            unsafe {
                NCryptFreeObject(key);
            }
            return if is_access_denied(prop_status) {
                FinalizeResult::AccessDenied(prop_status)
            } else {
                FinalizeResult::Err {
                    step: "NCryptSetProperty(NCRYPT_EXPORT_POLICY_PROPERTY)",
                    status: prop_status,
                }
            };
        }

        let fin_status = unsafe { NCryptFinalizeKey(key, 0) };
        if fin_status != 0 {
            unsafe {
                NCryptFreeObject(key);
            }
            return if is_access_denied(fin_status) {
                FinalizeResult::AccessDenied(fin_status)
            } else if fin_status == NTE_EXISTS {
                FinalizeResult::Exists(fin_status)
            } else {
                FinalizeResult::Err {
                    step: "NCryptFinalizeKey",
                    status: fin_status,
                }
            };
        }

        FinalizeResult::Ok
    }

    fn try_open_user_key(prov: NCRYPT_PROV_HANDLE, key_name: &[u16]) -> Result<NCRYPT_KEY_HANDLE, i32> {
        let mut user_key: NCRYPT_KEY_HANDLE = 0;
        let status = unsafe {
            NCryptOpenKey(
                prov,
                &mut user_key,
                key_name.as_ptr(),
                0,
                NCRYPT_SILENT_FLAG,
            )
        };
        if status == 0 && user_key != 0 {
            return Ok(user_key);
        }
        if user_key != 0 {
            unsafe { NCryptFreeObject(user_key) };
        }
        Err(status)
    }

    fn open_or_create_machine_key(create_if_missing: bool) -> Result<(NCRYPT_PROV_HANDLE, NCRYPT_KEY_HANDLE), String> {
        let prov = open_provider()?;
        let key_name = to_wide_null(CNG_KEY_NAME);
        let mut key: NCRYPT_KEY_HANDLE = 0;

        // 1. Try machine-wide key first (shared across all Windows users on this PC)
        let open_machine = unsafe {
            NCryptOpenKey(
                prov,
                &mut key,
                key_name.as_ptr(),
                0,
                NCRYPT_MACHINE_KEY_FLAG | NCRYPT_SILENT_FLAG,
            )
        };
        if open_machine == 0 && key != 0 {
            return Ok((prov, key));
        }
        if key != 0 {
            unsafe { NCryptFreeObject(key) };
            key = 0;
        }

        // 2. Fallback: open per-user persisted non-exportable CNG key (for standard non-admin accounts)
        let open_user_err = match try_open_user_key(prov, &key_name) {
            Ok(user_key) => return Ok((prov, user_key)),
            Err(status) => status,
        };

        if !create_if_missing {
            unsafe { NCryptFreeObject(prov) };
            if is_access_denied(open_machine) && is_access_denied(open_user_err) {
                return Err(
                    "Access denied opening Windows CNG key. Run once as Administrator or check Windows key permissions."
                        .to_string(),
                );
            }
            return Err(format!(
                "NCryptOpenKey failed (machine=0x{open_machine:08X}, user=0x{open_user_err:08X})"
            ));
        }

        // 3. Create machine-wide non-exportable key when permitted.
        // Note: on Windows KSP, NCryptCreatePersistedKey can return 0 for non-admins and defer the
        // access-denied error (0x80090010 / NTE_PERM) until NCryptFinalizeKey writes the key file.
        let create_machine = unsafe {
            NCryptCreatePersistedKey(
                prov,
                &mut key,
                NCRYPT_ECDSA_P256_ALGORITHM,
                key_name.as_ptr(),
                0,
                NCRYPT_MACHINE_KEY_FLAG,
            )
        };
        let machine_err: i32 = if create_machine == 0 && key != 0 {
            match finalize_new_key(key) {
                FinalizeResult::Ok => return Ok((prov, key)),
                FinalizeResult::AccessDenied(st) | FinalizeResult::Exists(st) => st,
                FinalizeResult::Err { step, status } => {
                    unsafe { NCryptFreeObject(prov) };
                    return Err(format!("{step} failed: 0x{status:08X}"));
                }
            }
        } else {
            if key != 0 {
                unsafe { NCryptFreeObject(key) };
            }
            if is_access_denied(create_machine) || create_machine == NTE_EXISTS {
                create_machine
            } else {
                unsafe { NCryptFreeObject(prov) };
                return Err(format!("NCryptCreatePersistedKey failed: 0x{create_machine:08X}"));
            }
        };

        // 4. Fallback for standard non-admin Windows users: create per-user non-exportable CNG key.
        // Still non-exportable in Windows CNG and still sealed with DPAPI CRYPTPROTECT_LOCAL_MACHINE.
        let mut new_user_key: NCRYPT_KEY_HANDLE = 0;
        let create_user = unsafe {
            NCryptCreatePersistedKey(
                prov,
                &mut new_user_key,
                NCRYPT_ECDSA_P256_ALGORITHM,
                key_name.as_ptr(),
                0,
                0,
            )
        };
        if create_user == 0 && new_user_key != 0 {
            match finalize_new_key(new_user_key) {
                FinalizeResult::Ok => return Ok((prov, new_user_key)),
                FinalizeResult::Exists(st) => {
                    if let Ok(existing_user_key) = try_open_user_key(prov, &key_name) {
                        return Ok((prov, existing_user_key));
                    }
                    unsafe { NCryptFreeObject(prov) };
                    return Err(format!(
                        "NCryptFinalizeKey (user fallback) exists but open failed: machine=0x{machine_err:08X}, user=0x{st:08X}"
                    ));
                }
                FinalizeResult::AccessDenied(st) => {
                    unsafe { NCryptFreeObject(prov) };
                    return Err(format!(
                        "NCryptFinalizeKey access denied (machine=0x{machine_err:08X}, user=0x{st:08X}). Please check Windows key permissions or run once as Administrator."
                    ));
                }
                FinalizeResult::Err { step, status } => {
                    unsafe { NCryptFreeObject(prov) };
                    return Err(format!(
                        "{step} (user fallback) failed: 0x{status:08X} (machine=0x{machine_err:08X})"
                    ));
                }
            }
        }
        if new_user_key != 0 {
            unsafe { NCryptFreeObject(new_user_key) };
        }
        if create_user == NTE_EXISTS {
            if let Ok(existing_user_key) = try_open_user_key(prov, &key_name) {
                return Ok((prov, existing_user_key));
            }
        }
        unsafe { NCryptFreeObject(prov) };
        Err(format!(
            "NCryptCreatePersistedKey (user fallback) failed: 0x{create_user:08X} (machine=0x{machine_err:08X})"
        ))
    }

    pub fn ensure_device_public_key() -> Result<Vec<u8>, String> {
        let (prov, key) = open_or_create_machine_key(true)?;
        let mut needed: u32 = 0;
        let size_status = unsafe {
            NCryptExportKey(
                key,
                0,
                BCRYPT_ECCPUBLIC_BLOB,
                ptr::null(),
                ptr::null_mut(),
                0,
                &mut needed,
                0,
            )
        };
        if size_status != 0 || needed < std::mem::size_of::<BCRYPT_ECCKEY_BLOB>() as u32 {
            unsafe {
                NCryptFreeObject(key);
                NCryptFreeObject(prov);
            }
            return Err(format!("NCryptExportKey size query failed: 0x{size_status:08X}"));
        }

        let mut buf = vec![0u8; needed as usize];
        let exp_status = unsafe {
            NCryptExportKey(
                key,
                0,
                BCRYPT_ECCPUBLIC_BLOB,
                ptr::null(),
                buf.as_mut_ptr(),
                needed,
                &mut needed,
                0,
            )
        };
        unsafe {
            NCryptFreeObject(key);
            NCryptFreeObject(prov);
        }
        if exp_status != 0 {
            return Err(format!("NCryptExportKey failed: 0x{exp_status:08X}"));
        }

        // Convert BCRYPT_ECCKEY_BLOB (8-byte header + X(32) + Y(32)) to uncompressed SEC1 (0x04 || X || Y)
        let hdr_size = std::mem::size_of::<BCRYPT_ECCKEY_BLOB>();
        if needed as usize != hdr_size + 64 {
            return Err(format!("Unexpected P-256 public key blob length: {needed}"));
        }
        let mut sec1 = Vec::with_capacity(65);
        sec1.push(0x04);
        sec1.extend_from_slice(&buf[hdr_size..hdr_size + 64]);
        Ok(sec1)
    }

    pub fn sign_challenge(message: &[u8]) -> Result<Vec<u8>, String> {
        let digest = Sha256::digest(message);
        let (prov, key) = open_or_create_machine_key(false)?;

        let mut sig_len: u32 = 0;
        let s1 = unsafe {
            NCryptSignHash(
                key,
                ptr::null(),
                digest.as_ptr(),
                digest.len() as u32,
                ptr::null_mut(),
                0,
                &mut sig_len,
                NCRYPT_SILENT_FLAG,
            )
        };
        if s1 != 0 || sig_len != 64 {
            unsafe {
                NCryptFreeObject(key);
                NCryptFreeObject(prov);
            }
            return Err(format!("NCryptSignHash size query failed: 0x{s1:08X} (len={sig_len})"));
        }

        let mut sig = vec![0u8; sig_len as usize];
        let s2 = unsafe {
            NCryptSignHash(
                key,
                ptr::null(),
                digest.as_ptr(),
                digest.len() as u32,
                sig.as_mut_ptr(),
                sig_len,
                &mut sig_len,
                NCRYPT_SILENT_FLAG,
            )
        };
        unsafe {
            NCryptFreeObject(key);
            NCryptFreeObject(prov);
        }
        if s2 != 0 {
            return Err(format!("NCryptSignHash failed: 0x{s2:08X}"));
        }
        sig.truncate(sig_len as usize);
        Ok(sig)
    }

    pub fn seal_blob(plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut in_blob = CRYPT_INTEGER_BLOB {
            cbData: plaintext.len() as u32,
            pbData: plaintext.as_ptr() as *mut u8,
        };
        let mut entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: DPAPI_ENTROPY.len() as u32,
            pbData: DPAPI_ENTROPY.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &mut in_blob,
                ptr::null(),
                &mut entropy_blob,
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_LOCAL_MACHINE | CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pbData.is_null() {
            return Err("Windows DPAPI CryptProtectData failed.".to_string());
        }
        let slice = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
        let result = slice.to_vec();
        unsafe {
            LocalFree(out_blob.pbData as *mut core::ffi::c_void);
        }
        Ok(result)
    }

    pub fn unseal_blob(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let mut in_blob = CRYPT_INTEGER_BLOB {
            cbData: ciphertext.len() as u32,
            pbData: ciphertext.as_ptr() as *mut u8,
        };
        let mut entropy_blob = CRYPT_INTEGER_BLOB {
            cbData: DPAPI_ENTROPY.len() as u32,
            pbData: DPAPI_ENTROPY.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &mut in_blob,
                ptr::null_mut(),
                &mut entropy_blob,
                ptr::null_mut(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pbData.is_null() {
            return Err(
                "Windows DPAPI could not decrypt license data on this computer."
                    .to_string(),
            );
        }
        let slice = unsafe { std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize) };
        let result = slice.to_vec();
        unsafe {
            LocalFree(out_blob.pbData as *mut core::ffi::c_void);
        }
        Ok(result)
    }
}

impl DeviceKeyProvider for WindowsCngDpapiProvider {
    fn platform_supported(&self) -> bool {
        cfg!(target_os = "windows")
    }

    fn ensure_device_public_key(&self) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "windows")]
        {
            return win_impl::ensure_device_public_key();
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err("Windows CNG device keystore is only available on Windows Desktop.".to_string())
        }
    }

    fn sign_challenge(&self, message: &[u8]) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "windows")]
        {
            return win_impl::sign_challenge(message);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = message;
            Err("Windows CNG signing is only available on Windows Desktop.".to_string())
        }
    }

    fn seal_blob(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "windows")]
        {
            return win_impl::seal_blob(plaintext);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = plaintext;
            Err("Windows DPAPI sealing is only available on Windows Desktop.".to_string())
        }
    }

    fn unseal_blob(&self, ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "windows")]
        {
            return win_impl::unseal_blob(ciphertext);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = ciphertext;
            Err("Windows DPAPI unsealing is only available on Windows Desktop.".to_string())
        }
    }
}
