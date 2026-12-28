pub mod commands;
pub mod db;
pub mod hardware;

use db::DatabaseState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve application data directory");
            let state = DatabaseState::open_and_migrate(&data_dir)
                .expect("Failed to initialize local SQLite database");
            app.manage(state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if let Some(db) = window.try_state::<DatabaseState>() {
                    let _ = db.checkpoint_wal();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
            commands::db_health_check,
            commands::settings_get,
            commands::settings_set,
            commands::audit_append,
            commands::db_backup_snapshot,
            commands::list_windows_printers,
            commands::get_app_info,
            hardware::printer_commands::hardware_get_capabilities,
            hardware::printer_commands::hardware_get_barcode_capabilities,
            hardware::printer_commands::list_windows_printers_detailed,
            hardware::printer_commands::test_printer_connection,
            hardware::printer_commands::print_receipt_raster,
            hardware::printer_commands::print_escpos_test_slip,
        ])
        .run(tauri::generate_context!())
        .expect("Error while running Pharmacy Chain ERP desktop shell");
}
