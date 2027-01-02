pub mod auth;
pub mod commands;
pub mod db;
pub mod hardware;
pub mod licensing;

use db::DatabaseState;
use licensing::commands::ManagedLicenseService;
use licensing::service::LicenseService;
use licensing::windows_keystore::{resolve_license_dir, WindowsCngDpapiProvider};
use std::sync::Arc;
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
            if let Ok(conn) = state.conn.lock() {
                let _ = auth::ensure_initial_admin_in_conn(&conn, None);
            }
            app.manage(state);
            let license_dir = resolve_license_dir(&data_dir);
            let license_service = LicenseService::new(
                license_dir,
                Box::new(WindowsCngDpapiProvider::new()),
            );
            app.manage(ManagedLicenseService(Arc::new(license_service)));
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
            licensing::commands::license_get_status,
            licensing::commands::license_get_device_request,
            licensing::commands::license_activate_password,
            licensing::commands::license_activate_key,
            licensing::commands::license_import_revocation_list,
            licensing::commands::license_check_online_revocation,
            auth::auth_ensure_initial_admin,
            auth::auth_get_primary_status,
            auth::auth_login,
            auth::auth_complete_initial_setup,
            auth::auth_update_admin_credentials,
            auth::auth_wipe_all_data,
        ])
        .run(tauri::generate_context!())
        .expect("Error while running Pharmacy Chain ERP desktop shell");
}
