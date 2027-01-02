# 快速开始

本页说明如何从源码安装、构建、检查、测试并运行 BiliWorkshop，以及如何构建安装器。

> **非官方声明**：本项目与哔哩哔哩（Bilibili）无隶属关系。修改官方客户端（包括替换 `resources/app.asar`）可能违反其用户协议，风险由用户自行承担。请只在**客户端副本**上验证，不要直接修改真实安装。本项目不绕过付费内容、DRM、登录或授权校验，也不分发官方客户端文件。

## 环境要求

- Windows x64（项目只面向官方 Windows PC 客户端与 Windows 桌面）。
- Node.js **>= 20** 与 npm（根 `package.json` 声明 `engines.node >= 20`；使用 npm workspaces）。
- 仅构建安装器时需要：
  - Rust stable（MSVC 工具链）与 Visual Studio Build Tools；
  - WebView2 Runtime（Windows 11 默认自带）。
- 可选：客户端副本用于真机验证（官方客户端有效版本 1.21.1：Electron 22.3.27 / Chromium 108 / Node 16.17.1）。

当前**没有**配置 lint/format 脚本或配置文件；请使用类型检查、自动化测试与构建产物校验。

## 安装依赖与常用命令

在仓库根目录执行：

```powershell
npm install
```

根目录脚本（与 `package.json` 一致）：

| 命令 | 作用 |
| --- | --- |
| `npm run build` | 依次构建 `@biliworkshop/sdk` → `@biliworkshop/cli` → `@biliworkshop/host` → `@biliworkshop/preload`（含 manager + ui-runtime）→ 插件（hello、jump）→ 安装器前端（Vite） |
| `npm run build:plugins` | 只构建 `plugins/hello` 与 `plugins/jump`（需先构建 CLI；`npm run build` 已包含） |
| `npm run typecheck` | 依次对各 workspace 执行 `typecheck`（存在则执行） |
| `npm test` | 运行 `tests/*.test.mjs`（Node 20+ 内置 `node:test`，不依赖真实客户端或网络） |
| `npm run check:renderer` | 重新构建 `plugins/jump` 并比较 SHA-256，校验已提交的 `plugins/jump/renderer.js` 与源码一致 |
| `npm run notices` | 重新生成根目录 `THIRD_PARTY_NOTICES.md`（npm 依赖许可清单） |
| `npm run notices -- --check` | 校验 `THIRD_PARTY_NOTICES.md` 是否最新（CI 使用） |
| `npm run check:paths` | 扫描源码/文档/构建产物中的个人绝对路径（CI 使用） |
| `npm run check:versions` | 校验根 `package.json`、各 workspace、`tauri.conf.json`、`Cargo.toml`/`Cargo.lock` 与插件 `minHost` 的发行版本号一致（CI 使用） |
| `npm run set-version -- <版本>` | 统一设置发行版本号（如 `npm run set-version -- 0.1.0`），同步上述所有位置与 `package-lock.json` |
| `npm run clean` | 删除根 `build/`、各包 `dist/`、`plugins/*/dist/`、`apps/installer/dist/` 与 `*.tsbuildinfo`；保留已提交的 `plugins/*/renderer.js`、`node_modules` 与 Cargo `target/` |

## 插件构建

`plugins/jump` 需要先构建 CLI（`npm run build` 会自动完成；也可单独执行 `npm run build -w @biliworkshop/cli`）：

```powershell
node packages/cli/dist/index.js validate plugins/jump
node packages/cli/dist/index.js build plugins/jump   # 或在 plugins/jump 下执行 npm run build
node packages/cli/dist/index.js pack plugins/jump --out build/plugins
# 生成 build/plugins/biliworkshop.jump/0.4.1/biliworkshop.jump-0.4.1.zip
```

- 构建产物 `plugins/jump/renderer.js`（以及 `plugins/hello/renderer.js`）是**已提交**的生成文件，文件头带确定性许可 banner；修改 `plugins/jump/src` 后请重新构建并提交，`npm run check:renderer` 会校验一致性。
- 仓库内的可分发产物统一放到根 `build/`（已被 `.gitignore` 忽略，不提交）：插件 zip 在 `build/plugins/<插件 id>/<版本>/`，客户端安装包在 `build/client/<版本>/`。不加 `--out` 时 `pack` 仍写插件目录下的 `dist/`。
- `plugins/jump/package.json` 声明了 Vue/Antdv Next 等 devDependencies 与 `build`/`pack` 脚本；依赖已由根 `npm install`（workspaces）安装。

插件开发细节见 [plugin-development.md](plugin-development.md)。

## 安装器构建

安装器位于 `apps/installer`（Tauri 2 + Rust + Vue 3 + Vite + Tailwind CSS v4 + Antdv Next）。

在仓库根目录：

```powershell
# 仅构建安装器前端（Vite；产物 apps/installer/dist）
npm run build:web -w @biliworkshop/installer

# 完整 Tauri 构建：prebuild 先构建 host/preload，再生成 NSIS 安装包；
# postbuild 会把安装包复制到仓库根 build/client/<版本>/
npm run build -w @biliworkshop/installer
```

也可以在 `apps/installer` 目录下执行对应脚本（`predev`/`prebuild` 同样会先构建 host/preload）：

```powershell
cd apps/installer
npm run dev        # Tauri 开发模式（Vite + Tauri）
npm run dev:web    # 仅浏览器预览界面（mock 数据，支持 ?demo=patched|running|repair|outdated）
npm run build:app  # 构建 release exe（不生成安装包）
```

Rust 核心也可以单独检查/构建：

```powershell
cd apps/installer/src-tauri
cargo check
cargo build --release --bin bwcli
```

说明：

- 安装器 Tauri 配置在 `apps/installer/src-tauri/tauri.conf.json`，其中 `app.security.csp` 限制前端脚本/样式/图片/连接来源（允许 Antdv Next cssinjs 所需的内联样式与 Tauri IPC；开发模式 `devUrl` 为 `http://localhost:1420`）。
- Rust 通过 `include_str!` 在编译期嵌入 `packages/host/dist` 与 `packages/preload/dist`，安装/启动时写入 `%APPDATA%\BiliWorkshop\host|preload`。升级安装器后，如果已打补丁的客户端记录的运行时版本（`state.json` 的 `runtime_version`）与安装器内置版本不一致，界面会提示“运行时需要更新”并提供“更新运行时”按钮，只重写运行时文件、不改动 `app.asar`。
- 安装器当前未做代码签名，Windows SmartScreen 可能提示未知发布者。
- 构建需要自行准备 Rust/Tauri 环境；根 `npm run build` 只构建安装器前端，不触发 `cargo`/Tauri 打包。

## 运行与验证（客户端副本）

1. 准备官方客户端的**副本**（不要使用真实安装目录），记录副本 `app.asar` 的哈希。
2. 运行安装器（开发模式 `npm run dev -w @biliworkshop/installer`，或使用 `npm run build -w @biliworkshop/installer` 生成的安装包/可执行文件）。
3. 选择客户端副本，执行 B 模式补丁（默认，已验证）。安装器会备份原始 `app.asar` 到 `%APPDATA%\BiliWorkshop\backup\`，只替换 asar 根 `index.js` 并保留原有 `.appkey`、完整性元数据与 `app.asar.unpacked`。
4. 正常启动客户端；客户端内出现工坊侧边栏入口，按 `Ctrl+Shift+B` 可打开/关闭插件市场。日志位于 `%APPDATA%\BiliWorkshop\logs\`（`installer.log`、`host.log`、`preload.log`、`plugins\<id>.log`）。
5. 卸载/恢复：安装器可用备份恢复 `app.asar`（仅当当前哈希与补丁哈希一致时允许恢复）。
6. 插件安装：
   - 本地 zip：在管理器“已安装”页点击“安装 zip”，或直接把插件目录放到 `%APPDATA%\BiliWorkshop\plugins-dev\<id>\`（开发目录热重载，需包含 `manifest.json` 与入口文件）；
   - 插件变更后 Host 广播 `biliworkshop:plugins:changed`，Preload 热注入或刷新页面。

A 模式（启动器 + `--inspect`）为实验性，不作为生产保证；B 模式是默认可靠路径。

## 数据目录

```text
%APPDATA%\BiliWorkshop\
  host\            # bootstrap/host 代码（安装器写入）
  preload\         # 渲染层 runtime（含 ui-runtime.js）
  plugins\         # 已安装插件（按 id 分目录）
  plugins-dev\     # 开发插件（热重载）
  data\<id>\       # 插件独立存储 storage.json 与设置 settings.json
  backup\          # app.asar 原始备份
  cache\update.json # 检查更新缓存（checkedAt + latest，24 小时节流）
  logs\            # installer/host/preload/plugin 日志
  state.json       # 安装器状态（哈希、备份路径、版本、runtime_version）
```

## 版本号与检查更新

- 发行版本号以根 `package.json` 的 `version` 为唯一来源；Host、Preload、管理器在构建时注入该版本号，安装器的 `tauri.conf.json`、`Cargo.toml`、`Cargo.lock` 与插件 `manifest.json` 的 `minHost` 由 `npm run set-version -- <版本>` 同步，`npm run check:versions` 在 CI 中校验一致性。
- 发版：把根版本号设为 `X.Y.Z` 并打 tag `vX.Y.Z` 推送，`.github/workflows/build-client.yml` 会校验 tag 与版本号一致，构建安装包与轻量运行时压缩包（`biliworkshop-runtime-<版本>.zip`）并创建 GitHub Release，同时把 `latest.json`（包含安装包与运行时包的地址、`sha256`、大小、最低引导版本及发布说明）写入 `biliworkshop-registry` 仓库并刷新 CDN 缓存。
- 客户端检查与站内更新：打开插件市场时 Host 自动检查（`biliworkshop:update:check`，24 小时内复用 `cache\update.json`），优先通过镜像拉取 `latest.json`；发现新版本时管理器顶部显示提示条，点击“查看更新”后可直接点击“立即更新”，由 Host 优先通过 GitHub 镜像站下载更新包并校验 `sha256`（自定义镜像在「设置 → 网络与镜像」配置）。平时仅更新运行时并在提示重启客户端后生效，极少数引导入口变动的大版本才会下载并自动拉起完整安装包。关于页也提供手动“检查更新”按钮，会绕过缓存强制刷新。

## 自动化校验

CI 与本地可运行：

```powershell
npm run check:versions
npm run typecheck
npm run build
npm test
npm run check:renderer
npm run notices -- --check
npm run check:paths
```

CI 不启动真实客户端；客户端副本上的集成验证需要手动完成，且不得在 CI 分发或运行官方客户端安装包。

## 常见问题

- **`check:renderer` 失败**：`plugins/jump/renderer.js` 与 `plugins/jump/src` 不一致。运行 `npm run build:plugins`（或 `npm run build`）后提交更新后的 `renderer.js`。
- **构建插件提示缺少 CLI**：先运行 `npm run build -w @biliworkshop/cli`（或直接 `npm run build`）。
- **安装器构建失败**：确认已安装 Rust MSVC 工具链、Visual Studio Build Tools 与 WebView2；`npm run build:web -w @biliworkshop/installer` 不需要 Rust。
- **插件权限/网络请求失败**：检查 `manifest.json` 的 `permissions` 与 `docs/permissions.md`；`bili.http` 默认仅允许 HTTPS，HTTP 仅限本机回环地址。
- **更多问题**：检查上面的常见问题与各包 README；如仍有疑问，欢迎在仓库中提交 issue。
