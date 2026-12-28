use super::barcode_input_service::{get_barcode_capabilities, BarcodeInputCapabilities};
use super::escpos_encoder::{
    decode_base64_strict, encode_raster_receipt_job, EscPosEncoder, TextAlign,
};
use super::printer_service::{
    check_printer_connection, get_hardware_capabilities, list_installed_printers,
    send_raw_bytes_to_printer,
};
use super::{
    CutMode, HardwareCapabilities, PrintDensity, PrintJobResult, PrintRasterRequest,
    PrinterConnectionCheck, PrinterInfo,
};

#[tauri::command]
pub fn hardware_get_capabilities() -> HardwareCapabilities {
    get_hardware_capabilities()
}

#[tauri::command]
pub fn hardware_get_barcode_capabilities() -> BarcodeInputCapabilities {
    get_barcode_capabilities()
}

#[tauri::command]
pub fn list_windows_printers_detailed() -> Result<Vec<PrinterInfo>, String> {
    list_installed_printers()
}

#[tauri::command]
pub fn test_printer_connection(printer_name: String) -> Result<PrinterConnectionCheck, String> {
    check_printer_connection(&printer_name)
}

#[tauri::command]
pub fn print_receipt_raster(request: PrintRasterRequest) -> Result<PrintJobResult, String> {
    let raw_bitmap = decode_base64_strict(&request.raster_b64)?;
    let job_bytes = encode_raster_receipt_job(
        request.width_bytes,
        request.height_px,
        &raw_bitmap,
        request.copies,
        request.density,
        request.cut_mode,
        request.feed_lines_before_cut,
        request.open_cash_drawer,
        request.native_qr_payload.as_deref(),
    )?;
    let job_name = request
        .job_name
        .unwrap_or_else(|| "TOM Pharmacy ERP Receipt".to_string());
    send_raw_bytes_to_printer(&request.printer_name, &job_name, &job_bytes, request.copies)
}

#[tauri::command]
pub fn print_escpos_test_slip(
    printer_name: String,
    density: Option<PrintDensity>,
    cut_mode: Option<CutMode>,
) -> Result<PrintJobResult, String> {
    let mut enc = EscPosEncoder::new();
    enc.init()
        .apply_density(density.unwrap_or_default())
        .align(TextAlign::Center)
        .bold(true)
        .font_size(2, 2)
        .text_line("TOM Pharmacy ERP")
        .font_size(1, 1)
        .bold(false)
        .text_line("--------------------------------")
        .text_line("ESC/POS RAW Spooler Test Slip")
        .text_line("Paper Width: 80mm / Xprinter")
        .text_line("--------------------------------")
        .qr_code("TOM-TEST:OK", 5)?
        .feed_lines(1)
        .text_line("TOM Business Development")
        .text_line("Tel: 0121133424")
        .feed_lines(4)
        .cut(cut_mode.unwrap_or_default());

    let payload = enc.build();
    send_raw_bytes_to_printer(&printer_name, "TOM Pharmacy ERP Test Slip", &payload, 1)
}
