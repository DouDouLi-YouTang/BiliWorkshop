use crate::core::bootstrap::{
    bootstrap_source, newer_installed_runtime, write_runtime_files, BOOTSTRAP_VERSION,
};
use crate::core::client::resolve_client;
use crate::core::logger::Logger;
use crate::core::patch::is_patched;
use crate::core::paths::{ensure_runtime_dirs, host_dir};
use crate::core::process::is_any_client_running;
use crate::core::state::get_client_state;
use crate::core::types::ClientActionResult;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use tungstenite::{connect, Message, WebSocket};
use tungstenite::stream::MaybeTlsStream;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x00000008;
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;

fn delay(ms: u64) {
    thread::sleep(Duration::from_millis(ms));
}

fn find_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| format!("无法分配调试端口：{error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("无法读取调试端口：{error}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn decode_chunked(body: &str) -> Option<String> {
    let mut output = String::new();
    let mut rest = body;
    loop {
        let (size_line, after_size) = rest.split_once("\r\n")?;
        let size_text = size_line.split(';').next().unwrap_or(size_line).trim();
        let size = usize::from_str_radix(size_text, 16).ok()?;
        if size == 0 {
            break;
        }
        if after_size.len() < size + 2 {
            return None;
        }
        output.push_str(&after_size[..size]);
        rest = &after_size[size + 2..];
    }
    Some(output)
}

fn http_get_local(port: u16, path: &str, timeout_ms: u64) -> Option<String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(timeout_ms.min(1000))).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(timeout_ms)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(1000)));
    let request = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).ok()?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).ok()?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text.split_once("\r\n\r\n")?;
    let status_line = head.lines().next().unwrap_or("");
    if !status_line.contains(" 200") {
        return None;
    }
    if head.to_lowercase().contains("transfer-encoding: chunked") {
        decode_chunked(body)
    } else {
        Some(body.to_string())
    }
}

fn wait_for_inspector(port: u16, timeout_ms: u64) -> Vec<Value> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    while Instant::now() < deadline {
        if let Some(body) = http_get_local(port, "/json/list", 1500) {
            if let Ok(Value::Array(targets)) = serde_json::from_str::<Value>(&body) {
                if !targets.is_empty() {
                    return targets;
                }
            }
        }
        delay(100);
    }
    Vec::new()
}

struct InspectorClient {
    socket: WebSocket<MaybeTlsStream<TcpStream>>,
    next_id: u64,
}

impl InspectorClient {
    fn connect(url: &str) -> Result<Self, String> {
        let (socket, _) = connect(url).map_err(|error| format!("连接 inspector 失败：{error}"))?;
        Ok(InspectorClient { socket, next_id: 0 })
    }

    fn evaluate(&mut self, expression: &str) -> Result<Option<Value>, String> {
        self.next_id += 1;
        let id = self.next_id;
        let payload = json!({
            "id": id,
            "method": "Runtime.evaluate",
            "params": {
                "expression": expression,
                "returnByValue": true,
                "includeCommandLineAPI": true
            }
        });
        self.socket
            .send(Message::Text(payload.to_string().into()))
            .map_err(|error| format!("发送 inspector 请求失败：{error}"))?;
        loop {
            let message = self.socket.read().map_err(|error| format!("读取 inspector 响应失败：{error}"))?;
            if let Message::Text(text) = message {
                let Ok(value) = serde_json::from_str::<Value>(text.as_str()) else {
                    continue;
                };
                if value.get("id").and_then(|item| item.as_u64()) != Some(id) {
                    continue;
                }
                if let Some(error) = value.get("error") {
                    return Err(error.to_string());
                }
                let result = value.get("result");
                if let Some(exception) = result.and_then(|item| item.get("exceptionDetails")) {
                    let text = exception
                        .get("text")
                        .and_then(|item| item.as_str())
                        .unwrap_or("inspector 执行异常");
                    return Err(text.to_string());
                }
                return Ok(result.and_then(|item| item.pointer("/result/value")).cloned());
            }
        }
    }

    fn close(&mut self) {
        let _ = self.socket.close(None);
    }
}

/// A 模式：不修改客户端文件，用 --inspect 启动官方客户端并注入 bootstrap。
pub fn launch_with_inspector(input: &str, logger: &Logger) -> ClientActionResult {
    let client = match resolve_client(input) {
        Ok(client) => client,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: None,
                message: error,
            }
        }
    };

    if is_any_client_running() {
        return ClientActionResult {
            ok: false,
            status: None,
            message: "客户端正在运行，请先完全退出后再用 A 模式启动".to_string(),
        };
    }
    if is_patched(&std::path::PathBuf::from(&client.asar_path)) {
        return ClientActionResult {
            ok: false,
            status: None,
            message: "客户端已安装 B 模式补丁，无需 A 模式启动".to_string(),
        };
    }

    let state_runtime = get_client_state(&client.client_dir)
        .and_then(|entry| entry.runtime_version);
    let source = if let Some(newer_ver) = newer_installed_runtime(state_runtime.as_deref()) {
        logger.info(format!(
            "检测到本机运行时 v{newer_ver} 高于安装器内置 v{BOOTSTRAP_VERSION}，保留现有运行时文件"
        ));
        std::fs::read_to_string(host_dir().join("bootstrap.js"))
            .unwrap_or_else(|_| bootstrap_source())
    } else {
        if let Err(error) = ensure_runtime_dirs().and_then(|_| write_runtime_files(logger)) {
            return ClientActionResult {
                ok: false,
                status: None,
                message: format!("写入运行时文件失败：{error}"),
            };
        }
        bootstrap_source()
    };

    let port = match find_free_port() {
        Ok(port) => port,
        Err(error) => {
            return ClientActionResult {
                ok: false,
                status: None,
                message: error,
            }
        }
    };

    logger.info(format!("以 A 模式启动客户端（--inspect=127.0.0.1:{port}）"));
    let mut command = Command::new(&client.exe_path);
    command
        .arg(format!("--inspect=127.0.0.1:{port}"))
        .arg("--biliworkshop-a-mode")
        .current_dir(&client.client_dir)
        .env("BILWORKSHOP_A_MODE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    if let Err(error) = command.spawn() {
        let message = format!("客户端启动失败：{error}");
        logger.error(message.clone());
        return ClientActionResult {
            ok: false,
            status: None,
            message,
        };
    }

    let outcome: Result<String, String> = (|| {
        let targets = wait_for_inspector(port, 10000);
        if targets.is_empty() {
            return Err("等待 inspector 端口超时".to_string());
        }
        let target = targets
            .iter()
            .find(|item| {
                item.get("title")
                    .and_then(|value| value.as_str())
                    .map(|title| title.contains("electron/js2c"))
                    .unwrap_or(false)
            })
            .or_else(|| targets.first())
            .ok_or_else(|| "未找到 inspector 目标".to_string())?;
        let ws_url = target
            .get("webSocketDebuggerUrl")
            .and_then(|value| value.as_str())
            .ok_or_else(|| "inspector 目标缺少 webSocketDebuggerUrl".to_string())?;

        let mut inspector = InspectorClient::connect(ws_url)?;
        logger.info("已连接主进程 inspector，等待 Node 就绪…");

        let mut ready = false;
        for _ in 0..100 {
            match inspector.evaluate("typeof require") {
                Ok(Some(value)) if value.as_str() == Some("function") => {
                    ready = true;
                    break;
                }
                _ => delay(100),
            }
        }
        if !ready {
            inspector.close();
            return Err("主进程 require 未就绪".to_string());
        }

        let injected = inspector.evaluate(&source);
        if let Err(error) = injected {
            inspector.close();
            return Err(error);
        }
        logger.info("bootstrap 注入成功，等待客户端 ready 后后台注入 hello");

        for _ in 0..3 {
            if inspector.evaluate("require('inspector').close(); 'closed'").is_ok() {
                break;
            }
            delay(300);
        }
        inspector.close();

        let port_still_open = http_get_local(port, "/json/list", 1000).is_some();
        if port_still_open {
            logger.warn(format!(
                "inspector 端口 {port} 仍未关闭，客户端启动可能变慢；可退出后重试"
            ));
        }

        Ok("已通过 A 模式启动客户端；hello 将在后台注入（日志：%APPDATA%\\BiliWorkshop\\logs\\host.log）"
            .to_string())
    })();

    match outcome {
        Ok(message) => ClientActionResult {
            ok: true,
            status: None,
            message,
        },
        Err(error) => {
            logger.error(format!("A 模式启动失败：{error}"));
            ClientActionResult {
                ok: false,
                status: None,
                message: format!("A 模式启动失败：{error}。客户端可能已经启动但未注入，请退出后重试。"),
            }
        }
    }
}
