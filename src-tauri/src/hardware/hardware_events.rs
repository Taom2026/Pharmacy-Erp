use serde::{Deserialize, Serialize};

pub const EVENT_PRINTER_STATUS: &str = "hardware://printer-status";
pub const EVENT_SCANNER_STATUS: &str = "hardware://scanner-status";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareStatusEvent {
    pub device_kind: String, // "printer" | "barcode_scanner"
    pub device_name: String,
    pub state: String,       // "ready" | "offline" | "error" | "disconnected"
    pub message: String,
    pub timestamp: String,
}
