use crate::core::paths::{ensure_runtime_dirs, state_path};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientState {
    pub client_dir: String,
    pub exe_path: String,
    pub asar_path: String,
    pub original_hash: String,
    pub patched_hash: String,
    pub backup_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effective_version: Option<String>,
    pub bootstrap_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_version: Option<String>,
    pub installed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateFile {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub clients: HashMap<String, ClientState>,
}

fn default_version() -> u32 {
    1
}

fn empty_state() -> StateFile {
    StateFile {
        version: 1,
        clients: HashMap::new(),
    }
}

pub fn state_key(client_dir: &str) -> String {
    client_dir.replace('/', "\\").to_lowercase()
}

pub fn load_state() -> StateFile {
    let raw = match fs::read_to_string(state_path()) {
        Ok(value) => value,
        Err(_) => return empty_state(),
    };
    match serde_json::from_str::<StateFile>(&raw) {
        Ok(parsed) if parsed.version == 1 => parsed,
        _ => empty_state(),
    }
}

pub fn save_state(state: &StateFile) -> Result<(), String> {
    ensure_runtime_dirs()?;
    let json = serde_json::to_string_pretty(state).map_err(|error| error.to_string())?;
    let path = state_path();
    let temp = path.with_extension("json.tmp");
    if let Err(error) = fs::write(&temp, &json) {
        let _ = fs::remove_file(&temp);
        return Err(format!("写入状态文件失败：{error}"));
    }
    // On Windows, Rust's `fs::rename` calls MoveFileExW with MOVEFILE_REPLACE_EXISTING,
    // so this replaces the existing state.json instead of failing when the target exists.
    // EFS-encrypted or cloud-synced folders can still reject rename-over-existing with
    // EXDEV/EPERM; fall back to writing the target directly in that case.
    if fs::rename(&temp, &path).is_err() {
        if let Err(error) = fs::write(&path, &json) {
            let _ = fs::remove_file(&temp);
            return Err(format!("写入状态文件失败：{error}"));
        }
        let _ = fs::remove_file(&temp);
    }
    Ok(())
}

pub fn get_client_state(client_dir: &str) -> Option<ClientState> {
    load_state().clients.remove(&state_key(client_dir))
}

pub fn set_client_state(entry: ClientState) -> Result<(), String> {
    let mut state = load_state();
    state.clients.insert(state_key(&entry.client_dir), entry);
    save_state(&state)
}

pub fn remove_client_state(client_dir: &str) -> Result<(), String> {
    let mut state = load_state();
    state.clients.remove(&state_key(client_dir));
    save_state(&state)
}

/// Normalizes a directory path for display and state keys.
pub fn normalize_dir(path: &Path) -> String {
    let raw = match fs::canonicalize(path) {
        Ok(canonical) => {
            let text = canonical.to_string_lossy().to_string();
            text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
        }
        Err(_) => path.to_string_lossy().to_string(),
    };
    raw.trim_end_matches(['\\', '/']).to_string()
}
