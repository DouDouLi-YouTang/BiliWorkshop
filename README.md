# BiliWorkshop / 哔哩工坊

给哔哩哔哩官方 Windows 客户端用的非官方插件平台：安装一次后，客户端内会出现插件市场，可以浏览、安装、启用/禁用插件；开发者可以用 TypeScript 编写插件并发布到商店。

> **非官方声明**：本项目与哔哩哔哩（Bilibili）无隶属或合作关系，不代表官方立场。修改客户端（替换 `resources/app.asar`）可能违反其用户协议，使用风险自负，请先在客户端副本上验证。本项目不绕过付费内容、DRM、登录或授权校验，也不分发官方客户端文件。

## 功能

- **客户端内插件市场**：已安装 / 商店 / 设置 / 关于四个页面，支持搜索、安装/更新/回滚、权限确认与检查更新；点击侧边栏入口或按 `Ctrl+Shift+B` 打开。
- **插件商店**：分 `biliworkshop社区` 与 `未审核` 两个区，插件从 npm 安装并校验 sha256。
- **插件生态**：隔离世界的 `bili` API、TypeScript SDK 与 CLI；内置示例插件 `plugins/hello` 与空降助手 `plugins/jump`。
- **安装器**：Tauri 2 桌面程序，一键为客户端打补丁（备份原 `app.asar`、可恢复、可只刷新运行时）并检查更新。

## 使用

### 普通用户

1. 从 [Releases](https://github.com/DouDouLi-YouTang/BiliWorkshop/releases) 下载 `BiliWorkshop_<版本>_x64-setup.exe` 并安装。
2. 打开安装器，选择（或自动查找）哔哩哔哩客户端，点击“安装补丁”。
3. 正常启动客户端，从侧边栏或按 `Ctrl+Shift+B` 打开插件市场，在“商店”里安装插件即可。

> 安装器只改写客户端 `resources/app.asar` 的根 `index.js`，并先把原文件备份到 `%APPDATA%\BiliWorkshop\backup`，可随时在安装器里“恢复原版”。更多说明见 [docs/getting-started.md](docs/getting-started.md)。

### 开发者

需要 Node.js >= 20；构建安装器还需要 Rust stable 与 WebView2（Windows 11 自带）。

```powershell
npm install
npm run build       # 构建 SDK、CLI、Host/Preload/管理器、插件与安装器前端
npm run typecheck
npm test
```

- 插件开发：[docs/plugin-development.md](docs/plugin-development.md)、[docs/permissions.md](docs/permissions.md)
- 打包与发布：[docs/publishing.md](docs/publishing.md)
- 全部文档：[docs/](docs/README.md)

## 许可证

- 除 `plugins/jump` 外的代码：MIT，见 [LICENSE](LICENSE)。
- `plugins/jump`（空降助手）：GPL-3.0-only，见 [plugins/jump/LICENSE](plugins/jump/LICENSE)。
- 第三方依赖许可清单见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=DouDouLi-YouTang/BiliWorkshop&type=Date)](https://star-history.com/#DouDouLi-YouTang/BiliWorkshop&Date)
