# Host

客户端主进程宿主（`@biliworkshop/host`，MIT 许可）。由 asar bootstrap 在客户端主进程启动时 `require`，注册 `ipcMain` 处理器。

## 已实现

- 扫描 `%APPDATA%\BiliWorkshop\plugins\*`（已安装）与 `%APPDATA%\BiliWorkshop\plugins-dev\*`（开发，覆盖同 id）下的 `manifest.json`，校验 id/name/entry，读取 `pages`、`permissions` 与 `settings` schema。
- 插件启用状态：`%APPDATA%\BiliWorkshop\plugins-state.json`（默认启用）。
- 插件存储：`%APPDATA%\BiliWorkshop\data\<id>\storage.json`；插件设置：`%APPDATA%\BiliWorkshop\data\<id>\settings.json`（按 manifest `settings` 默认值合并；支持 `sourceStorageKey` 从旧存储迁移）。
- 插件日志：`%APPDATA%\BiliWorkshop\logs\plugins\<id>.log`；宿主日志：`logs\host.log`。
- 网络（`bili.http`，见 `src/http-policy.ts`）：按 manifest `permissions.network` 做域名白名单（精确域名或子域），使用 Electron `net.request` + 客户端默认 session（`useSessionCookies: true`，会复用客户端登录会话），响应上限 8 MB：
  - 默认仅允许 HTTPS；`http:` 仅允许回环地址 `localhost`/`127.0.0.1`/`[::1]`；
  - 重定向使用 `redirect: 'manual'`，逐跳重新校验协议/域名白名单，最多 5 跳并检测循环；
  - 响应头过滤 `set-cookie`、`set-cookie2`、`cookie`，不向插件暴露 cookie；
  - `["*"]` 通配权限仅官方 `biliworkshop.*` 插件可访问任意 HTTPS 域名；非官方插件只能在显式域名列表内请求（或收到需显式声明域名的错误）；
  - 拒绝请求记录到 `host.log`（不记录 cookie）。
- zip 安装/卸载：校验 `.zip` 扩展名、拒绝 `..`/绝对路径/盘符条目与超过 50 MB 的解压体积；解压到临时目录 → 校验 manifest/入口 → 复制到 `%APPDATA%\BiliWorkshop\plugins\<id>`；支持文件选择对话框。
- 插件变更广播：安装/启停/卸载成功后向所有 webContents 发送 `biliworkshop:plugins:changed`（带 `{ reason, pluginId }`）；插件记录带 `rev` 指纹（entry 与 manifest 的 mtime/size），供 preload 识别同版本覆盖更新。
- dev 热加载：监听 `plugins-dev`，防抖后广播 `plugins:changed`，由 preload 决定热切换或兜底刷新页面。
- 管理器 IPC：插件列表、启停/安装/卸载、版本、打开数据/日志目录、读取插件日志、读取/更新插件设置、插件日志写入、存储读写。
- 商店（M2）：
  - manifest `apiVersion` 兼容判断（`api-version.ts`）：不支持的 `apiVersion` 的插件不加载（本地/dev/zip/商店一致），商店列表置灰禁装并提示原因；
  - 本地黑名单（`blacklist.ts`，随版本发布的内置列表）：命中即拒绝安装/更新/加载；
  - 索引拉取（`store-config.ts` / `store-fallback.ts` / `store-http.ts`）：GitHub 官方源（Pages / raw）→ 内置公共镜像（jsDelivr 多个节点）→ 用户自定义镜像 → App 内置快照；只读静态 JSON，不调 GitHub API；
  - npm tarball 安装（`store-npm.ts` / `tar.ts`）：npmmirror 优先、回退 registry.npmjs.org；校验 `sha256`、`id`（`biliworkshop.*` 仅社区区）、manifest `id`/版本/`apiVersion` 与索引一致；
  - 两阶段安装：`prepare` 下载校验并返回预览（权限清单、旧版本、sha256），`commit` 时未审核插件要求逐条确认全部权限；社区插件由商店刷新自动更新；未审核插件手动更新，旧版本备份到 `cache\backups\` 最多 3 份，支持 `rollback`；
  - 商店状态持久化到 `%APPDATA%\BiliWorkshop\cache\store-state.json`；
  - 举报跳转 GitHub 新建 issue（带插件 id/版本/仓库），外部链接仅允许 github.com / www.npmjs.com / registry.npmmirror.com。
- 幂等注册：同一进程重复加载不会重复挂 handler。

## IPC 通道

- `biliworkshop:plugins:list` / `refresh` / `set-enabled` / `install-zip` / `pick-install` / `uninstall`
- `biliworkshop:plugins:changed`（主进程 → 渲染进程广播）
- `biliworkshop:storage:get` / `set` / `remove` / `keys`
- `biliworkshop:settings:get` / `update`；`biliworkshop:settings:changed`（广播）
- `biliworkshop:http:fetch`
- `biliworkshop:log`（插件日志）
- `biliworkshop:manager:versions` / `open-data` / `open-logs` / `plugin-log`
- `biliworkshop:store:catalog` / `store:prepare-install` / `store:commit-install` / `store:rollback` / `store:open-report` / `store:open-external`

## 构建

```powershell
npm run build -w @biliworkshop/host
```

产物 `dist/index.js` 由安装器在编译期嵌入，运行时写入 `%APPDATA%\BiliWorkshop\host\host.js`。

## 待办 / 已知边界

- `biliBridgePc` 白名单桥接（preload 侧）。
- 插件 ID/入口路径的完整规范化与根目录包含检查加固（当前仅做字符集、zip 条目与入口存在性校验）。
- 更细的权限校验与审计。
- 索引签名（Ed25519）与远端黑名单（设计上不做）；独立 registry 仓库发布后在 `store-config.ts` 填写真实镜像地址并更新 `store-snapshot.ts` 内置快照。

## 许可

MIT（见根 [LICENSE](../../LICENSE)）；`plugins/jump` 插件为 GPL-3.0-only，本包不包含其代码/资产。
