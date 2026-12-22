use crate::core::asar;
use crate::core::paths::client_user_data_dirs;
use crate::core::state::normalize_dir;
use crate::core::types::ClientInfo;
use std::fs;
use std::path::{Path, PathBuf};

const KNOWN_EXE_NAMES: [&str; 3] = ["哔哩哔哩.exe", "bilibili.exe", "Bilibili.exe"];

fn is_client_exe_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    let has_brand = name.contains("哔哩") || lower.contains("bilibili");
    let excluded = name.contains("卸载") || lower.contains("uninstall");
    has_brand && !excluded
}

pub fn find_client_exe(client_dir: &Path) -> Option<PathBuf> {
    for name in KNOWN_EXE_NAMES {
        let candidate = client_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    let entries = fs::read_dir(client_dir).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if entry.path().is_file() && name.to_lowercase().ends_with(".exe") && is_client_exe_name(&name) {
            return Some(entry.path());
        }
    }
    None
}

pub fn read_asar_version(asar_path: &Path) -> Option<String> {
    let bytes = asar::read_asar_file(asar_path, "package.json").ok()?;
    let parsed: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    parsed.get("version").and_then(|value| value.as_str()).map(|value| value.to_string())
}

pub fn read_effective_version() -> Option<String> {
    for dir in client_user_data_dirs() {
        let file = dir.join("resource").join(".version");
        if let Ok(value) = fs::read_to_string(&file) {
            let trimmed = value.trim().to_string();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}

pub fn client_info_from_exe(exe_path: &Path) -> Option<ClientInfo> {
    if !exe_path.is_file() {
        return None;
    }
    let file_name = exe_path.file_name()?.to_string_lossy().to_string();
    if !is_client_exe_name(&file_name) {
        return None;
    }
    let exe_norm = normalize_dir(exe_path);
    let exe_norm_path = PathBuf::from(&exe_norm);
    let client_dir = normalize_dir(exe_norm_path.parent()?);
    let asar_path = PathBuf::from(&client_dir).join("resources").join("app.asar");
    if !asar_path.is_file() {
        return None;
    }
    Some(ClientInfo {
        client_dir,
        exe_path: exe_norm,
        asar_path: asar_path.to_string_lossy().to_string(),
        base_version: read_asar_version(&asar_path),
        effective_version: read_effective_version(),
        exe_version: None,
    })
}

/// Accepts either the client install directory or the exe path.
pub fn resolve_client(input: &str) -> Result<ClientInfo, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("请先选择或填写哔哩哔哩客户端路径".to_string());
    }
    let mut resolved = PathBuf::from(trimmed);
    if !resolved.is_absolute() {
        if let Ok(cwd) = std::env::current_dir() {
            resolved = cwd.join(resolved);
        }
    }
    let exe_path = if resolved.is_file() {
        if resolved.to_string_lossy().to_lowercase().ends_with(".exe") {
            Some(resolved.clone())
        } else {
            None
        }
    } else if resolved.is_dir() {
        find_client_exe(&resolved)
    } else {
        None
    };

    let exe_path = exe_path.ok_or_else(|| format!("未找到哔哩哔哩客户端可执行文件：{}", resolved.display()))?;
    client_info_from_exe(&exe_path).ok_or_else(|| {
        format!(
            "不是有效的哔哩哔哩客户端目录（缺少 resources/app.asar）：{}",
            exe_path.parent().map(|p| p.display().to_string()).unwrap_or_default()
        )
    })
}
