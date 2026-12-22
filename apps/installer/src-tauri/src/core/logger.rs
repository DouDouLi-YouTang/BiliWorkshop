use crate::core::paths::{ensure_runtime_dirs, logs_dir};
use crate::core::types::LogEvent;
use chrono::{SecondsFormat, Utc};
use std::fs::OpenOptions;
use std::io::Write;
use std::sync::Arc;

pub type LogSink = Arc<dyn Fn(LogEvent) + Send + Sync>;

#[derive(Clone)]
pub struct Logger {
    sink: Option<LogSink>,
    log_path: std::path::PathBuf,
}

impl Logger {
    pub fn new(sink: Option<LogSink>) -> Self {
        let _ = ensure_runtime_dirs();
        Logger {
            sink,
            log_path: logs_dir().join("installer.log"),
        }
    }

    pub fn info(&self, message: impl Into<String>) {
        self.emit("info", message.into());
    }

    pub fn warn(&self, message: impl Into<String>) {
        self.emit("warn", message.into());
    }

    pub fn error(&self, message: impl Into<String>) {
        self.emit("error", message.into());
    }

    pub fn emit(&self, level: &str, message: String) {
        let time = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&self.log_path) {
            let _ = writeln!(file, "[{time}] [{level}] {message}");
        }
        if let Some(sink) = &self.sink {
            sink(LogEvent {
                level: level.to_string(),
                message: message.clone(),
                time,
            });
        }
    }
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
