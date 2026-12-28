pub mod barcode_input_service;
pub mod escpos_encoder;
pub mod hardware_events;
pub mod printer_commands;
pub mod printer_service;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub port_name: String,
    pub driver_name: String,
    pub status: String,
    pub is_default: bool,
    pub is_usb: bool,
    pub is_online: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CutMode {
    None,
    Partial,
    Full,
}

impl Default for CutMode {
    fn default() -> Self {
        Self::Partial
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PrintDensity {
    Light,
    Normal,
    Dark,
}

impl Default for PrintDensity {
    fn default() -> Self {
        Self::Normal
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintRasterRequest {
    pub printer_name: String,
    /// Width in packed bytes (e.g., 72 bytes = 576 dots for 80mm; 48 bytes = 384 dots for 58mm).
    pub width_bytes: u16,
    /// Total height in pixels.
    pub height_px: u32,
    /// Standard base64-encoded 1-bit-per-pixel monochrome bitmap (MSB = leftmost dot, 1 = black).
    pub raster_b64: String,
    #[serde(default = "default_copies")]
    pub copies: u8,
    #[serde(default)]
    pub density: PrintDensity,
    #[serde(default)]
    pub cut_mode: CutMode,
    #[serde(default = "default_feed_lines")]
    pub feed_lines_before_cut: u8,
    #[serde(default)]
    pub open_cash_drawer: bool,
    /// Optional safe internal invoice reference for native ESC/POS QR fallback.
    #[serde(default)]
    pub native_qr_payload: Option<String>,
    #[serde(default)]
    pub job_name: Option<String>,
}

fn default_copies() -> u8 {
    1
}

fn default_feed_lines() -> u8 {
    4
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintJobResult {
    pub ok: bool,
    pub printer_name: String,
    pub bytes_written: usize,
    pub copies_printed: u8,
    pub transport: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterConnectionCheck {
    pub printer_name: String,
    pub found: bool,
    pub is_online: bool,
    pub port_name: String,
    pub driver_name: String,
    pub status: String,
    pub transport: String,
    pub guidance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareCapabilities {
    pub os: String,
    pub printer_spooler_available: bool,
    pub printer_transport: String,
    pub escpos_raster_supported: bool,
    pub raw_input_device_id_available: bool,
    pub scanner_detection_mode: String,
    pub notes: String,
}
