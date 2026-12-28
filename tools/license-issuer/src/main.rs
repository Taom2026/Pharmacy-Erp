use base64::engine::general_purpose::{STANDARD as B64_STD, URL_SAFE_NO_PAD as B64_URL};
use base64::Engine;
use chrono::Utc;
use ed25519_dalek::{Signer, SigningKey};
use p256::ecdsa::VerifyingKey as P256VerifyingKey;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

const PRODUCT_ID: &str = "sd.pharmacychain.erp";
const LICENSE_PREFIX: &str = "TOMLIC1";
const REVOCATION_PREFIX: &str = "TOMREV1";
const DEFAULT_PW_ITERATIONS: u32 = 80_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceRequestInput {
    schema_version: u8,
    product: String,
    device_id: String,
    device_public_key_spki_b64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LicensePayload {
    schema_version: u8,
    product: String,
    license_id: String,
    customer_name: String,
    edition: String,
    device_id: String,
    device_public_key_b64: String,
    issued_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    expires_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activation_password_salt_b64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activation_password_hash_hex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activation_password_iterations: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RevocationListPayload {
    schema_version: u8,
    product: String,
    sequence: u64,
    issued_at: String,
    revoked_license_ids: Vec<String>,
}

fn parse_flags(args: &[String]) -> Result<HashMap<String, String>, String> {
    let mut map = HashMap::new();
    let mut i = 0;
    while i < args.len() {
        let key = &args[i];
        if !key.starts_with("--") {
            return Err(format!("Unexpected argument: {key}"));
        }
        let val = args
            .get(i + 1)
            .ok_or_else(|| format!("Missing value for flag {key}"))?;
        map.insert(key.trim_start_matches('-').to_string(), val.clone());
        i += 2;
    }
    Ok(map)
}

fn require_flag<'a>(flags: &'a HashMap<String, String>, name: &str) -> Result<&'a str, String> {
    flags
        .get(name)
        .map(String::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("Missing required flag --{name}"))
}

fn derive_device_id(pubkey_sec1: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"TOM-PHARMACY-ERP-DEVICE-ID-V1|");
    hasher.update(pubkey_sec1);
    hex::encode(hasher.finalize())
}

fn derive_activation_password_hash(password: &str, salt: &[u8], iterations: u32) -> String {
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

fn load_vendor_signing_key(path: &str) -> Result<SigningKey, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed reading private key: {e}"))?;
    let bytes = B64_STD
        .decode(raw.trim())
        .or_else(|_| B64_URL.decode(raw.trim()))
        .map_err(|_| "Private key file must contain base64-encoded 32-byte Ed25519 seed.".to_string())?;
    let seed: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Ed25519 private key seed must be exactly 32 bytes.".to_string())?;
    Ok(SigningKey::from_bytes(&seed))
}

fn sign_envelope<T: Serialize>(prefix: &str, signing_key: &SigningKey, payload: &T) -> Result<String, String> {
    let json = serde_json::to_vec(payload).map_err(|e| format!("Serialization error: {e}"))?;
    let payload_b64 = B64_URL.encode(json);
    let signing_input = format!("{prefix}.{payload_b64}");
    let sig = signing_key.sign(signing_input.as_bytes());
    let sig_b64 = B64_URL.encode(sig.to_bytes());
    Ok(format!("{signing_input}.{sig_b64}"))
}

fn cmd_keygen(flags: &HashMap<String, String>) -> Result<(), String> {
    let out_dir = PathBuf::from(require_flag(flags, "out-dir")?);
    fs::create_dir_all(&out_dir).map_err(|e| format!("Failed creating output directory: {e}"))?;

    let signing_key = SigningKey::generate(&mut OsRng);
    let verifying_key = signing_key.verifying_key();

    let priv_path = out_dir.join("vendor_ed25519_private.key");
    let pub_path = out_dir.join("vendor_ed25519_public.b64");

    if priv_path.exists() {
        return Err(format!(
            "Refusing to overwrite existing private key file: {}",
            priv_path.display()
        ));
    }

    let priv_b64 = B64_STD.encode(signing_key.to_bytes());
    let pub_b64 = B64_STD.encode(verifying_key.to_bytes());

    fs::write(&priv_path, format!("{priv_b64}\n"))
        .map_err(|e| format!("Failed writing private key: {e}"))?;
    fs::write(&pub_path, format!("{pub_b64}\n"))
        .map_err(|e| format!("Failed writing public key: {e}"))?;

    println!("Generated Ed25519 vendor licensing keypair:");
    println!("  Private key (KEEP OFFLINE / NEVER COMMIT): {}", priv_path.display());
    println!("  Public key file:                           {}", pub_path.display());
    println!("  TOM_LICENSE_PUBLIC_KEY_B64={pub_b64}");
    Ok(())
}

fn cmd_issue(flags: &HashMap<String, String>) -> Result<(), String> {
    let key_path = require_flag(flags, "private-key")?;
    let req_path = require_flag(flags, "request")?;
    let license_id = require_flag(flags, "license-id")?.trim().to_string();
    let customer = require_flag(flags, "customer")?.trim().to_string();
    let edition = flags
        .get("edition")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Standard".to_string());

    let expires_at = if let Some(exp) = flags.get("expires") {
        let trimmed = exp.trim();
        if !trimmed.is_empty() {
            chrono::DateTime::parse_from_rfc3339(trimmed)
                .map_err(|_| "--expires must be a valid RFC3339 timestamp (e.g. 2027-12-31T23:59:59Z)".to_string())?;
            Some(trimmed.to_string())
        } else {
            None
        }
    } else {
        None
    };

    let req_raw = fs::read_to_string(req_path).map_err(|e| format!("Failed reading request JSON: {e}"))?;
    let req: DeviceRequestInput = serde_json::from_str(&req_raw)
        .map_err(|e| format!("Invalid device_request.json format: {e}"))?;

    if req.schema_version != 1 || req.product != PRODUCT_ID {
        return Err("Device request does not belong to TOM Pharmacy ERP (schema v1).".to_string());
    }

    let pub_bytes = B64_URL
        .decode(req.device_public_key_spki_b64.trim())
        .or_else(|_| B64_STD.decode(req.device_public_key_spki_b64.trim()))
        .map_err(|_| "Invalid device public key base64.".to_string())?;
    P256VerifyingKey::from_sec1_bytes(&pub_bytes)
        .map_err(|_| "Device public key is not a valid ECDSA P-256 SEC1 point.".to_string())?;

    let derived = derive_device_id(&pub_bytes);
    if derived != req.device_id.trim().to_ascii_lowercase() {
        return Err("Device ID mismatch against embedded P-256 public key.".to_string());
    }

    let (salt_b64, hash_hex, iterations) = if let Some(pw) = flags.get("password").filter(|s| !s.trim().is_empty()) {
        let mut salt = [0u8; 16];
        OsRng.fill_bytes(&mut salt);
        let hash = derive_activation_password_hash(pw, &salt, DEFAULT_PW_ITERATIONS);
        (Some(B64_STD.encode(salt)), Some(hash), Some(DEFAULT_PW_ITERATIONS))
    } else {
        (None, None, None)
    };

    let payload = LicensePayload {
        schema_version: 1,
        product: PRODUCT_ID.to_string(),
        license_id: license_id.clone(),
        customer_name: customer,
        edition,
        device_id: derived,
        device_public_key_b64: B64_URL.encode(&pub_bytes),
        issued_at: Utc::now().to_rfc3339(),
        expires_at,
        activation_password_salt_b64: salt_b64,
        activation_password_hash_hex: hash_hex,
        activation_password_iterations: iterations,
    };

    let signing_key = load_vendor_signing_key(key_path)?;
    let token = sign_envelope(LICENSE_PREFIX, &signing_key, &payload)?;

    if let Some(out_path) = flags.get("out") {
        fs::write(out_path, format!("{token}\n")).map_err(|e| format!("Failed writing license file: {e}"))?;
        println!("Issued signed license {license_id} -> {out_path}");
    } else {
        println!("{token}");
    }
    Ok(())
}

fn cmd_revoke(flags: &HashMap<String, String>) -> Result<(), String> {
    let key_path = require_flag(flags, "private-key")?;
    let seq: u64 = require_flag(flags, "sequence")?
        .parse()
        .map_err(|_| "--sequence must be a positive integer.".to_string())?;
    if seq == 0 {
        return Err("--sequence must be >= 1.".to_string());
    }
    let ids_raw = flags.get("ids").map(String::as_str).unwrap_or("");
    let revoked_license_ids: Vec<String> = ids_raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let payload = RevocationListPayload {
        schema_version: 1,
        product: PRODUCT_ID.to_string(),
        sequence: seq,
        issued_at: Utc::now().to_rfc3339(),
        revoked_license_ids,
    };

    let signing_key = load_vendor_signing_key(key_path)?;
    let token = sign_envelope(REVOCATION_PREFIX, &signing_key, &payload)?;

    if let Some(out_path) = flags.get("out") {
        fs::write(out_path, format!("{token}\n"))
            .map_err(|e| format!("Failed writing revocation file: {e}"))?;
        println!("Issued signed revocation list sequence={seq} -> {out_path}");
    } else {
        println!("{token}");
    }
    Ok(())
}

fn print_usage() {
    eprintln!("TOM Pharmacy ERP — Offline Vendor License Issuer CLI");
    eprintln!("Commands:");
    eprintln!("  keygen --out-dir <dir>");
    eprintln!("  issue  --private-key <path> --request <device_request.json> --license-id <id> --customer <name> [--edition <ed>] [--expires <RFC3339>] [--password <one-time-pw>] [--out <file.tomlic>]");
    eprintln!("  revoke --private-key <path> --sequence <N> --ids <id1,id2> [--out <file.tomrev>]");
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        print_usage();
        return ExitCode::FAILURE;
    }
    let cmd = args[0].as_str();
    let res = parse_flags(&args[1..]).and_then(|flags| match cmd {
        "keygen" => cmd_keygen(&flags),
        "issue" => cmd_issue(&flags),
        "revoke" => cmd_revoke(&flags),
        _ => {
            print_usage();
            Err(format!("Unknown subcommand: {cmd}"))
        }
    });

    match res {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("Error: {err}");
            ExitCode::FAILURE
        }
    }
}
