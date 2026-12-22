# SDK

插件作者用的 TypeScript 类型包（`@biliworkshop/sdk`，MIT 许可，仅类型，无运行时）。

```ts
import type { BiliApi, PluginManifest, PluginSettingsSchema } from '@biliworkshop/sdk'

// 插件运行在隔离世界，window.bili 由 preload 注入
window.bili.host.log('hello')
const manifest: PluginManifest = { ... }
```

## 构建

```powershell
npm run build -w @biliworkshop/sdk
```

`build` 执行 `tsc` 并通过 `postbuild.mjs` 复制 `src/ui-runtime.d.ts` 到 `dist/`，并在 `dist/index.d.ts` 顶部加入 `/// <reference path="./ui-runtime.d.ts" />`。

产物 `dist/index.d.ts` + `dist/ui-runtime.d.ts`，包含：

- `PluginManifest` / `PermissionSet`（含 `antd`）/ `PluginSettingsSchema` 等 manifest 与设置表单类型；
- 设置字段/分组/操作：`PluginSettingField`、`PluginSettingBooleanField`、`PluginSettingOptionsField`、`PluginSettingTagsField`、`PluginSettingMapField`、`PluginSettingRecordsField`、`PluginSettingInfo`、`PluginSettingAction` 等；
- `BiliApi`：`host`（含 `onDispose`）/ `player` / `dom` / `ui`（legacy 宿主 UI 桥 `HostUiNode`、对话框、通知、toast）/ `settings` / `storage` / `http` / `events` / `clipboard`；
- `declare global { interface Window { bili: BiliApi } }`；
- `ui-runtime.d.ts`：`@biliworkshop/ui` 的 `createAntApp`、`CreateAntAppOptions`、`AntAppHandle`、`AntThemeMode` 与 `globalThis.__BILIWORKSHOP_UI__` 运行时类型。

## 说明

- 类型以当前实现为准；`biliBridgePc` 白名单、商店 registry/签名相关类型后续补充。
- 插件运行时（`vue`/`antdv-next` 等）不由此包提供；声明 `permissions.antd: true` 后由宿主注入。详见 [docs/plugin-development.md](../../docs/plugin-development.md)。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）。
