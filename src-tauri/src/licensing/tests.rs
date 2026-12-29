use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64_URL;
use base64::Engine;
use chrono::{Duration, Utc};
use ed25519_dalek::{Signer, SigningKey as EdSigningKey};
use p256::ecdsa::{signature::Signer as P256Signer, Signature as P256Signature, SigningKey as P256SigningKey};
use rand::rngs::OsRng;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use super::envelope::{
    derive_activation_password_hash, derive_device_identity, LicensePayload, RevocationListPayload,
};
use super::service::LicenseService;
use super::windows_keystore::DeviceKeyProvider;
use super::{LicenseStatusKind, LICENSE_FORMAT_PREFIX, MAX_FAILED_ATTEMPTS, REVOCATION_FORMAT_PREFIX};

/// In-memory simulated Windows CNG/DPAPI provider for automated unit testing.
/// Uses real ECDSA P-256 cryptography and a machine-tag seal simulating DPAPI binding.
struct MockWindowsProvider {
    machine_tag: String,
    signing_key: P256SigningKey,
    tamper_signature: Arc<Mutex<bool>>,
}

impl MockWindowsProvider {
    fn new(machine_tag: &str) -> Self {
        Self {
            machine_tag: machine_tag.to_string(),
            signing_key: P256SigningKey::random(&mut OsRng),
            tamper_signature: Arc::new(Mutex::new(false)),
        }
    }

    fn public_sec1(&self) -> Vec<u8> {
        self.signing_key
            .verifying_key()
            .to_encoded_point(false)
            .as_bytes()
            .to_vec()
    }
}

impl DeviceKeyProvider for MockWindowsProvider {
    fn platform_supported(&self) -> bool {
        true
    }

    fn ensure_device_public_key(&self) -> Result<Vec<u8>, String> {
        Ok(self.public_sec1())
    }

    fn sign_challenge(&self, message: &[u8]) -> Result<Vec<u8>, String> {
        let sig: P256Signature = self.signing_key.sign(message);
        let mut raw = sig.to_bytes().to_vec();
        if *self.tamper_signature.lock().unwrap() {
            raw[0] ^= 0xFF;
        }
        Ok(raw)
    }

    fn seal_blob(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        out.extend_from_slice(self.machine_tag.as_bytes());
        out.push(b':');
        out.extend_from_slice(plaintext);
        Ok(out)
    }

    fn unseal_blob(&self, ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let prefix = format!("{}:", self.machine_tag);
        let rest = ciphertext
            .strip_prefix(prefix.as_bytes())
            .ok_or_else(|| "DPAPI machine mismatch".to_string())?;
        Ok(rest.to_vec())
    }
}

struct TempDirGuard(PathBuf);

impl TempDirGuard {
    fn new(label: &str) -> Self {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tom_lic_test_{label}_{nonce}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn sign_license(vendor: &EdSigningKey, payload: &LicensePayload) -> String {
    let payload_json = serde_json::to_vec(payload).unwrap();
    let payload_b64 = B64_URL.encode(payload_json);
    let msg = format!("{LICENSE_FORMAT_PREFIX}.{payload_b64}");
    let sig = vendor.sign(msg.as_bytes());
    let sig_b64 = B64_URL.encode(sig.to_bytes());
    format!("{msg}.{sig_b64}")
}

fn sign_revocation(vendor: &EdSigningKey, payload: &RevocationListPayload) -> String {
    let payload_json = serde_json::to_vec(payload).unwrap();
    let payload_b64 = B64_URL.encode(payload_json);
    let msg = format!("{REVOCATION_FORMAT_PREFIX}.{payload_b64}");
    let sig = vendor.sign(msg.as_bytes());
    let sig_b64 = B64_URL.encode(sig.to_bytes());
    format!("{msg}.{sig_b64}")
}

fn make_payload(
    pubkey_sec1: &[u8],
    license_id: &str,
    expires_at: Option<String>,
    password: Option<&str>,
) -> LicensePayload {
    let (device_id, _, _) = derive_device_identity(pubkey_sec1);
    let (salt_b64, hash_hex, iters) = if let Some(pw) = password {
        let salt = b"unit-test-salt-16".to_vec();
        let hash = derive_activation_password_hash(pw, &salt, 10_000);
        (Some(B64_URL.encode(&salt)), Some(hash), Some(10_000))
    } else {
        (None, None, None)
    };
    LicensePayload {
        schema_version: 1,
        product: "sd.pharmacychain.erp".to_string(),
        license_id: license_id.to_string(),
        customer_name: "Test Pharmacy".to_string(),
        edition: "Enterprise".to_string(),
        device_id,
        device_public_key_b64: B64_URL.encode(pubkey_sec1),
        issued_at: Utc::now().to_rfc3339(),
        expires_at,
        activation_password_salt_b64: salt_b64,
        activation_password_hash_hex: hash_hex,
        activation_password_iterations: iters,
    }
}

#[test]
fn first_launch_requires_activation_and_valid_license_activates() {
    let dir = TempDirGuard::new("valid_activation");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let initial = svc.verify_status();
    assert!(!initial.valid);
    assert_eq!(initial.status, LicenseStatusKind::ActivationRequired);
    assert!(initial.device_request_code.is_some());

    let token = sign_license(&vendor, &make_payload(&pubkey, "LIC-001", None, None));
    let after = svc.activate_with_license(&token, None).expect("activation should succeed");
    assert!(after.valid);
    assert_eq!(after.status, LicenseStatusKind::Active);
    assert_eq!(after.license_id.as_deref(), Some("LIC-001"));
}

#[test]
fn tampered_signature_and_wrong_vendor_key_rejected() {
    let dir = TempDirGuard::new("bad_sig");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let attacker = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let forged = sign_license(&attacker, &make_payload(&pubkey, "LIC-FORGED", None, None));
    assert!(svc.activate_with_license(&forged, None).is_err());

    let valid = sign_license(&vendor, &make_payload(&pubkey, "LIC-TAMPER", None, None));
    let mut parts: Vec<&str> = valid.split('.').collect();
    let mut raw_sig = B64_URL.decode(parts[2]).unwrap();
    raw_sig[5] ^= 0xAA;
    let mutated_sig = B64_URL.encode(raw_sig);
    parts[2] = &mutated_sig;
    assert!(svc.activate_with_license(&parts.join("."), None).is_err());
}

#[test]
fn copied_license_file_and_wrong_device_token_are_rejected() {
    let dir_a = TempDirGuard::new("copy_a");
    let dir_b = TempDirGuard::new("copy_b");
    let vendor = EdSigningKey::generate(&mut OsRng);

    let prov_a = MockWindowsProvider::new("PC-A");
    let pub_a = prov_a.public_sec1();
    let svc_a = LicenseService::with_vendor_key(
        dir_a.0.clone(),
        Box::new(prov_a),
        vendor.verifying_key(),
    );

    let token_for_a = sign_license(&vendor, &make_payload(&pub_a, "LIC-PC-A", None, None));
    assert!(svc_a.activate_with_license(&token_for_a, None).unwrap().valid);

    // Simulate copying device.license from PC-A to PC-B
    std::fs::copy(dir_a.0.join("device.license"), dir_b.0.join("device.license")).unwrap();

    let prov_b = MockWindowsProvider::new("PC-B");
    let svc_b = LicenseService::with_vendor_key(
        dir_b.0.clone(),
        Box::new(prov_b),
        vendor.verifying_key(),
    );

    // Copying sealed DPAPI file to PC-B fails with WrongDevice
    let copied_status = svc_b.verify_status();
    assert!(!copied_status.valid);
    assert_eq!(copied_status.status, LicenseStatusKind::WrongDevice);

    // Even re-importing PC-A's raw token onto PC-B fails device binding check
    assert!(svc_b.activate_with_license(&token_for_a, None).is_err());
}

#[test]
fn failed_private_key_challenge_blocks_activation_status() {
    let dir = TempDirGuard::new("challenge_fail");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let tamper_flag = Arc::clone(&provider.tamper_signature);
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let token = sign_license(&vendor, &make_payload(&pubkey, "LIC-CHAL", None, None));
    assert!(svc.activate_with_license(&token, None).unwrap().valid);

    *tamper_flag.lock().unwrap() = true;
    let status = svc.verify_status();
    assert!(!status.valid);
    assert_eq!(status.status, LicenseStatusKind::WrongDevice);
}

#[test]
fn optional_activation_password_is_enforced_without_plaintext_storage() {
    let dir = TempDirGuard::new("act_pw");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let token = sign_license(
        &vendor,
        &make_payload(&pubkey, "LIC-PW", None, Some("OneTime#2026!")),
    );
    assert!(!token.contains("OneTime#2026!"));
    assert!(svc.activate_with_license(&token, None).is_err());
    assert!(svc.activate_with_license(&token, Some("wrong")).is_err());
    let ok = svc.activate_with_license(&token, Some("OneTime#2026!")).unwrap();
    assert!(ok.valid);
    assert!(ok.requires_activation_password);
}

#[test]
fn expired_license_is_rejected() {
    let dir = TempDirGuard::new("expired");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let yesterday = (Utc::now() - Duration::days(1)).to_rfc3339();
    let expired_token = sign_license(&vendor, &make_payload(&pubkey, "LIC-OLD", Some(yesterday), None));
    assert!(svc.activate_with_license(&expired_token, None).is_err());
}

#[test]
fn revocation_list_enforces_monotonic_sequence_and_revokes_device() {
    let dir = TempDirGuard::new("revocation");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let pubkey = provider.public_sec1();
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    let token = sign_license(&vendor, &make_payload(&pubkey, "LIC-REV-TARGET", None, None));
    assert!(svc.activate_with_license(&token, None).unwrap().valid);

    let rev_v2 = sign_revocation(
        &vendor,
        &RevocationListPayload {
            schema_version: 1,
            product: "sd.pharmacychain.erp".to_string(),
            sequence: 2,
            issued_at: Utc::now().to_rfc3339(),
            revoked_license_ids: vec!["LIC-OTHER".to_string()],
        },
    );
    let res2 = svc.import_revocation_list(&rev_v2).unwrap();
    assert!(res2.ok);
    assert!(!res2.current_device_revoked);
    assert!(svc.verify_status().valid);

    // Older sequence must be rejected (anti-downgrade)
    let rev_v1 = sign_revocation(
        &vendor,
        &RevocationListPayload {
            schema_version: 1,
            product: "sd.pharmacychain.erp".to_string(),
            sequence: 1,
            issued_at: Utc::now().to_rfc3339(),
            revoked_license_ids: vec![],
        },
    );
    assert!(svc.import_revocation_list(&rev_v1).is_err());

    // Newer sequence revoking this device must lock out startup verification
    let rev_v3 = sign_revocation(
        &vendor,
        &RevocationListPayload {
            schema_version: 1,
            product: "sd.pharmacychain.erp".to_string(),
            sequence: 3,
            issued_at: Utc::now().to_rfc3339(),
            revoked_license_ids: vec!["LIC-REV-TARGET".to_string()],
        },
    );
    let res3 = svc.import_revocation_list(&rev_v3).unwrap();
    assert!(res3.current_device_revoked);
    let after = svc.verify_status();
    assert!(!after.valid);
    assert_eq!(after.status, LicenseStatusKind::Revoked);
}

#[test]
fn persistent_rate_limiter_locks_after_max_failed_attempts() {
    let dir = TempDirGuard::new("rate_limit");
    let vendor = EdSigningKey::generate(&mut OsRng);
    let provider = MockWindowsProvider::new("PC-A");
    let svc = LicenseService::with_vendor_key(
        dir.0.clone(),
        Box::new(provider),
        vendor.verifying_key(),
    );

    for _ in 0..MAX_FAILED_ATTEMPTS {
        assert!(svc.activate_with_license("TOMLIC1.bad.bad", None).is_err());
    }

    let status = svc.verify_status();
    assert_eq!(status.remaining_attempts, 0);
    assert!(status.locked_until_epoch_secs.is_some());
    assert!(svc.activate_with_license("TOMLIC1.bad.bad", None).unwrap_err().contains("Retry in"));
}

#[test]
fn install_password_activates_device_and_persists_offline() {
    use base64::engine::general_purpose::STANDARD as B64_STD;

    let dir = TempDirGuard::new("install_pw_ok");
    let provider = MockWindowsProvider::new("PC-A");
    let salt = b"test-only-salt-32-bytes-01234567";
    let test_pw = "TestOnly#Pw123";
    let hash_hex = derive_activation_password_hash(test_pw, salt, 10_000);
    let svc = LicenseService::with_install_password_verifier(
        dir.0.clone(),
        Box::new(provider),
        B64_STD.encode(salt),
        hash_hex,
        10_000,
    );

    let initial = svc.verify_status();
    assert!(!initial.valid);
    assert_eq!(initial.status, LicenseStatusKind::ActivationRequired);
    assert!(initial.requires_activation_password);

    assert!(svc.activate_with_password("wrong-password").is_err());

    let activated = svc
        .activate_with_password(test_pw)
        .expect("valid install password should activate");
    assert!(activated.valid);
    assert_eq!(activated.status, LicenseStatusKind::Active);
    assert_eq!(activated.edition.as_deref(), Some("Windows Desktop"));

    // Subsequent offline verification succeeds without asking again
    let rechecked = svc.verify_status();
    assert!(rechecked.valid);
    assert_eq!(rechecked.status, LicenseStatusKind::Active);
}

#[test]
fn copied_install_activation_file_is_rejected_on_second_pc() {
    use base64::engine::general_purpose::STANDARD as B64_STD;

    let dir_a = TempDirGuard::new("install_pw_copy_a");
    let dir_b = TempDirGuard::new("install_pw_copy_b");
    let salt = b"test-only-salt-32-bytes-89abcdef";
    let test_pw = "TestOnly#Copy456";
    let hash_hex = derive_activation_password_hash(test_pw, salt, 10_000);

    let svc_a = LicenseService::with_install_password_verifier(
        dir_a.0.clone(),
        Box::new(MockWindowsProvider::new("PC-A")),
        B64_STD.encode(salt),
        hash_hex.clone(),
        10_000,
    );
    assert!(svc_a.activate_with_password(test_pw).unwrap().valid);

    // Copy DPAPI-sealed activation file from PC-A to PC-B
    std::fs::copy(dir_a.0.join("device.license"), dir_b.0.join("device.license")).unwrap();

    let svc_b = LicenseService::with_install_password_verifier(
        dir_b.0.clone(),
        Box::new(MockWindowsProvider::new("PC-B")),
        B64_STD.encode(salt),
        hash_hex,
        10_000,
    );
    let copied_status = svc_b.verify_status();
    assert!(!copied_status.valid);
    assert_eq!(copied_status.status, LicenseStatusKind::WrongDevice);
    assert!(svc_b.activate_with_password(test_pw).unwrap().valid);
}

#[test]
fn install_password_rate_limiter_locks_after_max_failed_attempts() {
    use base64::engine::general_purpose::STANDARD as B64_STD;

    let dir = TempDirGuard::new("install_pw_lock");
    let salt = b"test-only-salt-32-bytes-locktest";
    let hash_hex = derive_activation_password_hash("TestOnly#Lock789", salt, 10_000);
    let svc = LicenseService::with_install_password_verifier(
        dir.0.clone(),
        Box::new(MockWindowsProvider::new("PC-A")),
        B64_STD.encode(salt),
        hash_hex,
        10_000,
    );

    for _ in 0..MAX_FAILED_ATTEMPTS {
        assert!(svc.activate_with_password("bad-pass").is_err());
    }

    let status = svc.verify_status();
    assert_eq!(status.remaining_attempts, 0);
    assert!(status.locked_until_epoch_secs.is_some());
    assert!(svc
        .activate_with_password("TestOnly#Lock789")
        .unwrap_err()
        .contains("Retry in"));
}

