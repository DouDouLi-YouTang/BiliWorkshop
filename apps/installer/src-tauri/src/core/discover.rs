use crate::core::client::client_info_from_exe;
use crate::core::paths::env_home_dir;
use crate::core::process::run_powershell;
use crate::core::types::ClientInfo;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

fn scan_lnk_dir(dir: &Path, depth: i32, out: &mut Vec<PathBuf>) {
    if depth < 0 {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            scan_lnk_dir(&path, depth - 1, out);
        } else {
            let name = entry.file_name().to_string_lossy().to_string();
            let lower = name.to_lowercase();
            let has_brand = name.contains("哔哩") || lower.contains("bilibili");
            let excluded = name.contains("卸载") || lower.contains("uninstall");
            if lower.ends_with(".lnk") && has_brand && !excluded {
                out.push(path);
            }
        }
    }
}

fn shortcut_candidates() -> Vec<PathBuf> {
    let mut start_menus: Vec<PathBuf> = vec![PathBuf::from(r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs")];
    if let Some(appdata) = std::env::var_os("APPDATA") {
        if !appdata.is_empty() {
            start_menus.push(
                PathBuf::from(appdata)
                    .join("Microsoft")
                    .join("Windows")
                    .join("Start Menu")
                    .join("Programs"),
            );
        }
    }

    let names = ["哔哩哔哩.lnk", "bilibili.lnk"];
    let mut direct: Vec<PathBuf> = Vec::new();
    for menu in &start_menus {
        for name in names {
            direct.push(menu.join(name));
            direct.push(menu.join("哔哩哔哩").join(name));
        }
    }
    direct.push(PathBuf::from(r"C:\Users\Public\Desktop\哔哩哔哩.lnk"));
    let home = env_home_dir();
    direct.push(home.join("Desktop").join("哔哩哔哩.lnk"));
    direct.push(home.join("Desktop").join("bilibili.lnk"));

    let mut scanned: Vec<PathBuf> = Vec::new();
    for menu in &start_menus {
        scan_lnk_dir(menu, 2, &mut scanned);
    }
    direct.extend(scanned);

    let mut seen = std::collections::HashSet::new();
    direct
        .into_iter()
        .filter(|path| seen.insert(path.to_string_lossy().to_lowercase()))
        .collect()
}

fn target_of_shortcut(lnk_path: &Path) -> Option<String> {
    let escaped = lnk_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "(New-Object -ComObject WScript.Shell).CreateShortcut('{escaped}').TargetPath"
    );
    let value = run_powershell(&script)?;
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

pub fn discover_clients() -> Vec<ClientInfo> {
    let mut found: HashMap<String, ClientInfo> = HashMap::new();

    for lnk in shortcut_candidates() {
        if !lnk.is_file() {
            continue;
        }
        let Some(target) = target_of_shortcut(&lnk) else {
            continue;
        };
        if !target.to_lowercase().ends_with(".exe") {
            continue;
        }
        if let Some(info) = client_info_from_exe(Path::new(&target)) {
            found.insert(info.client_dir.to_lowercase(), info);
        }
    }

    let common_dirs = [r"C:\Program Files\bilibili", r"C:\Program Files (x86)\bilibili"];
    for dir in common_dirs {
        let exe = Path::new(dir).join("哔哩哔哩.exe");
        if let Some(info) = client_info_from_exe(&exe) {
            found.insert(info.client_dir.to_lowercase(), info);
        }
    }

    found.into_values().collect()
}
