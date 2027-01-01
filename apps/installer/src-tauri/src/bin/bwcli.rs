use biliworkshop_installer_lib::core::discover::discover_clients;
use biliworkshop_installer_lib::core::launch::launch_with_inspector;
use biliworkshop_installer_lib::core::logger::{LogSink, Logger};
use biliworkshop_installer_lib::core::patch::{
    get_status, patch_client, refresh_runtime, restore_client,
};
use biliworkshop_installer_lib::core::types::LogEvent;
use std::sync::Arc;

fn arg_value(args: &[String], name: &str) -> Option<String> {
    let index = args.iter().position(|arg| arg == name)?;
    args.get(index + 1).cloned()
}

fn usage() {
    println!(
        "BiliWorkshop CLI（Tauri 安装器核心）\n\n用法：\n  bwcli status          --client <客户端目录或 exe> [--json]\n  bwcli patch           --client <客户端目录或 exe> [--json]\n  bwcli restore         --client <客户端目录或 exe> [--json]\n  bwcli refresh-runtime --client <客户端目录或 exe> [--json]\n  bwcli launch-a        --client <客户端目录或 exe> [--json]\n  bwcli auto-detect"
    );
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let command = args.first().map(String::as_str).unwrap_or("help");
    let client = arg_value(&args, "--client").unwrap_or_else(|| ".".to_string());
    let as_json = args.iter().any(|arg| arg == "--json");

    if matches!(command, "help" | "--help" | "-h") {
        usage();
        return;
    }

    let sink: LogSink = Arc::new(move |event: LogEvent| {
        if !as_json {
            println!("[{}] {}", event.level, event.message);
        }
    });
    let logger = Logger::new(Some(sink));

    match command {
        "auto-detect" => {
            let clients = discover_clients();
            println!("{}", serde_json::to_string_pretty(&clients).unwrap_or_else(|_| "[]".to_string()));
        }
        "status" => match get_status(&client, &logger) {
            Ok(status) => {
                if as_json {
                    println!("{}", serde_json::to_string_pretty(&status).unwrap_or_default());
                } else {
                    println!("客户端: {}", status.client.client_dir);
                    println!("状态: {:?} {}", status.status, if status.running { "(运行中)" } else { "" });
                    println!("基座版本: {}", status.client.base_version.as_deref().unwrap_or("未知"));
                    println!("有效版本: {}", status.client.effective_version.as_deref().unwrap_or("未知"));
                    println!("文件版本: {}", status.client.exe_version.as_deref().unwrap_or("未知"));
                    println!("当前哈希: {}", status.current_hash);
                    if let Some(hash) = &status.original_hash {
                        println!("原始哈希: {hash}");
                    }
                    if let Some(hash) = &status.patched_hash {
                        println!("补丁哈希: {hash}");
                    }
                    println!(
                        "运行时版本: {}（安装器内置 {}）",
                        status.runtime_version.as_deref().unwrap_or("未知"),
                        status.embedded_version
                    );
                    println!("说明: {}", status.message);
                }
            }
            Err(error) => {
                eprintln!("失败: {error}");
                std::process::exit(1);
            }
        },
        "patch" | "restore" | "refresh-runtime" | "launch-a" => {
            let result = match command {
                "patch" => patch_client(&client, &logger),
                "restore" => restore_client(&client, &logger),
                "refresh-runtime" => refresh_runtime(&client, &logger),
                _ => launch_with_inspector(&client, &logger),
            };
            if as_json {
                println!("{}", serde_json::to_string_pretty(&result).unwrap_or_default());
            } else {
                println!("{}: {}", if result.ok { "成功" } else { "失败" }, result.message);
                if let Some(status) = &result.status {
                    println!("状态: {:?} {}", status.status, status.message);
                }
            }
            if !result.ok {
                std::process::exit(1);
            }
        }
        _ => {
            usage();
            std::process::exit(1);
        }
    }
}
