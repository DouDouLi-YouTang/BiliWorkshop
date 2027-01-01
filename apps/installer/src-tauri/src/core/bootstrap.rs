use crate::core::logger::Logger;
use crate::core::paths::{ensure_runtime_dirs, host_dir, preload_dir};
use std::fs;

// Unified release version: Cargo.toml version is kept in sync with the root
// package.json by scripts/set-version.mjs (checked by scripts/check-versions.mjs).
pub const BOOTSTRAP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const BOOTSTRAP_MARKER: &str = "BILWORKSHOP_BOOTSTRAP";

const HOST_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/host/dist/index.js"));
const PRELOAD_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/preload/dist/index.js"));
const UI_RUNTIME_BUNDLE: &str =
    include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../packages/preload/dist/ui-runtime.js"));

const BOOTSTRAP_SOURCE: &str = r#"/* BiliWorkshop bootstrap __VERSION__ */
(function () {
  var fs = require('fs');
  var path = require('path');
  var base = path.join(process.env.APPDATA || require('os').homedir(), 'BiliWorkshop');
  var logs = path.join(base, 'logs');
  try { fs.mkdirSync(logs, { recursive: true }); } catch (e) {}
  function log(msg) {
    try { fs.appendFileSync(path.join(logs, 'host.log'), '[' + new Date().toISOString() + '] ' + msg + '\n'); } catch (e) {}
  }
  log('bootstrap loaded electron=' + process.versions.electron);
  try {
    require(path.join(base, 'host', 'host.js'));
    log('host loaded');
  } catch (e) {
    log('host load error: ' + (e && e.stack || e));
  }
  try {
    var electron = require('electron');
    var app = electron.app;
    var session = electron.session;
    var preload = path.join(base, 'preload', 'preload.js');
    function applyPreloads(quiet) {
      try {
        if (fs.existsSync(preload)) {
          session.defaultSession.setPreloads([preload]);
          log('setPreloads ok: ' + preload);
        } else {
          log('preload missing: ' + preload);
        }
      } catch (e) {
        if (!quiet) log('setPreloads error: ' + (e && e.stack || e));
      }
    }
    // A 模式（--biliworkshop-a-mode / BILWORKSHOP_A_MODE=1）历史兼容：
    // 旧版本会在此启动 500ms 调试 watcher，用 executeJavaScriptInIsolatedWorld 向页面注入
    // plugins-dev/hello，并在每次启动时无条件调用 require('inspector').close()。
    // 这些调试逻辑已从生产 bootstrap 移除（会与正常插件世界冲突并污染 B 模式启动）；
    // A 模式的 inspector 关闭由启动器在注入完成后经 inspector 协议自行完成，这里仅保留标记日志。
    var aMode = process.env.BILWORKSHOP_A_MODE === '1' || process.argv.indexOf('--biliworkshop-a-mode') >= 0;
    applyPreloads(true);
    app.whenReady().then(function () {
      log('whenReady aMode=' + aMode);
      applyPreloads(false);
    });
  } catch (e) {
    log('bootstrap error: ' + (e && e.stack || e));
  }
})();
"#;

pub fn build_prepend_snippet() -> String {
    format!(
        ";/* {marker} {version} */;(function(){{try{{var path=require('path');var base=path.join(process.env.APPDATA||require('os').homedir(),'BiliWorkshop');require(path.join(base,'host','bootstrap.js'));}}catch(e){{try{{var fs=require('fs');var path2=require('path');var base2=path2.join(process.env.APPDATA||require('os').homedir(),'BiliWorkshop');fs.mkdirSync(path2.join(base2,'logs'),{{recursive:true}});fs.appendFileSync(path2.join(base2,'logs','bootstrap-error.log'),String(e&&e.stack||e)+'\\n');}}catch(_){{}}}}}})();\n",
        marker = BOOTSTRAP_MARKER,
        version = BOOTSTRAP_VERSION
    )
}

pub fn bootstrap_source() -> String {
    BOOTSTRAP_SOURCE.replace("__VERSION__", BOOTSTRAP_VERSION)
}

pub fn write_runtime_files(logger: &Logger) -> Result<(), String> {
    ensure_runtime_dirs()?;
    fs::write(host_dir().join("host.js"), HOST_BUNDLE).map_err(|error| format!("写入 host.js 失败：{error}"))?;
    fs::write(host_dir().join("bootstrap.js"), bootstrap_source())
        .map_err(|error| format!("写入 bootstrap.js 失败：{error}"))?;
    fs::write(preload_dir().join("preload.js"), PRELOAD_BUNDLE)
        .map_err(|error| format!("写入 preload.js 失败：{error}"))?;
    fs::write(preload_dir().join("ui-runtime.js"), UI_RUNTIME_BUNDLE)
        .map_err(|error| format!("写入 ui-runtime.js 失败：{error}"))?;
    logger.info(format!(
        "runtime files written (bootstrap {}, host/preload/ui-runtime embedded)",
        BOOTSTRAP_VERSION
    ));
    Ok(())
}
