pub mod core;

use crate::core::discover::discover_clients;
use crate::core::launch::launch_with_inspector;
use crate::core::logger::{LogSink, Logger};
use crate::core::patch::{
    get_status, patch_client, refresh_runtime as refresh_runtime_core, restore_client,
};
use crate::core::paths::{app_data_dir, ensure_runtime_dirs, logs_dir};
use crate::core::types::{ClientActionResult, ClientInfo, ClientStatusResult, LogEvent};
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tauri_plugin_dialog::DialogExt;

fn logger_for(app: &AppHandle) -> Logger {
    let handle = app.clone();
    let sink: LogSink = Arc::new(move |event: LogEvent| {
        let _ = handle.emit("installer:log", &event);
    });
    Logger::new(Some(sink))
}

#[tauri::command]
fn auto_detect() -> Vec<ClientInfo> {
    discover_clients()
}

#[tauri::command]
fn browse_client(app: AppHandle) -> Option<String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("哔哩哔哩客户端", &["exe"])
        .blocking_pick_file();
    picked
        .and_then(|file| file.into_path().ok())
        .map(|path| path.to_string_lossy().to_string())
}

#[tauri::command]
async fn status(app: AppHandle, client_path: String) -> Result<ClientStatusResult, String> {
    let logger = logger_for(&app);
    tauri::async_runtime::spawn_blocking(move || get_status(&client_path, &logger))
        .await
        .map_err(|error| format!("任务执行失败：{error}"))?
}

#[tauri::command]
async fn patch(app: AppHandle, client_path: String) -> ClientActionResult {
    let logger = logger_for(&app);
    match tauri::async_runtime::spawn_blocking(move || patch_client(&client_path, &logger)).await {
        Ok(result) => result,
        Err(error) => ClientActionResult {
            ok: false,
            status: None,
            message: format!("任务执行失败：{error}"),
        },
    }
}

#[tauri::command]
async fn restore(app: AppHandle, client_path: String) -> ClientActionResult {
    let logger = logger_for(&app);
    match tauri::async_runtime::spawn_blocking(move || restore_client(&client_path, &logger)).await {
        Ok(result) => result,
        Err(error) => ClientActionResult {
            ok: false,
            status: None,
            message: format!("任务执行失败：{error}"),
        },
    }
}

#[tauri::command]
async fn refresh_runtime(app: AppHandle, client_path: String) -> ClientActionResult {
    let logger = logger_for(&app);
    match tauri::async_runtime::spawn_blocking(move || refresh_runtime_core(&client_path, &logger)).await {
        Ok(result) => result,
        Err(error) => ClientActionResult {
            ok: false,
            status: None,
            message: format!("任务执行失败：{error}"),
        },
    }
}

#[tauri::command]
async fn launch_a(app: AppHandle, client_path: String) -> ClientActionResult {
    let logger = logger_for(&app);
    match tauri::async_runtime::spawn_blocking(move || launch_with_inspector(&client_path, &logger)).await {
        Ok(result) => result,
        Err(error) => ClientActionResult {
            ok: false,
            status: None,
            message: format!("任务执行失败：{error}"),
        },
    }
}

fn open_dir(dir: std::path::PathBuf) -> Result<(), String> {
    ensure_runtime_dirs()?;
    Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("打开目录失败：{error}"))
}

#[tauri::command]
fn open_data_dir() -> Result<(), String> {
    open_dir(app_data_dir())
}

#[tauri::command]
fn open_logs() -> Result<(), String> {
    open_dir(logs_dir())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            auto_detect,
            browse_client,
            status,
            patch,
            restore,
            refresh_runtime,
            launch_a,
            open_data_dir,
            open_logs
        ])
        .run(tauri::generate_context!())
        .expect("error while running BiliWorkshop installer");
}
