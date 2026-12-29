# 权限说明

插件在 `manifest.json` 的 `permissions` 中声明所需能力；宿主 preload 按声明决定暴露哪些 `bili` API。管理器的插件详情抽屉会展示权限与网络域名（`*` 标为高风险）。

> **注意**：隔离世界（isolated world）**不是安全沙箱**。插件与客户端页面共享 DOM，可读取页面内容；权限声明是能力边界与用户知情手段，不是强制隔离。当前（M1）**没有签名校验**，本地 zip/开发目录插件由用户自行信任；只安装可信来源的插件。插件不得绕过付费内容、DRM、登录或授权校验，不得包含远程加载代码、混淆包、遥测或恶意行为。

## 权限总览

| 权限 | 类型 | 暴露的 API | 主要风险 |
| --- | --- | --- | --- |
| `dom` | boolean | `bili.dom.mount` | 创建 Shadow DOM 挂载点；插件本身仍可访问共享 DOM |
| `player` | boolean | `bili.player.*` | 读取/控制播放进度、倍速、音量、播放/暂停 |
| `storage` | boolean | `bili.storage.*` | 数据以明文 JSON 存在本机磁盘 |
| `ui` | boolean | `bili.ui.toast/dialog/notify/closeNotify`（legacy） | 可弹出宿主风格 UI，存在界面伪装/钓鱼风险 |
| `antd` | boolean | 注入 Vue 3 + Antdv Next 运行时；`@biliworkshop/ui` 的 `createAntApp` | 加载完整组件库（内存/性能开销）；插件可渲染任意界面 |
| `clipboard` | boolean | `bili.clipboard.writeText` | 只写不读；可能覆盖用户剪贴板内容 |
| `network` | string[] | `bili.http.fetch` | 可发起网络请求；B 站请求会复用客户端登录会话 |
| `settings` | manifest `settings` 字段 | `bili.settings.*` | 设置以明文 JSON 保存；管理器渲染设置表单 |
| `events` | 始终可用（非权限位） | `bili.events.on('navigate')` | 感知页面 URL 变化 |
| `host` | 始终可用（非权限位） | `bili.host.version/clientVersion/plugin/log/onDispose` | 读取宿主/插件版本、写插件日志 |
| `native` | 预留 | — | MVP 不开放 |

## 逐项说明

### `dom`

- `bili.dom.mount(options?: { id?: string; parent?: string })`：在页面创建（或复用）一个宿主元素并附加 open Shadow DOM，返回元素 id；`options.parent` 为 CSS 选择器，找不到时回退到 `document.body`/`document.documentElement`。
- 挂载点会在插件禁用/更新/卸载时自动移除。
- 风险：即使不声明 `dom`，插件仍能通过共享 DOM 读取页面内容（隔离世界不是沙箱）。`dom` 只控制便捷挂载点 API。

### `player`

- 经页面桥代理到主世界的 `biliPlayer` / `<video>`（`mediaElement`），插件不直接接触页面全局对象。
- API：`getManifest()`（`bvid`/`aid`/`cid`/`duration` 等）、`getCurrentTime()`、`getDuration()`、`seek(seconds)`、`play()`、`pause()`、`setRate(rate)`、`setVolume(volume)`、`on('timeupdate' | 'play' | 'pause' | 'durationchange', cb)`（约 500 ms 轮询）。
- 风险：插件可改变播放行为（seek/倍速/音量/播放暂停）；请审查插件行为。

### `storage`

- `bili.storage.get(key, fallback?)` / `set(key, value)` / `remove(key)` / `keys()`；经 Host IPC 持久化到 `%APPDATA%\BiliWorkshop\data\<id>\storage.json`。
- 风险：明文 JSON 落盘；不要在其中保存不必要的敏感信息。卸载插件时该目录不会自动清除（可在数据目录手动清理）。

### `ui`（legacy 宿主 UI 桥）

- `bili.ui.toast(message, options?)`：宿主 Ant Message。
- `bili.ui.dialog(options)`：宿主 Ant Modal/面板（声明式 `HostUiNode` 组件树或 slot 容器），返回句柄。
- `bili.ui.notify(options)` / `bili.ui.closeNotify(id)`：宿主 Ant Notification（默认 `bottomLeft`）。
- 由宿主在 `#biliworkshop-host-ui` ShadowRoot 内使用 Vue 3 + Antdv Next 渲染；插件销毁时自动关闭该插件创建的 UI。
- 已标记 `@deprecated`：新插件请声明 `permissions.antd: true` 并使用 `createAntApp` 在自身 Shadow DOM 内渲染。
- 风险：可弹出与宿主/客户端风格相似的提示、对话框或通知，存在界面伪装/诱导点击风险；只安装可信插件。

### `antd`

- 声明 `"antd": true` 后，宿主 preload 在插件入口前把 Vue 3 + Antdv Next 运行时注入该插件的 isolated world（`globalThis.__BILIWORKSHOP_UI__`，包含 `vue`、`antd`、`icons`、`cssinjs`、`dayjs`、`zhCN`、`createAntApp`）。
- 插件源码可直接 `import` `vue`、`antdv-next`、`@antdv-next/icons`、`@antdv-next/cssinjs`、`dayjs`、`@biliworkshop/ui`；CLI 构建时映射到运行时，不内联组件库。
- `createAntApp(shadowRoot, render, options?)` 在插件自己的 Shadow DOM 中挂载 Vue 应用，使用 `StyleProvider` 将样式注入该 Shadow Root，弹层挂到 Shadow Root 内 overlay，主题跟随宿主浅色/深色。
- 风险：加载完整 Vue/Ant 运行时有内存与启动开销；插件仍受隔离世界与无 Node 限制；`antd` 不授予宿主主进程能力，也不授予网络/播放器等其他权限。
- 详见 [plugin-development.md](plugin-development.md)。

### `clipboard`

- `bili.clipboard.writeText(text)`：通过 Electron `clipboard.writeText` 写入系统剪贴板，返回 `true`。
- 仅提供写入，不提供读取。
- 风险：可能覆盖用户剪贴板中已有内容（例如密码/验证码）；插件不应在用户不知情时写入。

### `network` 与 `bili.http`

`permissions.network` 是域名数组；只有声明了非空数组时宿主才暴露 `bili.http.fetch`：

```json
{
  "permissions": {
    "network": ["api.bilibili.com", "bsb.prts.cc"]
  }
}
```

- 域名匹配：`host === domain || host.endsWith('.' + domain)`（不区分大小写，即包含子域）。
- `bili.http.fetch(url, { method?, headers?, body?, timeoutMs? })` 返回 `{ ok, status, headers, text(), json(), arrayBuffer() }`；支持 `GET/POST/...`（`GET`/`HEAD` 不发送 body）；响应体上限 **8 MB**（压缩传输与解压后输出均受限）；请求默认超时 **30 秒**（可用 `timeoutMs` 覆盖，范围 1–120 秒）；按 `content-encoding` 处理 gzip/brotli/deflate。
- 请求由 Host 通过 Electron `net.request` 发起，使用**客户端默认 session**（`session.defaultSession`，`useSessionCookies: true`）：
  - 调用 Bilibili API 时**会复用客户端的登录会话**（即请求可能携带客户端 cookie）；插件没有读取 cookie 的 API，但应避免把响应中的敏感内容写日志或外发。
  - 响应头中的 `set-cookie`、`set-cookie2`、`cookie` 会被过滤，不会返回给插件；其余响应头保留。
- 协议策略：
  - 默认**仅允许 HTTPS**；
  - `http:` 仅允许本机回环地址：`localhost`、`127.0.0.1`、`::1`（含 `[::1]`），用于本地调试（如本地 LLM 服务）；其他 HTTP 请求一律拒绝。
- 重定向策略：
  - 使用 `redirect: 'manual'`，不自动跟随跨域重定向；
  - 每一跳都重新执行协议与域名白名单校验（`hostAllowed`），最多 **5 跳**；
  - 检测重定向循环（去除 hash 后比较 URL）；超过跳数、非法协议/域名或循环都会中止请求并返回错误；
  - 被拒绝的请求/重定向会写入 `%APPDATA%\BiliWorkshop\logs\host.log`。
- 通配权限 `*`：
  - 仅**官方插件白名单**（Host 内硬编码的插件 ID 列表，目前为 `biliworkshop.jump` 和 `biliworkshop.hello`）可以使用 `["*"]` 访问任意 HTTPS 域名；不再按 `biliworkshop.` 前缀判断，第三方插件无法通过自报前缀获得通配权限；
  - 非官方插件即使声明 `*`，也只能访问其显式列出的域名（或收到错误提示要求显式声明）；请第三方插件始终显式列出所需域名。
  - 通配权限风险高，管理器详情抽屉会标为高风险；第三方插件不得依赖通配权限，商店收录不审代码，安装前会逐条展示权限。
- 其他约束：插件不得远程加载代码（不得把远程脚本 `eval`/动态 `import` 到页面）；网络请求只用于数据交换。
- 空降助手的网络声明包含社区服务器、Bilibili API、AI 字幕、`nkbe.top` 节点列表与 `*`（用于用户自填 LLM endpoint）；官方节点列表刷新只接受 HTTPS 且限定官方域名白名单（见 `plugins/jump/README.md`）。

### `settings`（非权限位）

- 当 `manifest.json` 声明 `settings` schema 时，preload 暴露 `bili.settings.get/update/onChange/registerAction`，管理器在插件卡片显示“设置”并在设置弹窗中渲染表单/操作。
- 设置值保存在 `%APPDATA%\BiliWorkshop\data\<id>\settings.json`（明文 JSON）；修改后会广播到所有页面并触发 `onChange`。
- 不要依赖设置存储保存高敏感凭据；用户主动导出/备份配置时可能包含这些字段（例如空降助手的 WebDAV 密码、LLM API Key），请妥善保管备份文件。

### `events` / `host`（始终可用）

- `bili.events.on('navigate', cb)`：约 500 ms 轮询 URL 变化；其他事件名当前返回空清理函数。
- `bili.host`：`version`、`clientVersion?`、`plugin`（`id`/`name`/`version`）、`log(message)`（写入插件日志）、`onDispose(callback)`（清理回调）。
- 这些 API 不通过权限位控制，但同样只能访问自身插件信息，不能访问其他插件数据。

### `native`（预留）

- MVP 不开放第三方主进程插件或原生能力；manifest 中的 `main` 字段仅保留给官方/可信插件，当前第三方插件不可用。

## 宿主侧的其他边界

- 插件安装（zip）：检查 `.zip` 扩展名、拒绝包含 `..`、绝对路径/盘符的条目、拒绝符号链接、限制条目数量（10000）并按实际解压字节累计上限 50 MB、必须包含 `manifest.json` 且入口文件存在；安装到 `%APPDATA%\BiliWorkshop\plugins\<id>`。
- 插件 ID：Host/CLI 校验 `^[A-Za-z0-9._-]+$`；插件 `entry` 应使用插件目录内相对路径。
- 宿主日志：`%APPDATA%\BiliWorkshop\logs\host.log`、`preload.log`、`plugins\<id>.log`；拒绝/错误会记录，但不会记录 Bilibili cookie。
- 当前未实现：插件/索引签名校验（Ed25519 索引签名留待后续）、插件 ID/入口路径的完整规范化加固、`biliBridgePc` 白名单桥接；在加固前请只安装可信插件。
