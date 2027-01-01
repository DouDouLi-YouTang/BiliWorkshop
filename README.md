# BiliWorkshop / 哔哩工坊

给哔哩哔哩官方 Windows PC 客户端（Electron）用的非官方插件平台，目标做成 B 站版的 BetterNCM：一次安装，客户端内出现插件入口；用户可以浏览、安装、启用/禁用插件；开发者可以用 TypeScript 写插件并上架商店。

> **非官方免责声明**
>
> - 本项目是非官方项目，与哔哩哔哩（Bilibili）及其关联公司无隶属、合作或认可关系，不代表官方立场。
> - 修改官方客户端（包括替换 `resources/app.asar`）可能违反其用户协议；使用本项目的风险由用户自行承担。请先在客户端副本上验证，不要直接改动真实安装。
> - 本项目不绕过付费内容、DRM、登录或授权校验，也不分发官方客户端文件。
> - 本项目当前免费、开源、不收费、不做付费插件。“非商业”是本项目的运营政策，不是许可证的附加限制（MIT 与 GPLv3 本身均允许商业使用）。

## 许可证边界

| 范围 | 许可证 |
| --- | --- |
| 仓库根目录、`packages/*`、`apps/*`、`plugins/hello` 及其他非 `plugins/jump` 的代码与文档 | MIT，见 [LICENSE](LICENSE) |
| `plugins/jump`（空降助手，`biliworkshop.jump`） | GPL-3.0-only，见 [plugins/jump/LICENSE](plugins/jump/LICENSE) 与 [plugins/jump/THIRD_PARTY_NOTICES.md](plugins/jump/THIRD_PARTY_NOTICES.md) |

- `plugins/jump` 基于 [BilibiliSponsorBlock/plugin](https://github.com/BilibiliSponsorBlock/plugin) 移植/复刻，遵循 GPL-3.0-only；其对应源码位于 `plugins/jump/src`，构建产物 `plugins/jump/renderer.js` 由源码生成。
- GPL 仅授予版权许可，不授予 Bilibili、哔哩哔哩或小电视相关商标权。本项目名称、图标与官方无关联。
- 第三方 npm 依赖的许可清单见根目录 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)（由 `npm run notices` 生成）。

## 状态

当前实现与版本（2027-01-01）：

- 安装器（Tauri 2 + Rust + Vue 3 + Antdv Next）：B 模式 asar 补丁（默认，已验证）、备份/恢复与修复检测；支持只刷新运行时文件（不改动 `app.asar`，状态记录 `runtime_version`，旧版本记录视为过期并提示“更新运行时”）；A 模式（启动器 + `--inspect`）已实现但为**实验性**。
- 运行时：Host、Preload、隔离世界 `bili` API、生命周期（`bili.host.onDispose`、热注入与自动清理）、SDK、CLI、zip 安装/卸载、dev 热重载已完成；`biliBridgePc` 白名单桥接尚未实现。
- 内嵌插件市场（Vue 3 + Antdv Next）：已安装 / 商店 / 设置 / 关于、详情抽屉、搜索筛选、确认弹窗与 Toast；已完成桌面浏览器与模拟面板验证，待真实客户端 Chromium 108 复验。
- 检查更新：安装器、Host、Preload、管理器与根 `package.json` 共用同一发行版本号（`npm run set-version` 同步，`npm run check:versions` 校验）；Host 读取 registry 仓库的静态 `latest.json`（与商店索引同一回退链），24 小时节流并缓存到 `%APPDATA%\BiliWorkshop\cache\update.json`；管理器顶部提示条 + 更新弹窗（版本、日期、更新说明、前往下载、忽略此版本），关于页提供手动“检查更新”。
- 空降助手 v0.4.1（`biliworkshop.jump`，GPL-3.0-only）：Vue 3 + Antdv Next 运行时注入（`permissions.antd: true`、`@biliworkshop/ui` 的 `createAntApp`），旧版宿主 UI 桥（`bili.ui.dialog/notify/toast`）保留为 legacy；社区/镜像数据、自动跳过/撤销/静音/倍速/高能时刻、提示卡片、原生进度条标记、提交/投票、白名单、UP 主片头与正则规则、WebDAV 备份、首页缩略图标签与搬运视频绑定；AI 字幕与本地弹幕兜底保留。功能基于上游移植/复刻，差异见 [plugins/jump/README.md](plugins/jump/README.md)。
- 插件商店（M2 客户端链路已实现，索引签名留待后续）：`biliworkshop社区` / `未审核` 两个标签、搜索排序、置灰禁装、详情抽屉、权限逐条确认弹窗、可更新标记与回滚；索引按「GitHub 官方源 → 内置公共镜像 → 自定义镜像 → 内置快照」回退；npm tarball（npmmirror 优先）+ `sha256` 校验；`apiVersion` 兼容判断与 Host 内置本地黑名单；举报跳 GitHub issue。独立 registry 仓库模板见 [registry-starter/](registry-starter/README.md)，社区插件由主仓库 `.github/workflows/publish.yml` 自动发布 npm 并写入 `registry.json` 与内置兜底快照。
- 未配置 lint/format 脚本；使用 TypeScript strict 类型检查、`node:test` 自动化测试与构建产物一致性校验。

## 关键事实

- 官方客户端有效版本 1.21.1：Electron 22.3.27 / Chromium 108 / Node 16.17.1。
- 采用 asar 根 `index.js` 补丁（B 模式）为主，启动器 `--inspect`（A 模式）为后备。
- 安装器已从 Electron 迁移到 **Tauri 2 + Rust + Vue 3 + Vite + Tailwind CSS v4 + Antdv Next**，release exe 约 9.8 MB，NSIS 安装包约 2.33 MiB；安装器与内嵌插件市场均只面向 Windows 桌面，不做移动端适配。
- 兼容性验证：补丁版已在客户端副本验证，保留客户端原有的 `.appkey` 与 asar 完整性元数据，仅替换根 `index.js`，客户端启动正常；客户端资源更新不会覆盖安装目录的 `app.asar`。这只是与当前客户端版本的兼容性验证，不是对任何授权、付费或完整性检查的绕过。
- 第三方插件运行在隔离世界，通过受控 `bili` API 工作；隔离世界不是安全沙箱（插件仍能访问共享 DOM），请只安装可信来源的插件。
- 插件商店（M2）采用静态索引 + npm 公共包（npmmirror 国内下载）+ GitHub 镜像回退；只分 `biliworkshop社区` 与 `未审核` 两个标签，首版只做 SHA-256 校验、不做索引签名（**sha256 只能防下载损坏，不防镜像篡改**）。

## 快速开始

环境要求：Node.js >= 20 与 npm；仅构建安装器时需要 Rust stable（MSVC 工具链 + Visual Studio Build Tools）与 WebView2 Runtime（Windows 11 默认自带）；项目仅面向 Windows x64。

```powershell
npm install
npm run build          # sdk → cli → host → preload(manager + ui-runtime) → 插件 → 安装器前端
npm run typecheck
npm test
npm run check:renderer # 校验已提交的 plugins/jump/renderer.js 与源码构建结果一致
npm run clean          # 清理各包 dist、插件 dist zip 与安装器前端 dist；保留 renderer.js 与 node_modules
```

其他根脚本：

- `npm run build:plugins`：只构建 `plugins/hello` 与 `plugins/jump`（需先构建 CLI；`npm run build` 已包含该步骤）。
- `npm run notices`：重新生成根 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；`npm run notices -- --check` 用于 CI 校验。
- `npm run check:paths`：扫描源码/文档/构建产物中的个人绝对路径（CI 检查）。
- `npm run check:versions`：校验安装器、Host、Preload、管理器与根 `package.json` 的发行版本号一致（CI 检查）。
- `npm run set-version -- <版本>`：统一修改发行版本号（根 `package.json`、各包、`tauri.conf.json`、`Cargo.toml`/`Cargo.lock` 与插件 `manifest.json` 的 `minHost`）。

插件开发与构建：见 [docs/plugin-development.md](docs/plugin-development.md)。快速命令：

```powershell
npm run build                                          # 或先构建 CLI：npm run build -w @biliworkshop/cli
node packages/cli/dist/index.js validate plugins/jump
node packages/cli/dist/index.js build plugins/jump     # 或在 plugins/jump 下执行 npm run build
node packages/cli/dist/index.js pack plugins/jump --out build/plugins
# 生成 build/plugins/biliworkshop.jump/0.4.1/biliworkshop.jump-0.4.1.zip
```

安装器构建（可选，需要自行准备 Rust/Tauri 环境）：

```powershell
npm run build:web -w @biliworkshop/installer   # 仅构建安装器前端（Vite）
npm run build -w @biliworkshop/installer       # 完整 Tauri 构建（先构建 host/preload，再生成 NSIS 安装包）
# 或在 apps/installer/src-tauri 下执行 cargo check / cargo build --release --bin bwcli
```

使用流程见 [docs/getting-started.md](docs/getting-started.md)：安装器默认用 B 模式为客户端副本打补丁，正常启动客户端后侧边栏出现工坊入口；`Ctrl+Shift+B` 可打开/关闭插件市场。

## 文档

- [docs/](docs/README.md)：[快速开始](docs/getting-started.md)、[插件开发](docs/plugin-development.md)、[权限说明](docs/permissions.md)、[打包与发布](docs/publishing.md)
- [plugins/jump/README.md](plugins/jump/README.md)、[registry-starter/README.md](registry-starter/README.md)

## renderer.js 产物策略

- `plugins/jump/renderer.js` 与 `plugins/hello/renderer.js` 是已提交的生成产物，由 `@biliworkshop/cli` 从 `plugins/*/src` 构建；文件头包含确定性许可 banner（名称、版本、许可证、源码目录；GPL 插件注明对应源码与许可文本位置）。
- `npm run check:renderer` 会重新构建 `plugins/jump` 并比较 SHA-256，确保提交的 `renderer.js` 与源码一致；修改插件源码后请运行 `npm run build:plugins` 并提交更新后的 `renderer.js`。
- 可分发产物统一放在根 `build/`（已被 `.gitignore` 忽略，不提交到仓库）：插件 zip 在 `build/plugins/<插件 id>/<版本>/`，客户端安装包在 `build/client/<版本>/`。`pack` 默认仍写插件目录下的 `dist/`，在仓库内打包请加 `--out build/plugins`。
- zip 内容包含 `manifest.json`、入口文件、`assets/`，以及插件目录下存在的 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`README.md`。

## 许可证

- 根目录及除 `plugins/jump` 外的代码：MIT，见 [LICENSE](LICENSE)。
- `plugins/jump`：GPL-3.0-only，见 [plugins/jump/LICENSE](plugins/jump/LICENSE)。GPL 仅授予版权许可，不授予 Bilibili/哔哩哔哩/小电视商标权；项目名称与图标与官方无关联。
- 当前“免费、开源、非商业（不收费、不做付费插件）”是项目运营政策，不是对 MIT/GPL 许可证的附加限制。
