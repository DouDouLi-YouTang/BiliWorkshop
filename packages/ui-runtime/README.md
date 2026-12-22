# UI Runtime

插件隔离世界用的 Vue 3 + Antdv Next 运行时（`@biliworkshop/ui-runtime`，MIT 许可）。

## 作用

当插件 `manifest.json` 声明 `permissions.antd: true` 时，宿主 preload 在注入插件入口前把本包产物 `dist/ui-runtime.js` 注入该插件的 isolated world，暴露 `globalThis.__BILIWORKSHOP_UI__`：

```ts
{
  vue,        // vue
  antd,       // antdv-next
  icons,      // @antdv-next/icons
  cssinjs,    // @antdv-next/cssinjs
  dayjs,      // dayjs
  zhCN,       // antdv-next/locale/zh_CN
  createAntApp
}
```

CLI 构建插件时会把 `vue`、`antdv-next`、`@antdv-next/icons`、`@antdv-next/cssinjs`、`dayjs`、`@biliworkshop/ui` 映射到该运行时，因此插件产物不内联 Vue/Ant 组件库。

## `createAntApp`

`createAntApp(shadowRoot, render, options?)` 在插件自己的 Shadow DOM 中挂载 Vue 3 应用：

- `StyleProvider container={shadowRoot}`：Ant CSS-in-JS 样式注入该 Shadow Root；
- `ConfigProvider`：`zh_CN` 语言包、跟随宿主 CSS 变量的浅色/深色主题（`theme: 'auto' | 'light' | 'dark'`，默认 `auto`）、`getPopupContainer` 指向 Shadow Root 内的 `.bw-ant-overlay`；
- `AntApp`：`message` / `modal` / `notification` 绑定到 overlay，弹层不落到客户端 `document.body`；
- 返回 `{ app, message, modal, notification, container, overlay, unmount }`；`unmount()` 卸载应用、停止主题监听并移除默认创建的容器。

详细用法与示例见 [docs/plugin-development.md](../../docs/plugin-development.md)。

## 构建

```powershell
npm run build -w @biliworkshop/ui-runtime   # 执行 node build.mjs，生成 dist/ui-runtime.js
```

根 `npm run build` / `npm run build -w @biliworkshop/preload` 会触发本包构建；`npm run clean` 会清理 `dist/`。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）。
