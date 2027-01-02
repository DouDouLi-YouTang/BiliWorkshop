use crate::core::asar::{self, append_suffix};
use crate::core::bootstrap::{
    build_prepend_snippet, newer_installed_runtime, write_runtime_files, BOOTSTRAP_MARKER,
    BOOTSTRAP_VERSION,
};
use crate::core::client::resolve_client;
use crate::core::hash::sha256_file;
use crate::core::logger::{now_iso, Logger};
use crate::core::paths::{backup_dir, cache_dir, ensure_dir, ensure_runtime_dirs};
use crate::core::process::{is_exe_running, read_exe_version};
use crate::core::state::{
    get_client_state, remove_client_state, set_client_state, ClientState,
};
use crate::core::types::{
    ClientActionResult, ClientInfo, ClientStatus, ClientStatusResult,
};
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};

fn short_hash(hash: &str) -> &str {
    &hash[..hash.len().min(12)]
}

fn format_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / 1024.0 / 1024.0)
    }
}

fn read_index_entry(asar_path: &Path) -> Result<String, String> {
    let bytes = asar::read_asar_file(asar_path, "index.js")?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

pub fn is_patched(asar_path: &Path) -> bool {
    read_index_entry(asar_path)
        .map(|content| content.contains(BOOTSTRAP_MARKER))
        .unwrap_or(false)
}

fn determine_status(
    patched: bool,
    current_hash: &str,
    entry: Option<&ClientState>,
) -> (ClientStatus, &'static str) {
    if patched {
        if let Some(entry) = entry {
            if entry.patched_hash == current_hash {
                return (ClientStatus::Patched, "补丁已安装");
            }
        }
        return (ClientStatus::Unknown, "检测到补丁，但安装记录不匹配");
    }
    let Some(entry) = entry else {
        return (ClientStatus::NotInstalled, "未安装补丁");
    };
    if current_hash != entry.original_hash {
        return (ClientStatus::NeedsRepair, "客户端 app.asar 已更新，需要重新安装补丁");
    }
    (ClientStatus::NotInstalled, "未安装补丁（已恢复原始版本）")
}

fn build_status(
    client: &ClientInfo,
    running: bool,
    current_hash: &str,
    patched: bool,
    entry: Option<&ClientState>,
) -> ClientStatusResult {
    let (status, base_message) = determine_status(patched, current_hash, entry);
    let mut message = base_message.to_string();
    if running {
        message.push_str("；客户端正在运行，请先退出");
    }
    let mut client = client.clone();
    client.exe_version = read_exe_version(&client.exe_path);
    ClientStatusResult {
        client,
        status,
        running,
        current_hash: current_hash.to_string(),
        original_hash: entry.map(|value| value.original_hash.clone()),
        patched_hash: entry.map(|value| value.patched_hash.clone()),
        backup_path: entry.map(|value| value.backup_path.clone()),
        installed_at: entry.map(|value| value.installed_at.clone()),
        runtime_version: entry.and_then(|value| value.runtime_version.clone()),
        embedded_version: BOOTSTRAP_VERSION.to_string(),
        message,
    }
}

pub fn get_status(input: &str, _logger: &Logger) -> Result<ClientStatusResult, String> {
    let client = resolve_client(input)?;
    let exe_running = is_exe_running(&client.exe_path);
    let asar_path = PathBuf::from(&client.asar_path);
    let current_hash = sha256_file(&asar_path)?;
    let patched = is_patched(&asar_path);
    let entry = get_client_state(&client.client_dir);
    Ok(build_status(&client, exe_running, &current_hash, patched, entry.as_ref()))
}

fn safe_status(input: &str, logger: &Logger) -> Option<ClientStatusResult> {
    match get_status(input, logger) {
        Ok(status) => Some(status),
        Err(error) => {
            logger.warn(format!("读取状态失败：{error}"));
            None
        }
    }
}

fn fail_action(client_dir: &str, logger: &Logger, message: impl Into<String>) -> ClientActionResult {
    ClientActionResult {
        ok: false,
        status: safe_status(client_dir, logger),
        message: message.into(),
    }
}

fn install_runtime_files(logger: &Logger) -> Result<(), String> {
    ensure_runtime_dirs().and_then(|_| write_runtime_files(logger))
}

fn mark_runtime_current(entry: &mut ClientState, preserved_runtime: Option<&str>) {
    entry.bootstrap_version = BOOTSTRAP_VERSION.to_string();
    entry.runtime_version = Some(
        preserved_runtime
            .map(|value| value.to_string())
            .unwrap_or_else(|| BOOTSTRAP_VERSION.to_string()),
    );
}

/// Failure result for callers that already hold the status inputs, avoiding a re-hash.
fn fail_with_status(
    client: &ClientInfo,
    current_hash: &str,
    patched: bool,
    entry: &ClientState,
    message: impl Into<String>,
) -> ClientActionResult {
    ClientActionResult {
        ok: false,
        status: Some(build_status(client, false, current_hash, patched, Some(entry))),
        message: message.into(),
    }
}

fn ensure_backup(asar_path: &Path, hash: &str, logger: &Logger) -> Result<PathBuf, String> {
    ensure_dir(&backup_dir())?;
    let backup_path = backup_dir().join(format!("app.asar.{}.bak", short_hash(hash)));
    if backup_path.exists() {
        let existing_hash = sha256_file(&backup_path).unwrap_or_default();
        if existing_hash == hash {
            logger.info(format!("复用已有备份：{}", backup_path.display()));
            return Ok(backup_path);
        }
        logger.warn("已有备份哈希不匹配，重新生成备份");
        let _ = fs::remove_file(&backup_path);
    }

    let size = fs::metadata(asar_path).map(|meta| meta.len()).unwrap_or(0);
    logger.info(format!(
        "备份 app.asar（{}）到 {}",
        format_bytes(size),
        backup_path.display()
    ));
    let tmp = append_suffix(&backup_path, ".tmp");
    let _ = fs::remove_file(&tmp);
    fs::copy(asar_path, &backup_path).map_err(|error| format!("备份 app.asar 失败：{error}"))?;
    let copied_hash = sha256_file(&backup_path)?;
    if copied_hash != hash {
        let _ = fs::remove_file(&backup_path);
        return Err("备份哈希校验失败，已中止".to_string());
    }
    Ok(backup_path)
}

fn replace_file(target: &Path, replacement: &Path, logger: &Logger) -> Result<(), String> {
    let old = append_suffix(target, ".biliworkshop.old");
    let incoming = append_suffix(target, ".biliworkshop.incoming");
    // Copy into the target directory first: %APPDATA% and the client install dir
    // may live on different volumes, where rename() fails with EXDEV.
    let _ = fs::remove_file(&incoming);
    fs::copy(replacement, &incoming).map_err(|error| format!("复制新 app.asar 失败：{error}"))?;
    let _ = fs::remove_file(&old);
    fs::rename(target, &old).map_err(|error| format!("备份旧 app.asar 失败：{error}"))?;
    match fs::rename(&incoming, target) {
        Ok(_) => {
            if let Err(error) = fs::remove_file(&old) {
                logger.warn(format!(
                    "旧 app.asar 暂时无法删除，可稍后手动清理：{}（{error}）",
                    old.display()
                ));
            }
        }
        Err(error) => {
            let _ = fs::remove_file(&incoming);
            if !target.exists() {
                let _ = fs::rename(&old, target);
            }
            return Err(format!("替换 app.asar 失败：{error}"));
        }
    }
    logger.info("app.asar 已替换");
    Ok(())
}

pub fn patch_client(input: &str, logger: &Logger) -> ClientActionResult {
    let client: ClientInfo = match resolve_client(input) {
        Ok(client) => client,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: None,
                message: error,
            }
        }
    };

    logger.info(format!("目标客户端：{}", client.client_dir));
    logger.info(format!(
        "安装基座版本：{}；有效版本：{}",
        client.base_version.as_deref().unwrap_or("未知"),
        client.effective_version.as_deref().unwrap_or("未知")
    ));

    if is_exe_running(&client.exe_path) {
        return fail_action(&client.client_dir, logger, "客户端正在运行，请先完全退出后再安装");
    }

    let asar_path = PathBuf::from(&client.asar_path);
    let current_hash = match sha256_file(&asar_path) {
        Ok(hash) => hash,
        Err(error) => {
            logger.error(format!("读取 app.asar 失败：{error}"));
            return fail_action(&client.client_dir, logger, format!("读取 app.asar 失败：{error}"));
        }
    };
    let patched = is_patched(&asar_path);
    let entry = get_client_state(&client.client_dir);

    let preserved_runtime =
        newer_installed_runtime(entry.as_ref().and_then(|item| item.runtime_version.as_deref()));
    if let Some(newer_ver) = &preserved_runtime {
        logger.info(format!(
            "检测到本机运行时 v{newer_ver} 高于安装器内置 v{BOOTSTRAP_VERSION}，保留现有运行时文件"
        ));
    } else if let Err(error) = install_runtime_files(logger) {
        logger.error(format!("写入运行时文件失败：{error}"));
        return fail_action(&client.client_dir, logger, format!("写入运行时文件失败：{error}"));
    }

    if patched {
        if let Some(existing) = &entry {
            if existing.patched_hash == current_hash {
                // Runtime files were refreshed (or preserved if newer) above.
                let target_runtime = preserved_runtime
                    .as_deref()
                    .unwrap_or(BOOTSTRAP_VERSION);
                if existing.runtime_version.as_deref() != Some(target_runtime)
                    || existing.bootstrap_version != BOOTSTRAP_VERSION
                {
                    let mut updated = existing.clone();
                    mark_runtime_current(&mut updated, preserved_runtime.as_deref());
                    if let Err(error) = set_client_state(updated) {
                        logger.warn(format!("更新安装记录失败：{error}"));
                    }
                }
                logger.info("补丁已经安装，无需重复操作");
                return ClientActionResult {
                    ok: true,
                    status: safe_status(&client.client_dir, logger),
                    message: "补丁已经安装".to_string(),
                };
            }
        }
        return ClientActionResult {
            ok: false,
            status: safe_status(&client.client_dir, logger),
            message: "检测到已有补丁，但缺少匹配的安装记录。请先恢复原版，或在原始客户端上重新安装。".to_string(),
        };
    }

    if let Some(entry) = &entry {
        if current_hash != entry.original_hash {
            logger.warn("客户端 app.asar 与上次记录不同，将把当前文件作为新的原始版本备份");
        }
    }

    let work = cache_dir().join(format!("patch-{}", Utc::now().timestamp_millis()));
    let extract_dir = work.join("extract");
    let source_bin = work.join("source.bin");
    let patched_bin = work.join("patched.bin");
    let mut replaced = false;
    let mut backup_path: Option<PathBuf> = None;

    let outcome: Result<String, String> = (|| {
        logger.info("备份原始 app.asar…");
        let backup = ensure_backup(&asar_path, &current_hash, logger)?;
        backup_path = Some(backup.clone());

        ensure_dir(&work)?;
        let original_index = read_index_entry(&asar_path)?;
        if original_index.contains(BOOTSTRAP_MARKER) {
            return Err("index.js 已经包含补丁，已中止".to_string());
        }
        let mut new_index = build_prepend_snippet().into_bytes();
        new_index.extend_from_slice(original_index.as_bytes());

        logger.info("重打包 app.asar…");
        if asar::has_special_nodes(&asar_path)? {
            // Fallback for rare archives with unpacked files or symbolic links.
            logger.info("复制 app.asar 到临时工作区…");
            fs::copy(&asar_path, &source_bin).map_err(|error| format!("复制 app.asar 失败：{error}"))?;
            logger.info("解包 app.asar…");
            asar::extract_all(&source_bin, &extract_dir)?;
            let index_path = extract_dir.join("index.js");
            if !index_path.is_file() {
                return Err("app.asar 中缺少 index.js，无法安装".to_string());
            }
            fs::write(&index_path, &new_index).map_err(|error| format!("写入 index.js 失败：{error}"))?;
            asar::pack_asar(&extract_dir, &patched_bin)?;
        } else {
            asar::create_patched_asar(&asar_path, &patched_bin, "index.js", &new_index)?;
        }

        let patched_index = String::from_utf8_lossy(&asar::read_asar_file(&patched_bin, "index.js")?).to_string();
        if !patched_index.contains(BOOTSTRAP_MARKER) {
            return Err("补丁校验失败：新 app.asar 中未找到 bootstrap".to_string());
        }
        if asar::read_asar_file(&patched_bin, ".appkey").is_ok() {
            logger.info(".appkey 已保留");
        } else {
            logger.warn("新 app.asar 中未找到 .appkey，请检查原客户端结构");
        }

        let patched_hash = sha256_file(&patched_bin)?;
        let size = fs::metadata(&patched_bin).map(|meta| meta.len()).unwrap_or(0);
        logger.info(format!("替换 app.asar（{}）…", format_bytes(size)));
        replace_file(&asar_path, &patched_bin, logger)?;
        replaced = true;

        let state = ClientState {
            client_dir: client.client_dir.clone(),
            exe_path: client.exe_path.clone(),
            asar_path: client.asar_path.clone(),
            original_hash: current_hash.clone(),
            patched_hash,
            backup_path: backup.to_string_lossy().to_string(),
            base_version: client.base_version.clone(),
            effective_version: client.effective_version.clone(),
            bootstrap_version: BOOTSTRAP_VERSION.to_string(),
            runtime_version: Some(
                preserved_runtime
                    .clone()
                    .unwrap_or_else(|| BOOTSTRAP_VERSION.to_string()),
            ),
            installed_at: now_iso(),
        };
        set_client_state(state)?;
        logger.info("补丁安装成功");
        Ok("补丁安装成功，正常启动客户端即可加载插件".to_string())
    })();

    let result = match outcome {
        Ok(message) => ClientActionResult {
            ok: true,
            status: safe_status(&client.client_dir, logger),
            message,
        },
        Err(error) => {
            logger.error(format!("安装失败：{error}"));
            if replaced {
                if let Some(backup) = &backup_path {
                    let rollback = cache_dir().join(format!("rollback-{}.asar", Utc::now().timestamp_millis()));
                    let rollback_result = fs::copy(backup, &rollback)
                        .map_err(|err| err.to_string())
                        .and_then(|_| replace_file(&asar_path, &rollback, logger))
                        .and_then(|_| remove_client_state(&client.client_dir));
                    let _ = fs::remove_file(&rollback);
                    match rollback_result {
                        Ok(_) => logger.warn("已回滚到安装前的 app.asar"),
                        Err(rollback_error) => logger.error(format!("回滚失败：{rollback_error}")),
                    }
                }
            }
            ClientActionResult {
                ok: false,
                status: safe_status(&client.client_dir, logger),
                message: format!("安装失败：{error}"),
            }
        }
    };

    let _ = fs::remove_dir_all(&work);
    result
}

pub fn restore_client(input: &str, logger: &Logger) -> ClientActionResult {
    let client: ClientInfo = match resolve_client(input) {
        Ok(client) => client,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: None,
                message: error,
            }
        }
    };

    logger.info(format!("目标客户端：{}", client.client_dir));
    if is_exe_running(&client.exe_path) {
        return ClientActionResult {
            ok: false,
            status: safe_status(&client.client_dir, logger),
            message: "客户端正在运行，请先完全退出后再恢复".to_string(),
        };
    }

    let asar_path = PathBuf::from(&client.asar_path);
    let entry = get_client_state(&client.client_dir);
    let current_hash = match sha256_file(&asar_path) {
        Ok(hash) => hash,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: safe_status(&client.client_dir, logger),
                message: format!("读取 app.asar 失败：{error}"),
            }
        }
    };

    let Some(entry) = entry else {
        if is_patched(&asar_path) {
            return ClientActionResult {
                ok: false,
                status: safe_status(&client.client_dir, logger),
                message: "检测到补丁，但缺少安装记录，无法安全恢复。请手动恢复原始 app.asar。".to_string(),
            };
        }
        return ClientActionResult {
            ok: true,
            status: safe_status(&client.client_dir, logger),
            message: "未安装补丁，无需恢复".to_string(),
        };
    };

    if current_hash == entry.original_hash {
        logger.info("当前已经是原始版本");
        let _ = remove_client_state(&client.client_dir);
        return ClientActionResult {
            ok: true,
            status: safe_status(&client.client_dir, logger),
            message: "当前已经是原始版本".to_string(),
        };
    }

    if current_hash != entry.patched_hash {
        return ClientActionResult {
            ok: false,
            status: safe_status(&client.client_dir, logger),
            message: "当前 app.asar 与安装记录不一致（客户端可能已被更新）。为避免降级，未执行恢复。请重新安装补丁或手动处理。".to_string(),
        };
    }

    let backup_path = PathBuf::from(&entry.backup_path);
    if !backup_path.is_file() {
        return ClientActionResult {
            ok: false,
            status: safe_status(&client.client_dir, logger),
            message: format!("备份不存在：{}", entry.backup_path),
        };
    }

    match sha256_file(&backup_path) {
        Ok(backup_hash) if backup_hash == entry.original_hash => {}
        _ => {
            return ClientActionResult {
                ok: false,
                status: safe_status(&client.client_dir, logger),
                message: "备份哈希校验失败，未执行恢复".to_string(),
            }
        }
    }

    let temp = cache_dir().join(format!("restore-{}.asar", Utc::now().timestamp_millis()));
    let outcome: Result<(), String> = (|| {
        ensure_dir(&cache_dir())?;
        fs::copy(&backup_path, &temp).map_err(|error| format!("复制备份失败：{error}"))?;
        logger.info("恢复原始 app.asar…");
        replace_file(&asar_path, &temp, logger)?;
        remove_client_state(&client.client_dir)?;
        logger.info("恢复成功");
        Ok(())
    })();
    let _ = fs::remove_file(&temp);

    match outcome {
        Ok(_) => ClientActionResult {
            ok: true,
            status: safe_status(&client.client_dir, logger),
            message: "已恢复原始 app.asar".to_string(),
        },
        Err(error) => {
            logger.error(format!("恢复失败：{error}"));
            ClientActionResult {
                ok: false,
                status: safe_status(&client.client_dir, logger),
                message: format!("恢复失败：{error}"),
            }
        }
    }
}

/// Refreshes the embedded runtime files (host/preload/bootstrap/ui-runtime) without
/// touching the patched app.asar. Only allowed while the patch record matches the
/// current app.asar and the client is not running.
pub fn refresh_runtime(input: &str, logger: &Logger) -> ClientActionResult {
    let client: ClientInfo = match resolve_client(input) {
        Ok(client) => client,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: None,
                message: error,
            }
        }
    };

    logger.info(format!("目标客户端：{}", client.client_dir));
    if is_exe_running(&client.exe_path) {
        return fail_action(&client.client_dir, logger, "客户端正在运行，请先完全退出后再更新运行时");
    }

    let mut entry = match get_client_state(&client.client_dir) {
        Some(entry) => entry,
        None => return fail_action(&client.client_dir, logger, "未找到安装记录，请先安装补丁"),
    };

    let asar_path = PathBuf::from(&client.asar_path);
    let current_hash = match sha256_file(&asar_path) {
        Ok(hash) => hash,
        Err(error) => return fail_action(&client.client_dir, logger, format!("读取 app.asar 失败：{error}")),
    };
    let patched = is_patched(&asar_path);
    if determine_status(patched, &current_hash, Some(&entry)).0 != ClientStatus::Patched {
        return fail_with_status(
            &client,
            &current_hash,
            patched,
            &entry,
            "补丁状态与安装记录不一致，请重新安装补丁",
        );
    }

    if let Some(newer_ver) = newer_installed_runtime(entry.runtime_version.as_deref()) {
        if entry.runtime_version.as_deref() != Some(newer_ver.as_str()) {
            entry.runtime_version = Some(newer_ver.clone());
            let _ = set_client_state(entry.clone());
        }
        let message = format!(
            "本机运行时 v{newer_ver} 已高于安装器内置版本 v{BOOTSTRAP_VERSION}，无需降级覆盖"
        );
        logger.info(&message);
        return ClientActionResult {
            ok: true,
            status: Some(build_status(&client, false, &current_hash, patched, Some(&entry))),
            message,
        };
    }

    logger.info(format!("更新运行时文件到 v{BOOTSTRAP_VERSION}…"));
    if let Err(error) = install_runtime_files(logger) {
        logger.error(format!("写入运行时文件失败：{error}"));
        return fail_with_status(
            &client,
            &current_hash,
            patched,
            &entry,
            format!("写入运行时文件失败：{error}"),
        );
    }

    mark_runtime_current(&mut entry, None);
    if let Err(error) = set_client_state(entry.clone()) {
        logger.error(format!("写入安装记录失败：{error}"));
        return fail_with_status(
            &client,
            &current_hash,
            patched,
            &entry,
            format!("写入安装记录失败：{error}"),
        );
    }

    let message = format!("运行时已更新到 v{BOOTSTRAP_VERSION}");
    logger.info(&message);
    ClientActionResult {
        ok: true,
        status: Some(build_status(&client, false, &current_hash, patched, Some(&entry))),
        message,
    }
}
