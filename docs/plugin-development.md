# 插件开发

本页说明 BiliWorkshop 插件的结构、manifest、构建/校验/打包命令、`permissions.antd` 与 Vue 3 + Antdv Next 运行时（`createAntApp`）、legacy 宿主 UI 桥，以及生命周期与设置。

> **非官方声明**：本项目与哔哩哔哩无隶属关系；修改官方客户端可能违反其用户协议，风险自负。插件不得绕过付费内容、DRM、登录或授权校验，不得分发官方客户端文件，不得包含远程加载代码、混淆包、遥测或恶意行为。

## 1. 插件结构

一个插件是一个目录（本地开发）或 zip（分发）。典型目录：

```text
my-plugin/
  manifest.json          # 必需：插件元数据、权限、页面、设置声明
  src/
    renderer.ts          # 源码入口（build 输入；也支持 src/index.ts）
    bili.d.ts            # 可选：本地 window.bili 类型（CLI new 模板生成）
  renderer.js            # 构建产物（manifest.entry 默认值，已带确定性 banner）
  styles.css             # 可选：manifest.styles 可指定
  assets/                # 可选：图标等静态资源
  LICENSE                # 建议/必需：打包时自动附带
  THIRD_PARTY_NOTICES.md # 可选：打包时自动附带
  README.md              # 可选：打包时自动附带
  dist/                  # pack 默认输出目录（已被 .gitignore 忽略；仓库内建议 --out build/plugins）
```

- 插件代码运行在客户端页面的**隔离世界**（isolated world，worldId 1001+）：与页面共享 DOM，但拿不到页面的 JS 全局（`biliBridgePc`、`biliPlayer`、Vue 内部对象），也没有 Node.js `require`。
- 第三方插件通过 `window.bili`（宿主 preload 注入）使用受控 API；不能直接在主进程执行，也不开放主世界高级模式。
- 插件页面由 `manifest.pages` 决定：`index.html`（主窗口）与/或 `player.html`（独立播放器）。
- 隔离世界**不是安全沙箱**：插件仍可访问共享 DOM/页面内容；真正的防线是公开源码、权限声明、用户信任与（商店安装时的）tarball `sha256` 校验（索引签名 Ed25519 留待后续）。请只安装可信插件。

## 2. manifest.json

最小示例（参考 `plugins/hello/manifest.json`）：

```json
{
  "id": "local.example",
  "name": "示例插件",
  "version": "0.1.0",
  "apiVersion": 1,
  "minHost": "0.1.0",
  "description": "一句话说明",
  "author": { "name": "作者", "homepage": "https://example.com" },
  "license": "MIT",
  "entry": "renderer.js",
  "pages": ["index.html", "player.html"],
  "permissions": {
    "dom": true,
    "player": false,
    "storage": true,
    "ui": true,
    "antd": false,
    "clipboard": false,
    "network": ["api.example.com"]
  }
}
```

字段说明：

| 字段 | 说明 |
| --- | --- |
| `id` | 必填，匹配 `^[A-Za-z0-9._-]+$`。建议使用 `author.slug` 命名空间；`biliworkshop.*` 为官方插件保留（`network: ["*"]` 通配权限仅允许该命名空间）。不要使用 `.`/`..` 或路径分隔符。 |
| `name` / `version` | 必填；`version` 用于展示、打包文件名与更新识别。 |
| `apiVersion` | 插件 API 版本（当前约定为 `1`）。 |
| `minHost` / `clientRange` | 最低宿主版本与客户端版本范围（供商店/兼容性过滤，当前本地加载不做强制拦截）。 |
| `description` / `author` / `license` / `repo` | 展示与许可信息；`license` 会写入构建产物 banner。 |
| `icon` | 可选。插件目录内相对路径（`svg`/`png`/`jpg`/`jpeg`/`webp`/`ico`，≤ 512 KB）或 `data:image/...` URL；宿主读取后转为 data URL 供管理器展示。 |
| `entry` | 入口文件，默认 `renderer.js`。 |
| `styles` | 可选样式文件；`pack` 时若存在会一并打入 zip（默认尝试 `styles.css`）。 |
| `pages` | 非空数组；`index.html` / `player.html`。CLI `validate` 会要求非空。 |
| `permissions` | 权限声明对象，见 [permissions.md](permissions.md)。 |
| `settings` | 可选设置 schema；声明后宿主启用 `bili.settings` 并在管理器插件卡片显示“设置”。 |

### 2.1 settings schema

`settings` 使用分组结构（参考 `plugins/jump/manifest.json`）：

```json
{
  "version": 1,
  "sourceStorageKey": "jump:config:v2",
  "groups": [
    {
      "id": "general",
      "label": "常规",
      "sections": [
        {
          "title": "行为",
          "description": "可选说明",
          "fields": [
            { "key": "autoSkip", "type": "boolean", "label": "自动跳过", "default": true },
            { "key": "hotkeys.toggle", "type": "text", "label": "打开面板", "default": "Alt+J" }
          ],
          "actions": [
            { "id": "clear-cache", "label": "清除缓存" }
          ]
        }
      ]
    }
  ]
}
```

- 字段 `type` 支持：`boolean`、`number`、`text`、`password`、`textarea`、`select`、`options`、`tags`、`map`、`records`、`info`；完整 TypeScript 类型见 `@biliworkshop/sdk` 的 `PluginSettingsSchema`。
- 字段 `key` 支持点路径（如 `hotkeys.toggle`）；`default` 由宿主合并默认值并持久化到 `%APPDATA%\BiliWorkshop\data\<id>\settings.json`。
- `sourceStorageKey` 可选：首次读取时从旧版 `bili.storage` 的该 key 迁移设置。
- `actions` 声明命名操作（`id`/`label`/`confirm`/`input`/`autoRun`/`copyable` 等），由插件通过 `bili.settings.registerAction(id, handler)` 注册处理函数，管理器在设置弹窗中调用。
- 运行时 API（manifest 声明 `settings` 时提供）：

```ts
const values = await bili.settings.get<Record<string, unknown>>()
await bili.settings.update({ autoSkip: false })
const off = bili.settings.onChange((values) => { /* 设置变更广播 */ })
const removeAction = bili.settings.registerAction('clear-cache', () => '已清除')
```

## 3. CLI 工作流

先构建 CLI（根 `npm run build` 已包含）：

```powershell
npm run build -w @biliworkshop/cli
```

命令（`node packages/cli/dist/index.js <command>`，安装后 bin 名为 `bw-plugin`）：

| 命令 | 说明 |
| --- | --- |
| `new <目录>` | 创建插件模板（`manifest.json`、`src/renderer.ts`、`src/bili.d.ts`、`package.json`、`tsconfig.json`、`README.md`）；目录非空会拒绝。 |
| `build [目录]` | 用 esbuild 将 `src/renderer.ts`（或 `src/index.ts`）打包为 `manifest.entry`（默认 `renderer.js`）：IIFE、browser、`chrome108`。 |
| `validate [目录]` | 校验 `manifest.json`（id 正则、name/version、pages 非空、permissions 为对象）；不要求入口已存在。 |
| `pack [目录] [--out <目录>]` | 要求入口存在；默认生成 `dist/<id>-<version>.zip`，传 `--out` 时生成 `<目录>/<id>/<版本>/<id>-<version>.zip`。 |

打包内容（`pack`）：

- `manifest.json`、入口文件（`manifest.entry`）、可选 `styles`（`manifest.styles` 或 `styles.css`）；
- `assets/` 目录（如存在，递归打包）；
- 插件目录下存在的 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`README.md`。

构建细节：

- 每次 `build` 会在产物顶部加入确定性 banner，例如：

  ```js
  /*! Hello v0.2.0 | MIT | generated by @biliworkshop/cli; source: plugins/hello */
  ```

  GPL-3.0-only 插件会额外注明对应源码目录与许可文本位置；banner 不含时间戳或机器绝对路径，便于 `npm run check:renderer` 比较。

- 未声明 `permissions.antd: true` 时，`vue`/`antdv-next` 等依赖若被 `import` 会按普通 npm 依赖打包（体积大且可能不兼容）；需要 Vue/Ant 请声明 `antd` 权限。

## 4. Vue 3 + Antdv Next 运行时（`permissions.antd`）

在 `manifest.json` 中声明：

```json
{ "permissions": { "dom": true, "antd": true } }
```

行为：

1. 宿主 preload 在注入插件入口前，先向该插件的 isolated world 注入 `packages/ui-runtime/dist/ui-runtime.js`（`globalThis.__BILIWORKSHOP_UI__`）。
2. CLI 构建时把以下模块映射到运行时对象（插件产物**不内联** Vue/Antdv Next）：

   | 插件源码 `import` | 运行时来源 |
   | --- | --- |
   | `vue` | `__BILIWORKSHOP_UI__.vue` |
   | `antdv-next` | `__BILIWORKSHOP_UI__.antd` |
   | `@antdv-next/icons` | `__BILIWORKSHOP_UI__.icons` |
   | `@antdv-next/cssinjs` | `__BILIWORKSHOP_UI__.cssinjs` |
   | `dayjs` | `__BILIWORKSHOP_UI__.dayjs` |
   | `@biliworkshop/ui` | `__BILIWORKSHOP_UI__.createAntApp` |

3. 如果运行时缺失（例如宿主版本过旧或未声明 `antd`），插件访问这些模块会抛出明确错误：`BiliWorkshop Ant UI runtime is not available. Add "permissions": { "antd": true } to manifest.json and reload the page.`

### 4.1 `createAntApp`

`@biliworkshop/ui` 导出 `createAntApp(shadowRoot, render, options?)`：

```ts
import { h, ref } from 'vue'
import { Button, TimePicker } from 'antdv-next'
import { createAntApp } from '@biliworkshop/ui'

const mountId = window.bili.dom.mount()            // 需要 permissions.dom
const shadow = document.getElementById(mountId)!.shadowRoot!
const count = ref(0)

const ant = createAntApp(
  shadow,
  () => h('div', { style: { padding: '12px' } }, [
    h(Button, { type: 'primary', onClick: () => ant.message.success('已保存') }, () => `点击 ${count.value}`)
  ]),
  { theme: 'auto' } // 'auto' | 'light' | 'dark'，默认跟随宿主浅色/深色
)

window.bili.host.onDispose(() => ant.unmount())
```

- 返回值 `AntAppHandle`：`{ app, message, modal, notification, container, overlay, unmount }`。
- 内部使用 `StyleProvider container={shadowRoot}` 将 Ant CSS-in-JS 样式注入插件自己的 Shadow Root；`ConfigProvider` 使用中文（`zh_CN`）、宿主配色（读取客户端 CSS 变量并跟随深浅色）与 `getPopupContainer` 指向 Shadow Root 内的 `.bw-ant-overlay`；`AntApp` 的 `message` / `modal` / `notification` 绑定到该 overlay，弹层不会落到客户端 `document.body`。
- 可选 `options.mountTarget` / `options.overlay` 复用已有容器；默认创建 `<div class="bw-ant-app">` 与 `<div class="bw-ant-overlay">` 并追加到 `shadowRoot`。
- `unmount()` 会卸载 Vue 应用、停止主题监听并移除默认创建的容器；请在 `bili.host.onDispose` 中调用。
- `TimePicker` 等弹出层组件在 Shadow DOM overlay 内渲染；动画/过渡遵循 `prefers-reduced-motion`（插件可在自身样式中补充降级规则）。

空降助手（`plugins/jump`）是完整示例：`plugins/jump/src/renderer.ts` 多处调用 `createAntApp`，`plugins/jump/src/ui.ts` 使用 Antdv Next 组件（含 `TimePicker`）并保持样式在 Shadow DOM 内。

## 5. Legacy 宿主 UI 桥（`bili.ui`）

旧版插件可通过 `permissions.ui: true` 使用宿主提供的 UI 桥（已标记 `@deprecated`，新插件请使用 `permissions.antd` + `createAntApp`）：

- `bili.ui.toast(message, { duration?, action?: { label, onClick } })`：宿主 Ant Message。
- `bili.ui.dialog(options)`：宿主 Ant Modal / 面板，支持 `actions`、`headerActions`、`position`、`storageKey`、`content`（声明式 `HostUiNode` 组件树）、`onAction`/`onClose`/`onReady` 等；返回句柄（`show`/`hide`/`close`/`destroy`/`update`/`setContent` 等）。
- `bili.ui.notify(options)` / `bili.ui.closeNotify(key)`：宿主 Ant Notification（默认 `bottomLeft`）。
- 宿主在 `#biliworkshop-host-ui`（open ShadowRoot）内用 Vue 3 + Antdv Next 渲染这些 UI；`content` 的 `HostUiNode` 支持布局/排版/展示/表单/图标等组件（完整列表见 `@biliworkshop/sdk` 的 `HostUiNode` 注释）。
- 插件销毁时，preload 会自动关闭该插件创建的通知与对话框。

## 6. 生命周期与热更新

- `bili.host.onDispose(callback)`：注册插件禁用/更新/卸载时的清理回调，按注册逆序执行；返回取消注册函数。
- Preload 自动清理：`bili.dom.mount` 创建的挂载点、`bili.ui` 的 toast/notification/dialog、`bili.player.on` 与 `bili.events.on` 的定时器、`bili.settings.onChange` 监听与 `registerAction` 动作。
- 若插件未注册任何 `onDispose` 回调，禁用/更新/卸载时会自动刷新所在页面作为兜底（`location.reload()`）。
- 热注入：Host 在安装/启停/卸载/开发目录变化后广播 `biliworkshop:plugins:changed`；Preload 串行同步插件列表，按 `version`/`rev`（manifest 与入口文件的 mtime/size 指纹）/目录 diff，新增/启用直接注入新 isolated world，更新/禁用/卸载先清理再按需重新注入。
- 页面切换/导航：`bili.events.on('navigate', callback)` 轮询 URL 变化（约 500 ms）；`bili.player.on('timeupdate' | 'play' | 'pause' | 'durationchange', callback)` 同样以轮询方式转发。
- 开发模式：把插件目录放到 `%APPDATA%\BiliWorkshop\plugins-dev\<id>\`（包含 `manifest.json` 与入口），Host 监听该目录变化并触发热切换；生产环境不远程加载代码。

## 7. 本地调试与日志

- 日志文件：`%APPDATA%\BiliWorkshop\logs\preload.log`、`host.log`、`plugins\<id>.log`；插件内使用 `bili.host.log(...)` 写入插件日志。
- 管理器“详情抽屉”可查看插件最近日志；“设置”页可打开数据/日志/开发插件目录。
- 插件设置与存储位于 `%APPDATA%\BiliWorkshop\data\<id>\`（`settings.json` / `storage.json`）。
- 验证插件请使用客户端副本；不要直接改动真实安装目录。

## 8. 最小示例

`plugins/hello` 是 MIT 许可的最小示例（`manifest.json` + `src/renderer.ts` → `renderer.js`）：验证隔离世界无 Node、`bili.host.onDispose`、`bili.storage`、`bili.player.getManifest`、`bili.ui.toast`。构建：

```powershell
node packages/cli/dist/index.js build plugins/hello
node packages/cli/dist/index.js validate plugins/hello
node packages/cli/dist/index.js pack plugins/hello --out build/plugins
```

更完整的插件示例见 [plugins/jump/README.md](../plugins/jump/README.md)（GPL-3.0-only，基于上游移植/复刻）。
