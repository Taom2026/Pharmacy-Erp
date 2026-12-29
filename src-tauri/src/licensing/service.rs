use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64_URL;
use base64::Engine;
use chrono::Utc;
use ed25519_dalek::VerifyingKey;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use subtle::ConstantTimeEq;

use super::envelope::{
    decode_device_pubkey_b64, derive_device_identity, is_license_expired,
    load_embedded_vendor_public_key, verify_device_challenge_signature, verify_install_password,
    verify_license_envelope, verify_optional_activation_password, verify_revocation_envelope,
    InstallActivationRecord, INSTALL_ACTIVATION_PREFIX,
};
use super::windows_keystore::DeviceKeyProvider;
use super::{
    DeviceRequestDto, LicenseStatusDto, LicenseStatusKind, OnlineRevocationCheckResultDto,
    RevocationImportResultDto, BASE_COOLDOWN_SECS, MAX_COOLDOWN_SECS, MAX_FAILED_ATTEMPTS,
};

const LICENSE_FILE_NAME: &str = "device.license";
const STATE_FILE_NAME: &str = "security_state.dpapi";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ProtectedSecurityState {
    failed_attempts: u32,
    locked_until_epoch_secs: Option<i64>,
    revocation_sequence: u64,
    revoked_license_ids: BTreeSet<String>,
    last_revocation_check_at: Option<String>,
}

pub struct LicenseService {
    storage_dir: PathBuf,
    provider: Box<dyn DeviceKeyProvider>,
    vendor_pubkey_override: Option<VerifyingKey>,
    install_password_override: Option<(String, String, u32)>,
    lock: Mutex<()>,
}

impl LicenseService {
    pub fn new(storage_dir: PathBuf, provider: Box<dyn DeviceKeyProvider>) -> Self {
        Self {
            storage_dir,
            provider,
            vendor_pubkey_override: None,
            install_password_override: None,
            lock: Mutex::new(()),
        }
    }

    #[cfg(test)]
    pub fn with_vendor_key(
        storage_dir: PathBuf,
        provider: Box<dyn DeviceKeyProvider>,
        vendor_pubkey: VerifyingKey,
    ) -> Self {
        Self {
            storage_dir,
            provider,
            vendor_pubkey_override: Some(vendor_pubkey),
            install_password_override: None,
            lock: Mutex::new(()),
        }
    }

    #[cfg(test)]
    pub fn with_install_password_verifier(
        storage_dir: PathBuf,
        provider: Box<dyn DeviceKeyProvider>,
        salt_b64: String,
        hash_hex: String,
        iterations: u32,
    ) -> Self {
        Self {
            storage_dir,
            provider,
            vendor_pubkey_override: None,
            install_password_override: Some((salt_b64, hash_hex, iterations)),
            lock: Mutex::new(()),
        }
    }

    fn vendor_pubkey(&self) -> Result<VerifyingKey, String> {
        if let Some(vk) = self.vendor_pubkey_override {
            return Ok(vk);
        }
        load_embedded_vendor_public_key()
    }

    fn license_path(&self) -> PathBuf {
        self.storage_dir.join(LICENSE_FILE_NAME)
    }

    fn state_path(&self) -> PathBuf {
        self.storage_dir.join(STATE_FILE_NAME)
    }

    fn ensure_dir(&self) -> Result<(), String> {
        fs::create_dir_all(&self.storage_dir)
            .map_err(|e| format!("Failed to prepare licensing directory: {e}"))
    }

    fn atomic_write(&self, target: &PathBuf, bytes: &[u8]) -> Result<(), String> {
        self.ensure_dir()?;
        let tmp = target.with_extension("tmp");
        fs::write(&tmp, bytes).map_err(|e| format!("Failed writing temporary license file: {e}"))?;
        if target.exists() {
            let _ = fs::remove_file(target);
        }
        fs::rename(&tmp, target).map_err(|e| format!("Failed committing license file: {e}"))?;
        Ok(())
    }

    fn load_security_state(&self) -> ProtectedSecurityState {
        let Ok(sealed) = fs::read(self.state_path()) else {
            return ProtectedSecurityState::default();
        };
        let Ok(plain) = self.provider.unseal_blob(&sealed) else {
            // If DPAPI blob came from a different PC or was tampered with, treat cautiously
            return ProtectedSecurityState::default();
        };
        serde_json::from_slice(&plain).unwrap_or_default()
    }

    fn save_security_state(&self, st: &ProtectedSecurityState) -> Result<(), String> {
        let plain = serde_json::to_vec(st)
            .map_err(|e| format!("Failed serializing security state: {e}"))?;
        let sealed = self.provider.seal_blob(&plain)?;
        self.atomic_write(&self.state_path(), &sealed)
    }

    fn record_failed_attempt(&self, st: &mut ProtectedSecurityState) {
        st.failed_attempts = st.failed_attempts.saturating_add(1);
        if st.failed_attempts >= MAX_FAILED_ATTEMPTS {
            let exp_step = (st.failed_attempts - MAX_FAILED_ATTEMPTS).min(5);
            let cooldown = (BASE_COOLDOWN_SECS * (1i64 << exp_step)).min(MAX_COOLDOWN_SECS);
            st.locked_until_epoch_secs = Some(Utc::now().timestamp() + cooldown);
        }
        let _ = self.save_security_state(st);
    }

    fn reset_attempts(&self, st: &mut ProtectedSecurityState) {
        st.failed_attempts = 0;
        st.locked_until_epoch_secs = None;
        let _ = self.save_security_state(st);
    }

    fn base_status(
        &self,
        status: LicenseStatusKind,
        message_ar: &str,
        message_en: &str,
        sec: &ProtectedSecurityState,
        req_code: Option<String>,
        fp: Option<String>,
    ) -> LicenseStatusDto {
        LicenseStatusDto {
            valid: false,
            status,
            message_ar: message_ar.to_string(),
            message_en: message_en.to_string(),
            device_request_code: req_code,
            device_key_fingerprint: fp,
            license_id: None,
            customer_name: None,
            edition: None,
            issued_at: None,
            expires_at: None,
            offline_mode: true,
            revocation_sequence: sec.revocation_sequence,
            last_revocation_check_at: sec.last_revocation_check_at.clone(),
            remaining_attempts: MAX_FAILED_ATTEMPTS.saturating_sub(sec.failed_attempts),
            locked_until_epoch_secs: sec.locked_until_epoch_secs,
            requires_activation_password: true,
            platform_supported: self.provider.platform_supported(),
        }
    }

    /// Generates the safe public enrollment request payload for this Windows PC.
    pub fn get_device_request(&self) -> Result<DeviceRequestDto, String> {
        let _guard = self.lock.lock().map_err(|_| "Licensing state lock error".to_string())?;
        let pubkey_sec1 = self.provider.ensure_device_public_key()?;
        let (device_id, req_code, fp) = derive_device_identity(&pubkey_sec1);
        Ok(DeviceRequestDto {
            schema_version: 1,
            product: "sd.pharmacychain.erp".to_string(),
            device_id,
            device_request_code: req_code,
            device_public_key_spki_b64: B64_URL.encode(&pubkey_sec1),
            device_key_fingerprint: fp,
            created_at: Utc::now().to_rfc3339(),
        })
    }

    /// Full startup verification sequence:
    /// 1. Check platform keystore & vendor public key.
    /// 2. Load DPAPI-sealed local signed license.
    /// 3. Verify Ed25519 vendor signature.
    /// 4. Verify device_id & public key match current computer's CNG key.
    /// 5. Execute LIVE random-nonce ECDSA P-256 challenge-response proof of private key possession.
    /// 6. Check expiration and local signed revocation list.
    pub fn verify_status(&self) -> LicenseStatusDto {
        let Ok(_guard) = self.lock.lock() else {
            let sec = ProtectedSecurityState::default();
            return self.base_status(
                LicenseStatusKind::KeystoreUnavailable,
                "تعذّر الوصول إلى حالة الترخيص الداخلية.",
                "Internal licensing lock error.",
                &sec,
                None,
                None,
            );
        };

        let sec = self.load_security_state();
        if !self.provider.platform_supported() {
            return self.base_status(
                LicenseStatusKind::KeystoreUnavailable,
                "حماية الترخيص المرتبط بالجهاز متاحة حصرياً على نظام Windows Desktop.",
                "Device-bound CNG/DPAPI licensing is exclusively available on Windows Desktop.",
                &sec,
                None,
                None,
            );
        }

        let pubkey_sec1 = match self.provider.ensure_device_public_key() {
            Ok(pk) => pk,
            Err(err) => {
                return self.base_status(
                    LicenseStatusKind::KeystoreUnavailable,
                    "تعذّر تهيئة مفتاح الحماية الآمن على هذا الجهاز (Windows CNG).",
                    &format!("Unable to initialize Windows device keystore: {err}"),
                    &sec,
                    None,
                    None,
                );
            }
        };
        let (device_id, req_code, fp) = derive_device_identity(&pubkey_sec1);

        let Ok(sealed_license) = fs::read(self.license_path()) else {
            return self.base_status(
                LicenseStatusKind::ActivationRequired,
                "أدخل كلمة مرور التثبيت المعتمدة لتفعيل النظام وربطه بهذا الكمبيوتر.",
                "Enter the approved installation password to activate and bind this computer.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        };

        let Ok(plain_bytes) = self.provider.unseal_blob(&sealed_license) else {
            return self.base_status(
                LicenseStatusKind::WrongDevice,
                "ملف التفعيل الموجود لا ينتمي لهذا الكمبيوتر أو تم نقله من جهاز آخر. أدخل كلمة مرور التثبيت لتفعيل هذا الجهاز؛ بيانات الصيدلية محفوظة بأمان.",
                "The stored activation file cannot be decrypted on this computer (likely copied from another PC). Enter the installation password to activate this device; pharmacy data remains intact.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        };

        let Ok(raw_text) = std::str::from_utf8(&plain_bytes) else {
            return self.base_status(
                LicenseStatusKind::InvalidSignature,
                "ملف التفعيل المحلي تالف. يرجى إدخال كلمة مرور التثبيت لإعادة التفعيل.",
                "Stored activation data is corrupted. Please enter the installation password to re-activate.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        };

        // Preferred mode: Installation-password device-bound record (`TOMACT2.<json>`)
        if let Some(json_part) = raw_text.trim().strip_prefix(INSTALL_ACTIVATION_PREFIX) {
            let Ok(rec) = serde_json::from_str::<InstallActivationRecord>(json_part) else {
                return self.base_status(
                    LicenseStatusKind::InvalidSignature,
                    "بيانات التفعيل المحلية غير صالحة. يرجى إعادة التفعيل بكلمة مرور التثبيت.",
                    "Stored activation record is invalid. Please re-activate with the installation password.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            };
            if rec.schema_version != 2 || rec.product != "sd.pharmacychain.erp" {
                return self.base_status(
                    LicenseStatusKind::InvalidSignature,
                    "إصدار ملف التفعيل غير متوافق. يرجى إعادة التفعيل بكلمة مرور التثبيت.",
                    "Incompatible activation record format. Please re-activate with the installation password.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }
            if rec.device_id.as_bytes().ct_eq(device_id.as_bytes()).unwrap_u8() != 1 {
                return self.base_status(
                    LicenseStatusKind::WrongDevice,
                    "هذا التفعيل مخصص لكمبيوتر آخر. أدخل كلمة مرور التثبيت لتفعيل هذا الجهاز.",
                    "This activation record is bound to a different computer. Enter the installation password to activate this PC.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }

            let mut nonce = [0u8; 32];
            rand::thread_rng().fill_bytes(&mut nonce);
            let Ok(challenge_sig) = self.provider.sign_challenge(&nonce) else {
                return self.base_status(
                    LicenseStatusKind::WrongDevice,
                    "فشل التحقق من مفتاح الحماية الخاص بهذا الجهاز. أعد التفعيل بكلمة مرور التثبيت.",
                    "Protected device key proof-of-possession failed on this computer.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            };
            let Ok(rec_pub) = decode_device_pubkey_b64(&rec.device_public_key_b64) else {
                return self.base_status(
                    LicenseStatusKind::InvalidSignature,
                    "المفتاح العام المضمّن في التفعيل غير صالح.",
                    "Invalid embedded device public key.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            };
            if verify_device_challenge_signature(&rec_pub, &nonce, &challenge_sig).is_err() {
                return self.base_status(
                    LicenseStatusKind::WrongDevice,
                    "فشل إثبات ملكية المفتاح الخاص لهذا الكمبيوتر.",
                    "Device private key proof-of-possession failed.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }

            return LicenseStatusDto {
                valid: true,
                status: LicenseStatusKind::Active,
                message_ar: "هذا الكمبيوتر مفعّل بكلمة مرور التثبيت ومربوط بأمان بمفتاح الجهاز.".to_string(),
                message_en: "This computer is activated with the installation password and bound to this device key.".to_string(),
                device_request_code: Some(req_code),
                device_key_fingerprint: Some(fp),
                license_id: None,
                customer_name: None,
                edition: Some("Windows Desktop".to_string()),
                issued_at: Some(rec.activated_at),
                expires_at: None,
                offline_mode: true,
                revocation_sequence: sec.revocation_sequence,
                last_revocation_check_at: sec.last_revocation_check_at.clone(),
                remaining_attempts: MAX_FAILED_ATTEMPTS,
                locked_until_epoch_secs: None,
                requires_activation_password: true,
                platform_supported: self.provider.platform_supported(),
            };
        }

        // Legacy TOMLIC1 compatibility path (only if vendor key is configured)
        let vendor_pubkey = match self.vendor_pubkey() {
            Ok(vk) => vk,
            Err(_) => {
                return self.base_status(
                    LicenseStatusKind::ActivationRequired,
                    "أدخل كلمة مرور التثبيت المعتمدة لتفعيل النظام على هذا الكمبيوتر.",
                    "Enter the approved installation password to activate this computer.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }
        };

        let (payload, _) = match verify_license_envelope(raw_text, &vendor_pubkey) {
            Ok(res) => res,
            Err(err) => {
                return self.base_status(
                    LicenseStatusKind::InvalidSignature,
                    "فشل التحقق من ملف التفعيل. يرجى إدخال كلمة مرور التثبيت.",
                    &format!("Activation verification failed: {err}"),
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }
        };

        if payload.device_id.as_bytes().ct_eq(device_id.as_bytes()).unwrap_u8() != 1 {
            return self.base_status(
                LicenseStatusKind::WrongDevice,
                "هذا الترخيص مخصص لكمبيوتر آخر ولا يمكن استخدامه على هذا الجهاز.",
                "This license is bound to a different computer and cannot authorize this PC.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        }

        // Live cryptographic challenge-response proving this PC holds the non-exportable private key
        let mut nonce = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce);
        let challenge_sig = match self.provider.sign_challenge(&nonce) {
            Ok(sig) => sig,
            Err(_) => {
                return self.base_status(
                    LicenseStatusKind::WrongDevice,
                    "لم يتم العثور على المفتاح الخاص المحمي الخاص بهذا الترخيص على هذا الجهاز.",
                    "Protected private key possession check failed on this computer.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }
        };
        let Ok(lic_dev_pub) = decode_device_pubkey_b64(&payload.device_public_key_b64) else {
            return self.base_status(
                LicenseStatusKind::InvalidSignature,
                "المفتاح العام المضمّن في الترخيص غير صالح.",
                "Invalid embedded device public key.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        };
        if verify_device_challenge_signature(&lic_dev_pub, &nonce, &challenge_sig).is_err() {
            return self.base_status(
                LicenseStatusKind::WrongDevice,
                "فشل إثبات ملكية المفتاح الخاص لهذا الكمبيوتر.",
                "Device private key proof-of-possession failed.",
                &sec,
                Some(req_code),
                Some(fp),
            );
        }

        if sec.revoked_license_ids.contains(&payload.license_id) {
            let mut dto = self.base_status(
                LicenseStatusKind::Revoked,
                "تم إلغاء ترخيص هذا الكمبيوتر من قِبل الإدارة. يلزم تفعيل ترخيص بديل.",
                "This computer's license has been revoked by the administrator.",
                &sec,
                Some(req_code),
                Some(fp),
            );
            dto.license_id = Some(payload.license_id);
            return dto;
        }

        let now = Utc::now().to_rfc3339();
        match is_license_expired(&payload, &now) {
            Ok(true) => {
                let mut dto = self.base_status(
                    LicenseStatusKind::Expired,
                    "انتهت صلاحية ترخيص هذا الجهاز. يرجى التجديد أو إدخال ترخيص محدث.",
                    "This device license has expired. Please renew or import an updated license.",
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
                dto.license_id = Some(payload.license_id);
                dto.expires_at = payload.expires_at;
                return dto;
            }
            Err(err) => {
                return self.base_status(
                    LicenseStatusKind::InvalidSignature,
                    "تاريخ صلاحية الترخيص غير صالح.",
                    &err,
                    &sec,
                    Some(req_code),
                    Some(fp),
                );
            }
            Ok(false) => {}
        }

        LicenseStatusDto {
            valid: true,
            status: LicenseStatusKind::Active,
            message_ar: "هذا الكمبيوتر مرخّص ومفعّل بأمان.".to_string(),
            message_en: "This computer is securely licensed and activated.".to_string(),
            device_request_code: Some(req_code),
            device_key_fingerprint: Some(fp),
            license_id: Some(payload.license_id),
            customer_name: Some(payload.customer_name),
            edition: Some(payload.edition),
            issued_at: Some(payload.issued_at),
            expires_at: payload.expires_at,
            offline_mode: true,
            revocation_sequence: sec.revocation_sequence,
            last_revocation_check_at: sec.last_revocation_check_at.clone(),
            remaining_attempts: MAX_FAILED_ATTEMPTS,
            locked_until_epoch_secs: None,
            requires_activation_password: payload.activation_password_hash_hex.is_some(),
            platform_supported: self.provider.platform_supported(),
        }
    }

    /// Activates the current Windows computer using the official installation password.
    /// Verifies against the salted iterated SHA-256 hash, enforces persistent rate limiting,
    /// proves possession of the machine's non-exportable CNG key, and seals a device-bound
    /// `TOMACT2.` activation record with Windows DPAPI.
    pub fn activate_with_password(&self, install_password: &str) -> Result<LicenseStatusDto, String> {
        let _guard = self.lock.lock().map_err(|_| "Licensing state lock error".to_string())?;
        if !self.provider.platform_supported() {
            return Err(
                "حماية التثبيت المرتبط بالجهاز متاحة حصرياً على نظام Windows Desktop. / Device-bound installation protection is exclusively available on Windows Desktop."
                    .to_string(),
            );
        }
        let mut sec = self.load_security_state();

        let now_secs = Utc::now().timestamp();
        if let Some(locked_until) = sec.locked_until_epoch_secs {
            if now_secs < locked_until {
                let wait = locked_until - now_secs;
                return Err(format!(
                    "تم إيقاف محاولات التفعيل مؤقتاً. يرجى الانتظار {wait} ثانية. / Too many failed attempts. Retry in {wait}s."
                ));
            }
        }

        let ov = self
            .install_password_override
            .as_ref()
            .map(|(s, h, i)| (s.as_str(), h.as_str(), *i));
        if let Err(err) = verify_install_password(install_password, ov) {
            self.record_failed_attempt(&mut sec);
            return Err(err);
        }

        let pubkey_sec1 = self.provider.ensure_device_public_key()?;
        let (device_id, _, _) = derive_device_identity(&pubkey_sec1);

        // Live challenge-response proof of non-exportable private key possession before persisting
        let mut nonce = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce);
        let sig = self.provider.sign_challenge(&nonce)?;
        verify_device_challenge_signature(&pubkey_sec1, &nonce, &sig)?;

        let rec = InstallActivationRecord {
            schema_version: 2,
            product: "sd.pharmacychain.erp".to_string(),
            method: "install_password".to_string(),
            device_id,
            device_public_key_b64: B64_URL.encode(&pubkey_sec1),
            activated_at: Utc::now().to_rfc3339(),
        };
        let payload = format!(
            "{}{}",
            INSTALL_ACTIVATION_PREFIX,
            serde_json::to_string(&rec)
                .map_err(|e| format!("Failed serializing activation record: {e}"))?
        );
        let sealed = self.provider.seal_blob(payload.as_bytes())?;
        self.atomic_write(&self.license_path(), &sealed)?;
        self.reset_attempts(&mut sec);

        drop(_guard);
        Ok(self.verify_status())
    }

    /// Verifies and installs a legacy vendor-signed activation license on the current computer.
    pub fn activate_with_license(
        &self,
        license_token: &str,
        activation_password: Option<&str>,
    ) -> Result<LicenseStatusDto, String> {
        let _guard = self.lock.lock().map_err(|_| "Licensing state lock error".to_string())?;
        if !self.provider.platform_supported() {
            return Err(
                "حماية الترخيص المرتبط بالجهاز متاحة حصرياً على نظام Windows Desktop. / Device-bound licensing is exclusively available on Windows Desktop."
                    .to_string(),
            );
        }
        let mut sec = self.load_security_state();

        let now_secs = Utc::now().timestamp();
        if let Some(locked_until) = sec.locked_until_epoch_secs {
            if now_secs < locked_until {
                let wait = locked_until - now_secs;
                return Err(format!(
                    "تم إيقاف محاولات التفعيل مؤقتاً. يرجى الانتظار {wait} ثانية. / Too many failed attempts. Retry in {wait}s."
                ));
            }
        }

        let pubkey_sec1 = self.provider.ensure_device_public_key()?;
        let (device_id, _, _) = derive_device_identity(&pubkey_sec1);
        let vendor_pubkey = self.vendor_pubkey()?;

        let (payload, cleaned_token) = match verify_license_envelope(license_token, &vendor_pubkey) {
            Ok(ok) => ok,
            Err(err) => {
                self.record_failed_attempt(&mut sec);
                return Err(format!("مفتاح التفعيل غير صالح: {err}"));
            }
        };

        if payload.device_id.as_bytes().ct_eq(device_id.as_bytes()).unwrap_u8() != 1 {
            self.record_failed_attempt(&mut sec);
            return Err(
                "هذا الترخيص مرتبط بكمبيوتر آخر ولا يطابق رمز طلب هذا الجهاز. / License is bound to a different computer."
                    .to_string(),
            );
        }

        if let Err(err) = verify_optional_activation_password(&payload, activation_password) {
            self.record_failed_attempt(&mut sec);
            return Err(format!("كلمة مرور التفعيل غير صحيحة: {err}"));
        }

        if sec.revoked_license_ids.contains(&payload.license_id) {
            self.record_failed_attempt(&mut sec);
            return Err("تم إلغاء هذا الترخيص من قِبل الإدارة ولا يمكن إعادة استخدامه.".to_string());
        }

        let now = Utc::now().to_rfc3339();
        if is_license_expired(&payload, &now)? {
            return Err("انتهت صلاحية هذا الترخيص. اطلب ترخيصاً محدثاً من الإدارة.".to_string());
        }

        // Proof of private key possession BEFORE persisting
        let mut nonce = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce);
        let sig = self.provider.sign_challenge(&nonce)?;
        let lic_dev_pub = decode_device_pubkey_b64(&payload.device_public_key_b64)?;
        verify_device_challenge_signature(&lic_dev_pub, &nonce, &sig)?;

        let sealed = self.provider.seal_blob(cleaned_token.as_bytes())?;
        self.atomic_write(&self.license_path(), &sealed)?;
        self.reset_attempts(&mut sec);

        drop(_guard);
        Ok(self.verify_status())
    }

    /// Imports a vendor-signed offline revocation list (`TOMREV1.<payload>.<sig>`).
    /// Enforces strictly monotonic sequence numbers to prevent downgrade attacks.
    pub fn import_revocation_list(&self, rev_token: &str) -> Result<RevocationImportResultDto, String> {
        let _guard = self.lock.lock().map_err(|_| "Licensing state lock error".to_string())?;
        let mut sec = self.load_security_state();
        let vendor_pubkey = self.vendor_pubkey()?;

        let rev = verify_revocation_envelope(rev_token, &vendor_pubkey)?;
        if rev.sequence <= sec.revocation_sequence {
            return Err(format!(
                "Revocation list sequence {} is not newer than currently installed sequence {}.",
                rev.sequence, sec.revocation_sequence
            ));
        }

        sec.revocation_sequence = rev.sequence;
        for id in &rev.revoked_license_ids {
            sec.revoked_license_ids.insert(id.clone());
        }
        sec.last_revocation_check_at = Some(Utc::now().to_rfc3339());
        self.save_security_state(&sec)?;

        let current_device_revoked = if let Ok(sealed) = fs::read(self.license_path()) {
            if let Ok(plain) = self.provider.unseal_blob(&sealed) {
                if let Ok(token) = std::str::from_utf8(&plain) {
                    verify_license_envelope(token, &vendor_pubkey)
                        .map(|(p, _)| sec.revoked_license_ids.contains(&p.license_id))
                        .unwrap_or(false)
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };

        Ok(RevocationImportResultDto {
            ok: true,
            sequence: rev.sequence,
            revoked_count: rev.revoked_license_ids.len(),
            current_device_revoked,
            message_ar: if current_device_revoked {
                "تم تحديث قائمة الإلغاء، وتم إلغاء ترخيص هذا الجهاز.".to_string()
            } else {
                "تم تحديث قائمة الإلغاء الموقّعة بنجاح؛ ترخيص هذا الجهاز سليم.".to_string()
            },
            message_en: if current_device_revoked {
                "Revocation list updated. This computer's license has been revoked.".to_string()
            } else {
                "Signed revocation list imported successfully. This device remains authorized.".to_string()
            },
        })
    }

    /// Optional online revocation check placeholder (honestly reports offline status until an
    /// administrator configures a signed HTTPS revocation endpoint).
    pub fn check_online_revocation(&self) -> OnlineRevocationCheckResultDto {
        OnlineRevocationCheckResultDto {
            checked: false,
            offline: true,
            revoked: false,
            message_ar: "لا يوجد خادم إلغاء سحابي مهيأ. يعتمد النظام حالياً على التحقق المحلي دون اتصال أو استيراد ملف قائمة الإلغاء الموقّعة (.tomrev).".to_string(),
            message_en: "No online revocation server is configured. Validation uses offline signature verification and signed .tomrev imports.".to_string(),
        }
    }
}
