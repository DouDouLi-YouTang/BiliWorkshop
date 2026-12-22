use std::env;
use std::path::PathBuf;

pub const APP_NAME: &str = "BiliWorkshop";

pub fn env_home_dir() -> PathBuf {
    env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn home_dir() -> PathBuf {
    env_home_dir()
}

pub fn app_data_dir() -> PathBuf {
    match env::var_os("APPDATA") {
        Some(value) if !value.is_empty() => PathBuf::from(value).join(APP_NAME),
        _ => home_dir().join(".biliworkshop"),
    }
}

pub fn logs_dir() -> PathBuf {
    app_data_dir().join("logs")
}

pub fn backup_dir() -> PathBuf {
    app_data_dir().join("backup")
}

pub fn cache_dir() -> PathBuf {
    app_data_dir().join("cache")
}

pub fn host_dir() -> PathBuf {
    app_data_dir().join("host")
}

pub fn preload_dir() -> PathBuf {
    app_data_dir().join("preload")
}

pub fn state_path() -> PathBuf {
    app_data_dir().join("state.json")
}

pub fn ensure_dir(dir: &PathBuf) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|error| format!("创建目录失败 {}：{error}", dir.display()))
}

pub fn ensure_runtime_dirs() -> Result<(), String> {
    for dir in [
        app_data_dir(),
        logs_dir(),
        backup_dir(),
        cache_dir(),
        host_dir(),
        preload_dir(),
    ] {
        ensure_dir(&dir)?;
    }
    Ok(())
}

/// Potential Bilibili client user-data directories (effective version lives there).
pub fn client_user_data_dirs() -> Vec<PathBuf> {
    match env::var_os("APPDATA") {
        Some(value) if !value.is_empty() => {
            let base = PathBuf::from(value);
            vec![base.join("bilibili"), base.join("BiliBili")]
        }
        _ => Vec::new(),
    }
}
