use serde::{Deserialize, Serialize};

/// Status payload for USB HID barcode scanner detection.
///
/// NOTE: On Windows, standard USB handheld laser scanners in HID Keyboard Wedge mode behave
/// identically to keyboards. This service documents the detection method transparently and
/// never claims physical USB device identity certainty unless Win32 Raw Input (`WM_INPUT`)
/// registration is explicitly active and verified on hardware.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BarcodeInputCapabilities {
    pub hid_keyboard_wedge_supported: bool,
    pub raw_input_active: bool,
    pub detection_strategy: String,
    pub default_suffix: String,
    pub notes: String,
}

pub fn get_barcode_capabilities() -> BarcodeInputCapabilities {
    BarcodeInputCapabilities {
        hid_keyboard_wedge_supported: true,
        raw_input_active: false,
        detection_strategy: "hid_timing_burst".to_string(),
        default_suffix: "Enter".to_string(),
        notes: "Standard USB HID Keyboard Wedge scanners work without COM ports or vendor software. Detection uses configurable inter-character timing, total burst duration, min/max length, prefix, and suffix (Enter). Timing-based detection cannot guarantee physical USB device identity.".to_string(),
    }
}
