use crate::core::logger::Logger;
use crate::core::paths::{ensure_runtime_dirs, host_dir, preload_dir};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::fs;
use std::path::Path;

// Unified release version: Cargo.toml version is kept in sync with the root
// package.json by scripts/set-version.mjs (checked by scripts/check-versions.mjs).
pub const BOOTSTRAP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const BOOTSTRAP_MARKER: &str = "BILWORKSHOP_BOOTSTRAP";

const HOST_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/host/dist/index.js"));
const BOOTSTRAP_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/host/dist/bootstrap.js"));
const PRELOAD_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/preload/dist/index.js"));
const UI_RUNTIME_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/preload/dist/ui-runtime.js"));

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeVersionFile {
    version: String,
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

pub fn build_prepend_snippet() -> String {
    format!(
        ";/* {marker} {version} */;(function(){{try{{var path=require('path');var base=path.join(process.env.APPDATA||require('os').homedir(),'BiliWorkshop');require(path.join(base,'host','bootstrap.js'));}}catch(e){{try{{var fs=require('fs');var path2=require('path');var base2=path2.join(process.env.APPDATA||require('os').homedir(),'BiliWorkshop');fs.mkdirSync(path2.join(base2,'logs'),{{recursive:true}});fs.appendFileSync(path2.join(base2,'logs','bootstrap-error.log'),String(e&&e.stack||e)+'\\n');}}catch(_){{}}}}}})();\n",
        marker = BOOTSTRAP_MARKER,
        version = BOOTSTRAP_VERSION
    )
}

pub fn bootstrap_source() -> String {
    BOOTSTRAP_BUNDLE.to_string()
}

fn parse_comparable_version(raw: &str) -> Option<(Vec<u64>, Vec<String>)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V', '=', ' ']);
    if trimmed.is_empty() {
        return None;
    }
    let no_build = trimmed.split('+').next().unwrap_or("");
    let (core_part, pre_part) = match no_build.split_once('-') {
        Some((core, pre)) => (core, pre),
        None => (no_build, ""),
    };
    let mut core = Vec::new();
    for part in core_part.split('.') {
        if part.is_empty() || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        core.push(part.parse::<u64>().ok()?);
    }
    while core.len() < 3 {
        core.push(0);
    }
    core.truncate(3);
    let pre = if pre_part.is_empty() {
        Vec::new()
    } else {
        pre_part.split('.').map(|item| item.to_string()).collect()
    };
    Some((core, pre))
}

/// Semver-like version comparison matching `packages/host/src/store-index.ts`.
pub fn compare_versions(a: &str, b: &str) -> Option<Ordering> {
    let (left_core, left_pre) = parse_comparable_version(a)?;
    let (right_core, right_pre) = parse_comparable_version(b)?;
    for idx in 0..3 {
        match left_core[idx].cmp(&right_core[idx]) {
            Ordering::Equal => {}
            other => return Some(other),
        }
    }
    match (left_pre.is_empty(), right_pre.is_empty()) {
        (true, true) => return Some(Ordering::Equal),
        (true, false) => return Some(Ordering::Greater),
        (false, true) => return Some(Ordering::Less),
        (false, false) => {}
    }
    let len = left_pre.len().max(right_pre.len());
    for idx in 0..len {
        let l = left_pre.get(idx);
        let r = right_pre.get(idx);
        match (l, r) {
            (None, Some(_)) => return Some(Ordering::Less),
            (Some(_), None) => return Some(Ordering::Greater),
            (Some(l_val), Some(r_val)) => {
                let l_num = !l_val.is_empty() && l_val.chars().all(|c| c.is_ascii_digit());
                let r_num = !r_val.is_empty() && r_val.chars().all(|c| c.is_ascii_digit());
                match (l_num, r_num) {
                    (true, true) => {
                        let ln = l_val.parse::<u64>().ok()?;
                        let rn = r_val.parse::<u64>().ok()?;
                        if ln != rn {
                            return Some(ln.cmp(&rn));
                        }
                    }
                    (true, false) => return Some(Ordering::Less),
                    (false, true) => return Some(Ordering::Greater),
                    (false, false) => {
                        if l_val != r_val {
                            return Some(l_val.cmp(r_val));
                        }
                    }
                }
            }
            (None, None) => break,
        }
    }
    Some(Ordering::Equal)
}

fn is_non_empty_file(path: &Path) -> bool {
    fs::metadata(path)
        .map(|meta| meta.is_file() && meta.len() > 0)
        .unwrap_or(false)
}

pub fn has_complete_runtime_files() -> bool {
    is_non_empty_file(&host_dir().join("host.js"))
        && is_non_empty_file(&host_dir().join("bootstrap.js"))
        && is_non_empty_file(&preload_dir().join("preload.js"))
        && is_non_empty_file(&preload_dir().join("ui-runtime.js"))
}

pub fn read_on_disk_runtime_version() -> Option<String> {
    let raw = fs::read_to_string(host_dir().join("runtime.json")).ok()?;
    let parsed: RuntimeVersionFile = serde_json::from_str(&raw).ok()?;
    let version = parsed.version.trim().to_string();
    if version.is_empty() {
        None
    } else {
        Some(version)
    }
}

/// Returns `Some(version)` when an existing on-disk runtime is complete and strictly
/// newer than the version embedded in this installer, preventing accidental downgrade.
pub fn newer_installed_runtime(state_runtime_version: Option<&str>) -> Option<String> {
    if !has_complete_runtime_files() {
        return None;
    }
    let disk_ver = read_on_disk_runtime_version();
    let candidates = [disk_ver.as_deref(), state_runtime_version];
    let mut best: Option<String> = None;
    for candidate in candidates.into_iter().flatten() {
        let trimmed = candidate.trim();
        if trimmed.is_empty() {
            continue;
        }
        if compare_versions(trimmed, BOOTSTRAP_VERSION) == Some(Ordering::Greater) {
            let replace = match &best {
                Some(current) => compare_versions(trimmed, current) == Some(Ordering::Greater),
                None => true,
            };
            if replace {
                best = Some(trimmed.to_string());
            }
        }
    }
    best
}

pub fn write_runtime_files(logger: &Logger) -> Result<(), String> {
    ensure_runtime_dirs()?;
    fs::write(host_dir().join("host.js"), HOST_BUNDLE)
        .map_err(|error| format!("写入 host.js 失败：{error}"))?;
    fs::write(host_dir().join("bootstrap.js"), bootstrap_source())
        .map_err(|error| format!("写入 bootstrap.js 失败：{error}"))?;
    fs::write(preload_dir().join("preload.js"), PRELOAD_BUNDLE)
        .map_err(|error| format!("写入 preload.js 失败：{error}"))?;
    fs::write(preload_dir().join("ui-runtime.js"), UI_RUNTIME_BUNDLE)
        .map_err(|error| format!("写入 ui-runtime.js 失败：{error}"))?;
    let runtime_meta = RuntimeVersionFile {
        version: BOOTSTRAP_VERSION.to_string(),
        source: Some("installer".to_string()),
        updated_at: Some(Utc::now().to_rfc3339()),
    };
    if let Ok(json) = serde_json::to_string_pretty(&runtime_meta) {
        let _ = fs::write(host_dir().join("runtime.json"), json);
    }
    logger.info(format!(
        "runtime files written (bootstrap {}, host/preload/ui-runtime embedded)",
        BOOTSTRAP_VERSION
    ));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::compare_versions;
    use std::cmp::Ordering;

    #[test]
    fn compares_semver_versions_correctly() {
        assert_eq!(compare_versions("0.2.0", "0.2.0"), Some(Ordering::Equal));
        assert_eq!(compare_versions("0.3.0", "0.2.0"), Some(Ordering::Greater));
        assert_eq!(compare_versions("0.10.0", "0.2.0"), Some(Ordering::Greater));
        assert_eq!(compare_versions("0.2.0-rc.1", "0.2.0"), Some(Ordering::Less));
        assert_eq!(
            compare_versions("0.2.0-beta.2", "0.2.0-beta.1"),
            Some(Ordering::Greater)
        );
        assert_eq!(compare_versions("invalid", "0.2.0"), None);
    }
}
