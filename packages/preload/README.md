# Preload Runtime

渲染层运行时（`@biliworkshop/preload`，MIT 许可）。通过 `session.setPreloads` 注入到客户端所有页面。

## 已实现

- 从 host 读取已启用插件，按 `pages` 匹配 `index.html` / `player.html`。
- 每个插件一个独立 isolated world（1001+），通过 `contextBridge.exposeInIsolatedWorld` 暴露 `bili`，再用 `webFrame.executeJavaScriptInIsolatedWorld` 执行插件入口。
- `bili` API：
  - `host`：版本、客户端版本、插件信息、日志、`onDispose(callback)` 清理回调。
  - `player`（需 `player` 权限）：`getManifest` / `getCurrentTime` / `getDuration` / `seek` / `play` / `pause` / `setRate` / `setVolume` / `on`（轮询 `timeupdate`/`play`/`pause`/`durationchange`）。
  - `dom.mount`（需 `dom` 权限）：创建带 Shadow DOM 的挂载点，返回元素 id。
  - `ui`（需 `ui` 权限，legacy 宿主 UI 桥）：`toast` / `dialog` / `notify` / `closeNotify`，由宿主 Vue 3 + Antdv Next 渲染到 `#biliworkshop-host-ui` ShadowRoot；已标记 deprecated。
  - `settings`（manifest 声明 `settings` 时提供）：`get` / `update` / `onChange` / `registerAction`。
  - `storage`（需 `storage` 权限）：走 host IPC。
  - `http`（需非空 `network` 权限）：走 host 白名单请求，返回 `text()/json()/arrayBuffer()`；默认 HTTPS，重定向逐跳校验，敏感响应头过滤。
  - `events.on('navigate')`：轮询 URL 变化（始终可用）。
  - `clipboard.writeText`（需 `clipboard` 权限）。
- `permissions.antd: true`：注入插件入口前先把 `packages/ui-runtime/dist/ui-runtime.js` 注入该插件 isolated world（`globalThis.__BILIWORKSHOP_UI__`）；`bili` API 错误会写 `preload.log`。
- 内嵌插件市场（仅 `index.html`）：
  - 从 `@biliworkshop/manager` 挂载 Vue 3 + Antdv Next 界面到 Shadow DOM（首次打开时挂载；CSS 以文本导入并注入 `<style>`）。
  - 通过特权 `ManagerBridge` 调用 host IPC：插件列表/启停/zip 安装/卸载/版本/插件日志/打开数据与日志目录/插件设置读取与更新；`copyText`、`paths`、`close` 以及设置操作调度由 preload 实现。
  - 侧边栏克隆入口（层叠图标）+ 快捷键 `Ctrl+Shift+B` 兜底；`hashchange`/`popstate` 时隐藏。
- 管理器 bundle 随 preload 打包（Vue runtime-only production 构建），并产出独立的 `ui-runtime.js`；`dist/index.js` 包含内嵌管理器。
- 热加载与生命周期：监听 host 的 `plugins:changed`，串行同步插件列表并按 `version/rev/ dir` diff；新增/启用直接注入新 isolated world，更新/禁用/卸载先执行 `bili.host.onDispose(cb)` 回调和自动资源清理（`dom.mount` 宿主、`ui.toast`/`notify`/`dialog`、`player.on`/`events.on` 定时器、`settings.onChange`、`settings.registerAction`），更新后重新注入；未注册 `onDispose` 的插件自动 `location.reload()` 兜底。
- 管理器为 Vue 3 + Antdv Next 插件市场（已安装 / 商店 / 设置 / 关于、检查更新、权限确认弹窗等），商店与更新检查数据链路通过 Host IPC 接入。

## 构建

```powershell
npm run build -w @biliworkshop/preload
```

该命令会先构建 `@biliworkshop/manager` 与 `@biliworkshop/ui-runtime`，再生成 `dist/index.js`、`dist/ui-runtime.js` 与 `dist/style.css` 等产物；根 `npm run build` 已包含。安装器会把产物写入 `%APPDATA%\BiliWorkshop\preload\`。

## 待办 / 已知边界

- `biliBridgePc` 白名单桥接。
- 权限拒绝日志/安装页展示完善。
- 商店索引签名（Ed25519）。
- 插件 ID/入口路径的完整规范化与根目录包含检查（当前入口按 `plugin.dir + entry` 读取，依赖宿主校验）。
- 播放器 API 在有视频时做端到端 seek 测试。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）；`plugins/jump` 插件为 GPL-3.0-only，本包不包含其代码/资产。
