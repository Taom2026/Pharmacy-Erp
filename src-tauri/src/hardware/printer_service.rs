use super::{HardwareCapabilities, PrintJobResult, PrinterConnectionCheck, PrinterInfo};

/// Validate a Windows printer queue name strictly before interacting with Win32 spooler APIs.
pub fn validate_printer_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Printer name is required.".to_string());
    }
    if trimmed.len() > 256 {
        return Err("Printer name exceeds maximum allowed length (256 chars).".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c == '\0') {
        return Err("Printer name contains invalid control characters.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn get_hardware_capabilities() -> HardwareCapabilities {
    #[cfg(target_os = "windows")]
    {
        HardwareCapabilities {
            os: "windows".to_string(),
            printer_spooler_available: true,
            printer_transport: "winspool_raw_escpos".to_string(),
            escpos_raster_supported: true,
            raw_input_device_id_available: false,
            scanner_detection_mode: "hid_keyboard_wedge_timing".to_string(),
            notes: "Windows Print Spooler RAW ESC/POS transport is active (requires printer driver installed for Xprinter XP-851). USB HID barcode scanner uses configurable keyboard-wedge timing detection; Win32 Raw Input device-level identification is not enabled in this build.".to_string(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        HardwareCapabilities {
            os: std::env::consts::OS.to_string(),
            printer_spooler_available: false,
            printer_transport: "unavailable_non_windows".to_string(),
            escpos_raster_supported: true,
            raw_input_device_id_available: false,
            scanner_detection_mode: "hid_keyboard_wedge_timing".to_string(),
            notes: "Windows Print Spooler RAW transport is only available on Windows Desktop. Use receipt preview or browser print outside Windows.".to_string(),
        }
    }
}

/// Enumerate installed Windows printers with port, driver, default flag, and USB heuristic.
/// Uses a fixed read-only PowerShell command with zero user-input interpolation.
pub fn list_installed_printers() -> Result<Vec<PrinterInfo>, String> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"
$defaultName = (Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | Where-Object { $_.Default -eq $true } | Select-Object -First 1 -ExpandProperty Name)
$items = Get-Printer -ErrorAction Stop | ForEach-Object {
  $st = [string]$_.PrinterStatus
  $port = [string]$_.PortName
  $driver = [string]$_.DriverName
  [PSCustomObject]@{
    name = [string]$_.Name
    portName = $port
    driverName = $driver
    status = $st
    isDefault = ($_.Name -eq $defaultName)
    isUsb = ($port -match 'USB|DOT4' -or $driver -match 'XP-851|Xprinter|POS-80|Thermal')
    isOnline = ($st -notmatch 'Offline|Error|PaperOut|Paused|Stopped')
  }
}
@($items) | ConvertTo-Json -Compress
"#;
        let output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .output()
            .map_err(|e| format!("Failed to query Windows printers: {e}"))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "Windows printer discovery failed.".to_string()
            } else {
                err
            });
        }

        let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if raw.is_empty() || raw == "null" {
            return Ok(Vec::new());
        }
        let parsed: Vec<PrinterInfo> = if raw.starts_with('[') {
            serde_json::from_str(&raw).map_err(|e| format!("Failed to parse printer list: {e}"))?
        } else {
            let single: PrinterInfo =
                serde_json::from_str(&raw).map_err(|e| format!("Failed to parse printer: {e}"))?;
            vec![single]
        };
        Ok(parsed)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

pub fn check_printer_connection(printer_name: &str) -> Result<PrinterConnectionCheck, String> {
    let valid_name = validate_printer_name(printer_name)?;
    #[cfg(target_os = "windows")]
    {
        let printers = list_installed_printers()?;
        if let Some(found) = printers
            .into_iter()
            .find(|p| p.name.eq_ignore_ascii_case(&valid_name))
        {
            let guidance = if found.is_online {
                "Printer queue is ready in Windows Spooler. Send a test receipt to verify physical output and Arabic rendering.".to_string()
            } else {
                format!(
                    "Printer status is '{}'. Verify USB cable, power switch, and paper roll, then confirm it is online in Windows Printers & Scanners.",
                    found.status
                )
            };
            return Ok(PrinterConnectionCheck {
                printer_name: found.name,
                found: true,
                is_online: found.is_online,
                port_name: found.port_name,
                driver_name: found.driver_name,
                status: found.status,
                transport: "winspool_raw_escpos".to_string(),
                guidance,
            });
        }
        Ok(PrinterConnectionCheck {
            printer_name: valid_name,
            found: false,
            is_online: false,
            port_name: String::new(),
            driver_name: String::new(),
            status: "not_found".to_string(),
            transport: "winspool_raw_escpos".to_string(),
            guidance: "Printer was not found in Windows. Install the Xprinter XP-851 Windows driver, reconnect USB, and refresh the printer list.".to_string(),
        })
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(PrinterConnectionCheck {
            printer_name: valid_name,
            found: false,
            is_online: false,
            port_name: String::new(),
            driver_name: String::new(),
            status: "non_windows".to_string(),
            transport: "unavailable_non_windows".to_string(),
            guidance: "Windows Print Spooler check requires running TOM Pharmacy ERP on Windows Desktop.".to_string(),
        })
    }
}

/// Send raw ESC/POS bytes to an installed Windows printer queue using `winspool.drv` (`RAW` datatype).
/// Zero extra Cargo crates required. Always closes handles safely via RAII guards.
pub fn send_raw_bytes_to_printer(
    printer_name: &str,
    job_name: &str,
    payload: &[u8],
    copies: u8,
) -> Result<PrintJobResult, String> {
    let valid_name = validate_printer_name(printer_name)?;
    if payload.is_empty() {
        return Err("Refusing to send empty print job.".to_string());
    }
    let safe_job = job_name
        .chars()
        .filter(|c| !c.is_control() && *c != '\0')
        .take(96)
        .collect::<String>();
    let safe_job = if safe_job.is_empty() {
        "TOM Pharmacy ERP Receipt".to_string()
    } else {
        safe_job
    };

    #[cfg(target_os = "windows")]
    {
        // Confirm target queue exists in Windows Spooler before attempting Raw transmission.
        let installed = list_installed_printers()?;
        let target = installed
            .into_iter()
            .find(|p| p.name.eq_ignore_ascii_case(&valid_name))
            .ok_or_else(|| {
                format!(
                    "Printer '{valid_name}' is not installed in Windows. Connect XP-851 and install its Windows driver."
                )
            })?;

        let written = winspool_raw::write_raw(&target.name, &safe_job, payload)?;
        Ok(PrintJobResult {
            ok: true,
            printer_name: target.name,
            bytes_written: written,
            copies_printed: copies.clamp(1, 5),
            transport: "winspool_raw_escpos".to_string(),
            message: format!("Sent {written} bytes to Windows spooler queue."),
        })
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = safe_job;
        let _ = copies;
        Err("Direct Windows Print Spooler RAW ESC/POS printing is only available on Windows Desktop.".to_string())
    }
}

#[cfg(target_os = "windows")]
mod winspool_raw {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DocInfo1W {
        p_doc_name: *const u16,
        p_output_file: *const u16,
        p_datatype: *const u16,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(
            p_printer_name: *const u16,
            ph_printer: *mut *mut c_void,
            p_default: *const c_void,
        ) -> i32;
        fn ClosePrinter(h_printer: *mut c_void) -> i32;
        fn StartDocPrinterW(
            h_printer: *mut c_void,
            level: u32,
            p_doc_info: *const DocInfo1W,
        ) -> u32;
        fn EndDocPrinter(h_printer: *mut c_void) -> i32;
        fn StartPagePrinter(h_printer: *mut c_void) -> i32;
        fn EndPagePrinter(h_printer: *mut c_void) -> i32;
        fn WritePrinter(
            h_printer: *mut c_void,
            p_buf: *const c_void,
            cb_buf: u32,
            pc_written: *mut u32,
        ) -> i32;
    }

    struct PrinterGuard(*mut c_void);
    impl Drop for PrinterGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    ClosePrinter(self.0);
                }
            }
        }
    }

    struct DocGuard(*mut c_void);
    impl Drop for DocGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    EndDocPrinter(self.0);
                }
            }
        }
    }

    struct PageGuard(*mut c_void);
    impl Drop for PageGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    EndPagePrinter(self.0);
                }
            }
        }
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn write_raw(printer_name: &str, doc_name: &str, data: &[u8]) -> Result<usize, String> {
        let wide_name = to_wide_null(printer_name);
        let wide_doc = to_wide_null(doc_name);
        let wide_type = to_wide_null("RAW");

        let mut handle: *mut c_void = ptr::null_mut();
        let opened = unsafe { OpenPrinterW(wide_name.as_ptr(), &mut handle, ptr::null()) };
        if opened == 0 || handle.is_null() {
            return Err(format!(
                "OpenPrinterW failed for '{printer_name}'. Ensure the printer driver is installed and online."
            ));
        }
        let _printer_guard = PrinterGuard(handle);

        let doc_info = DocInfo1W {
            p_doc_name: wide_doc.as_ptr(),
            p_output_file: ptr::null(),
            p_datatype: wide_type.as_ptr(),
        };
        let doc_id = unsafe { StartDocPrinterW(handle, 1, &doc_info) };
        if doc_id == 0 {
            return Err("StartDocPrinterW failed while opening RAW ESC/POS job.".to_string());
        }
        let _doc_guard = DocGuard(handle);

        if unsafe { StartPagePrinter(handle) } == 0 {
            return Err("StartPagePrinter failed for RAW ESC/POS job.".to_string());
        }
        let _page_guard = PageGuard(handle);

        // Write in 64 KB chunks to satisfy spooler/USB transfer buffers cleanly.
        let mut total_written = 0usize;
        for chunk in data.chunks(65_536) {
            let mut written: u32 = 0;
            let ok = unsafe {
                WritePrinter(
                    handle,
                    chunk.as_ptr() as *const c_void,
                    chunk.len() as u32,
                    &mut written,
                )
            };
            if ok == 0 {
                return Err(format!(
                    "WritePrinter failed after {total_written} bytes. Check USB cable, power, and paper status."
                ));
            }
            total_written += written as usize;
        }

        Ok(total_written)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_printer_names_safely() {
        assert_eq!(validate_printer_name("  XP-851  ").unwrap(), "XP-851");
        assert!(validate_printer_name("").is_err());
        assert!(validate_printer_name("XP-851\0evil").is_err());
        assert!(validate_printer_name("XP-851\nrm").is_err());
    }
}
