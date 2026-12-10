mod infer;
mod models;
mod net;
mod provider;

use std::path::PathBuf;
use tauri::ipc::Response;
use tauri_plugin_opener::OpenerExt;

fn launch_file() -> Option<PathBuf> {
    std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .filter(|p| p.is_file())
}

#[tauri::command]
fn launch_path() -> Option<String> {
    launch_file().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn launch_bytes() -> Result<Response, String> {
    let path = launch_file().ok_or("No file was opened with Apix.")?;
    std::fs::read(path)
        .map(Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn report_problem(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("https://github.com/terminalis/apix/issues", None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(infer::Sessions::default())
        .setup(|app| {
            tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .enable_clipboard_access()
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            provider::ai_key_set,
            provider::ai_key_clear,
            provider::ai_key_present,
            provider::ai_edit,
            models::models_status,
            models::model_download,
            models::model_remove,
            infer::segment,
            infer::upscale,
            net::fetch_url,
            launch_path,
            launch_bytes,
            report_problem,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
