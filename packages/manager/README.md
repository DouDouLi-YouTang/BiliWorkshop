# Manager

客户端内插件市场 UI（`@biliworkshop/manager`，MIT 许可）。Vue 3 + Vite + Tailwind CSS v4 + Antdv Next 1.8。以库形式导出 `mountManager(shadowRoot, bridge)`，由 preload 挂载到 Shadow DOM；不依赖客户端页面自带组件类。

## 开发

```powershell
npm run dev -w @biliworkshop/manager        # http://127.0.0.1:1430，mock 数据
npm run build -w @biliworkshop/manager      # dist/index.js + dist/style.css
npm run typecheck -w @biliworkshop/manager
```

根 `npm run build` 会通过 `@biliworkshop/preload` 的构建先构建本包；也可在仓库根执行 `npm run typecheck` 覆盖全部 workspace。

预览参数：`?theme=light|dark`、`?tab=installed|store|settings|about`。

## 集成

- `preload` 构建时先构建本包，再通过 `@biliworkshop/manager` 导入 `mountManager`，通过 `@biliworkshop/manager/style.css`（esbuild `.css=text`）拿到 CSS 文本并注入 Shadow DOM。
- 管理器首次打开面板时才挂载（`embedded-manager.ts`），避免在客户端每个页面启动时初始化组件库与主题样式。
- 特权桥 `ManagerBridge` 由 preload 提供，连接到 host IPC：`plugins:list` / `set-enabled` / `uninstall` / `pick-install`、`settings:get` / `settings:update`、`manager:versions` / `plugin-log` / `open-data` / `open-logs`、`store:catalog` / `store:prepare-install` / `store:commit-install` / `store:rollback` / `store:open-report` / `store:open-external`；`copyText`、`paths`、`close`、`runPluginSettingAction` 以及插件设置操作调度由 preload 实现。
- Antdv Next 通过 `StyleProvider :container="shadowRoot"` 把 CSS-in-JS 样式注入 Shadow Root；弹层统一挂到 Shadow Root 内的 `.bw-overlay-root`，不落到客户端 `document.body`。
- 使用 `ConfigProvider` + `App.useApp()` 提供主题和 `message` / `modal`；不使用拿不到上下文的静态 `message.xxx` / `Modal.confirm`。
- 主题：从客户端 `--bg1/--bg2/--bg3`、`--text1/2/3`、`--line_*`、`--brand_blue` 解析配色，映射成 Antdv Next Design Token，并监听深浅色变化动态切换 `defaultAlgorithm` / `darkAlgorithm`。主色保持 B 站蓝，不使用 Ant Design 默认蓝。
- Vue 使用 runtime-only production 构建，随 preload bundle 打包。当前产物：`dist/index.js` 约 2.8 MB、`dist/style.css` 约 41 KB；`packages/preload/dist/index.js` 约 1.75 MB，另有 `dist/ui-runtime.js` 约 3.19 MB（供 `permissions.antd` 插件注入）。

## 界面

- **桌面端专用**：只面向 Windows 客户端桌面内容区（建议宽度 ≥ 920px），不写移动端断点，`index.html` 也不保留移动端 viewport。
- **顶栏**：哔哩工坊品牌、Antdv Next `Segmented` 导航（已安装 / 商店 / 设置 / 关于，已安装带数量）、安装 zip、刷新、数据目录、日志目录、关闭。
- **已安装**：`Input` 搜索、`Segmented` 状态筛选（全部 / 已启用 / 已禁用 / 开发插件）、`Card` 卡片网格、`Skeleton` 加载、`Alert` 错误、`Empty` 空态；卡片包含封面、来源与启用状态、作者、描述、`Tag` 权限、`Switch` 启用开关、按 manifest 声明出现的“设置”、详情与卸载。
- **插件设置**：`PluginSettingsModal` 根据 manifest `settings` 声明渲染 `Tabs` / `Form` / `Switch` / `InputNumber` / `Input` / `Select` / `Table` / `Popconfirm` / `Alert` 等 Ant 组件；字段自动保存，操作按钮调用插件注册的命名操作，设置变更由 Host 向所有插件页面广播。
- **封面**：空降助手（`biliworkshop.jump`）的生产封面由 host 读取 `plugins/jump/manifest.json` 的 `icon`（`assets/LogoSponsorBlocker.svg`，GPL-3.0 资产，仅位于 `plugins/jump`）转为 data URL 提供；管理器包本身为 MIT，不包含 GPL 资产，开发预览 mock 使用原创 MIT 占位图 `src/assets/jump-preview.svg`。Hello 使用专属矢量封面；其他插件按 `id:name` 哈希确定性生成渐变封面 + 名称首字；若 manifest 提供 data URL 形式的 `icon` 会优先显示。
- **详情抽屉**：Antdv Next `Drawer`（固定 480px 桌面宽度），含权限中文说明与域名列表（`*` 标为高风险）、适用页面、`Descriptions` 详情、最近日志（来自 `manager:plugin-log`）、`Switch` 启用开关与卸载。
- **商店**：`biliworkshop社区` / `未审核` 两个标签的统一列表、搜索（名称/描述/npm 包名/关键词）、排序（社区置顶 → `updatedAt` 倒序）、来源与回退提示、置灰禁装及原因、可更新/回滚标记、详情抽屉（权限、apiVersion、仓库、sha256、举报、npm 链接）；未审核插件安装/更新前弹出权限逐条确认弹窗（`StoreConsentModal`），并展示新旧版本、来源仓库、sha256；自定义镜像设置保存在 `localStorage`（`biliworkshop.manager.storeMirrors`）；保留“安装本地 zip”入口。
- **设置**：Host / 客户端 / Electron 版本、数据/日志/开发插件目录（复制与打开）、`Ctrl+Shift+B` 快捷键说明。
- **关于**：工坊介绍、非官方声明、MIT 许可与技术栈（Vue 3 · Antdv Next · Tailwind CSS）。
- **交互**：卸载使用 `App.useApp().modal` 确认，操作结果使用 `App.useApp().message` 提示；Tab 持久化到 `localStorage`（`biliworkshop.manager.tab`），首次默认“已安装”。
- **关闭**：`Drawer` / `Modal` 使用组件库自带 Esc 和遮罩关闭；切换 Tab、路由或点击其他侧栏菜单时收起详情与设置弹窗。
- **侧栏联动**：管理器打开时“哔哩工坊”入口复用 B 站侧栏的选中着色，并抑制原路由入口高亮；点击其他侧栏菜单先关闭工坊再导航。
- **主题层级**：管理器与 Ant 弹层共用单一 Shadow DOM 层级容器，运行时识别 B 站夜间模式水波纹覆盖层并让位，在波纹完成后再切换工坊配色。

## 已验证

- 浏览器 mock 预览（桌面视口 1440×900、1280×800、1000×700，浅色/深色）：四个 Tab、搜索与筛选、开关、详情抽屉、卸载确认、日志滚动、空态均正常，无横向溢出。
- 模拟客户端面板区域（`left:64px; top:76px; right:0; bottom:0`）：Drawer / Modal / Tooltip / message 均限制在面板内，不跑到标题栏或客户端页面。
- 运行中主题切换（宿主 CSS 变量变化）：Antdv Next Design Token、卡片和文字同步切换深浅色。
- 已验证 Shadow DOM 内样式注入和弹层挂载，不依赖客户端内部组件类。
- 真实客户端（Chromium 108）验证待重新执行。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）。
