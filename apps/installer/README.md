# Installer / Launcher

BiliWorkshop 的安装器（`@biliworkshop/installer`，MIT 许可）：定位官方哔哩哔哩 Windows 客户端，备份并修改 `resources/app.asar`，把 bootstrap 注入到客户端主进程；支持状态检查、恢复与实验性 A 模式启动。

技术栈：**Tauri 2 + Rust** 后端，**Vue 3 + Vite + Tailwind CSS v4 + Antdv Next 1.8** 前端。已从 Electron 迁移，release 可执行文件约 **9.8 MB**（不含 WebView2，Windows 11 自带）。界面仅面向 Windows 桌面窗口，不做移动端适配。

当前状态：**B 模式（asar 补丁）已验证**；Rust 核心与 Tauri 发布版界面均在客户端副本上完成真机验证。A 模式（启动器 + `--inspect`）已迁移到 Rust，但仍是**实验性**，未重新做真机验证。

> 非官方项目，与哔哩哔哩无隶属关系；修改客户端可能违反其用户协议。B 模式保留客户端原有 `.appkey` 与 asar 完整性元数据，仅替换根 `index.js`（兼容性验证，不绕过付费内容/DRM/登录/授权校验，不分发官方客户端文件）。请只在客户端副本上验证。

## 开发

前置：Node.js 20+、Rust（stable MSVC 工具链 + Visual Studio Build Tools）、WebView2 Runtime（Windows 11 默认自带）。

在仓库根目录执行：

```powershell
npm install
npm run dev -w @biliworkshop/installer        # predev 先构建 host/preload，再启动 Tauri dev（Vite + Tauri）
npm run dev:web -w @biliworkshop/installer    # 仅浏览器预览界面（mock 数据，支持 ?demo=patched|running|repair|outdated）
npm run typecheck -w @biliworkshop/installer  # vue-tsc --noEmit
npm run build:web -w @biliworkshop/installer  # 仅构建前端（Vite -> apps/installer/dist）
npm run build:app -w @biliworkshop/installer  # 构建 release exe（不生成安装包）
npm run build -w @biliworkshop/installer      # 完整 Tauri 打包（prebuild 构建 host/preload，生成 NSIS 安装包）
```

也可以在 `apps/installer` 目录下直接运行对应脚本：

```powershell
cd apps/installer
npm run dev
npm run dev:web
npm run typecheck
npm run build:web
npm run build:app
npm run build
```

Tauri 配置位于 `src-tauri/tauri.conf.json`：

- `app.security.csp` 与 `devCsp` 已配置：限制脚本来源为 `'self'`（dev 额外允许 `http://localhost:1420`/`127.0.0.1:1420`），允许 Antdv Next cssinjs 所需的内联样式（`style-src 'self' 'unsafe-inline'`），图片允许 `data:`/`blob:`，连接限制为 `'self'`、Tauri IPC（`ipc:`、`http://ipc.localhost`）与 dev 的本地 WebSocket；`object-src 'none'`、`base-uri 'self'`、`frame-ancestors 'none'`、`form-action 'self'`。
- `icons/` 下的应用图标由原创 MIT 图标 `app-icon.svg` 通过 Tauri CLI 生成，来源与重新生成方式见 `src-tauri/icons/README.md`。

## 安装包

`npm run build -w @biliworkshop/installer`（Tauri 打包）产物，`postbuild` 会自动复制到仓库根 `build/client/<版本>/`：

```text
apps/installer/src-tauri/target/release/bundle/nsis/BiliWorkshop_0.1.0_x64-setup.exe   # Tauri 原始位置
build/client/0.1.0/BiliWorkshop_0.1.0_x64-setup.exe                                  # 复制后的交付位置
```

复制脚本为 `scripts/copy-client-bundle.mjs`（从 `tauri.conf.json` 读版本）；`npm run build:app`（`--no-bundle`）不产安装包，脚本只会打印警告并正常退出。

安装包为按用户安装（NSIS），包含 `biliworkshop-installer.exe` 与 `bwcli.exe`；当前**未做代码签名**，Windows SmartScreen 可能提示未知发布者。

`src-tauri` 里的 Rust 核心也可以单独构建/检查：

```powershell
cd apps/installer/src-tauri
cargo check
cargo build --release --bin bwcli
```

## 补丁 CLI（Rust，开发/验证用）

`bwcli` 与安装器共用同一套 Rust 核心（`src/core`）：

```powershell
cd apps/installer/src-tauri
.\target\release\bwcli.exe status          --client "<客户端副本目录>"
.\target\release\bwcli.exe patch           --client "<客户端副本目录>"
.\target\release\bwcli.exe restore         --client "<客户端副本目录>"
.\target\release\bwcli.exe refresh-runtime --client "<客户端副本目录>"
.\target\release\bwcli.exe launch-a        --client "<客户端副本目录>"
.\target\release\bwcli.exe auto-detect
```

所有子命令支持 `--json`。`--client` 可以是客户端安装目录，也可以直接指向 `哔哩哔哩.exe`。开发/测试请使用客户端副本，不要对真实安装操作。

## 运行时（Host / Preload）

`predev` / `prebuild` 会先构建 `packages/host` 与 `packages/preload`（含 `@biliworkshop/manager` 与 `@biliworkshop/ui-runtime`）；Rust 通过 `include_str!` 在编译期嵌入这些 bundle（`src/core/bootstrap.rs`），安装/启动时写入 `%APPDATA%\BiliWorkshop\host|preload`。B 模式启动后：

- bootstrap 加载 `host/host.js`，注册插件列表/状态/存储/设置/网络/日志 IPC；
- preload 读取已启用插件，按页面注入隔离世界，并暴露 `bili` API；声明 `permissions.antd: true` 的插件会先注入 `ui-runtime.js`；
- `index.html` 注入内嵌管理器（侧边栏入口 + Shadow DOM 面板）。

## 行为

- 定位客户端：安装器 UI 扫描开始菜单/桌面快捷方式（PowerShell 解析 `.lnk`）与常见安装目录；CLI 直接使用 `--client`。
- 备份：原始 `app.asar` 复制到 `%APPDATA%\BiliWorkshop\backup\app.asar.<hash>.bak`，并做 SHA-256 校验。
- 补丁：直接重写 asar（流式复制未改动文件，只替换根 `index.js`，在顶部插入 bootstrap 加载器），保留 `.appkey`、全部文件与 integrity 元数据；遇到 unpacked/符号链接节点时回退到解包重打包路径。
- 状态：`%APPDATA%\BiliWorkshop\state.json` 记录原始/补丁哈希、备份路径、版本、运行时版本（`runtime_version`）和安装时间。`status` 返回 `runtimeVersion` 与安装器内置 `embeddedVersion`（`BOOTSTRAP_VERSION`，随 `Cargo.toml` 版本同步）。
- 运行时刷新：状态为 `patched` 且 `runtimeVersion` 与 `embeddedVersion` 不一致（旧记录缺字段视为过期）时，状态面板提示“运行时需要更新”并显示“更新运行时”按钮；只重写 `host|preload` 运行时文件并更新 `state.json`，不改动 `app.asar`、不重新备份，补丁记录不匹配或客户端运行中时拒绝。安装器版本号与 Host/Preload/管理器统一由根 `package.json` 经 `npm run set-version` 同步。
- 恢复：仅当当前 `app.asar` 哈希与补丁哈希一致时才恢复；如果客户端已被完整更新，会拒绝降级并提示重新安装。
- 进程检测：Win32 ToolHelp API 按 exe 完整路径匹配运行中的客户端；文件版本通过 Win32 版本 API 读取。客户端运行中拒绝安装/恢复。
- 日志：`%APPDATA%\BiliWorkshop\logs\installer.log`；安装器界面通过 Tauri 事件 `installer:log` 实时显示。客户端启动后的 bootstrap/preload 日志在 `host.log` / `preload.log`。
- 界面：自定义标题栏（窗口按钮使用 Antdv Next `Button`）、深墨蓝状态板 + 浅色工作区、Antdv Next `Input` / `Button` / `Alert` / `Modal` / `Tooltip` / `Empty`、实时日志控制台；固定桌面左右两栏，窗口最小尺寸 920×660，不写移动端断点或窄屏堆叠。

## 已验证

在客户端副本上（安装基座 1.19.0，Electron 22.3.27）验证：

- Rust 核心：`bwcli status`（~0.2s）、`patch`（~0.8s）、`restore`（~0.5s）均通过；恢复后 `app.asar` 哈希回到原始值 `a18e6c58…`；
- 用 Rust 重写的 `app.asar` 启动客户端：bootstrap、host、preload 正常加载，`index.html` 管理器侧边栏注入，`player.html` 的 hello/jump 插件注入成功；
- Tauri 发布版（9.8 MB exe）真机：自动识别客户端并只读显示状态；指向副本后通过界面安装（1.2s，日志事件实时显示）、重启状态更新、恢复（0.9s）均正常；
- NSIS 安装包（2.33 MiB）静默安装到临时目录、启动已安装程序并识别客户端、静默卸载均成功；卸载后安装目录、开始菜单/桌面快捷方式与卸载注册表项均已清理；
- 前端在浏览器 mock 下检查了未安装/已安装/运行中/需要修复状态、Antdv Next 确认弹窗与安装日志，以及 1120×780 默认窗口和 920×660 最小窗口的桌面布局；不包含移动端适配。

hello 开发插件的准备方式见 [plugins/hello/README.md](../../plugins/hello/README.md)。

### A 模式（实验性）

`launch-a` 已迁移到 Rust：用 `--inspect` 启动客户端，等待 inspector 目标后用 WebSocket 注入 bootstrap；bootstrap 在 app ready 后启动主进程 watcher，把 hello 注入页面隔离世界。此前 Electron 版本实测客户端 inspector 的 `require` 就绪/关闭时序不稳定，启动可能延迟或超时；**B 模式是默认可靠路径**，A 模式迁移后尚未重新真机验证。

注意：

- `%APPDATA%` 与客户端安装目录可能不在同一磁盘卷，替换文件前会先复制到目标目录再 rename（避免 EXDEV）。
- 安装器不再使用 Electron；Tauri 使用系统 WebView2，不打包 Chromium。asar 读写由 Rust 自行实现（`src/core/asar.rs`），不依赖 `original-fs` 或 `@electron/asar`。

## 待办

- 安装包代码签名（当前未签名，SmartScreen 可能提示）。
- A 模式重新真机验证。
- 安装器自身的自动更新/自检（主程序更新提醒已在客户端内实现：Host 检查 registry 仓库 `latest.json`，见 [docs/publishing.md](../../docs/publishing.md) 第 7 节；安装器已支持“更新运行时”）。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）。安装器嵌入的 host/preload/manager/ui-runtime 均为 MIT；GPL-3.0-only 的 `plugins/jump` 不随安装器分发。
