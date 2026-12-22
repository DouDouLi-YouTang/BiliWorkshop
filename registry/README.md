# Registry

静态插件索引目录。**M2（商店数据链路/签名/镜像）尚未实现**：当前没有已发布索引、签名、校验脚本、镜像同步脚本或商店下载客户端逻辑；本地仅支持 zip 安装与开发目录热加载。

## 当前内容

- [`schema.json`](schema.json)：索引 `plugins.json` 的 JSON Schema（draft 2020-12）。字段包括 `id` / `name` / `version` / `description` / `author` / `license` / `homepage` / `repo` / `apiVersion` / `minHost` / `clientRange` / `permissions` / `versions[]`（含 `version`、`file`、`sha256`、`size`、`publishedAt`、`changelog` 等）；尚未实现的字段在 schema 中以 `x-status: "planned-m2"` 与“【M2 计划，尚未实现】”描述标注（`signature`、`url`、`revoked`、`revokedReason`、顶层内联 `signature`）。
- [`example-index.json`](example-index.json)：空的示例索引（`schemaVersion: 1`，`plugins: []`），可用于校验 schema。
- `plugins.json.sig`、签名/校验/镜像脚本、提交模板与 CI：**尚未创建**。

## 示例条目（示意，未发布）

```json
{
  "id": "biliworkshop.jump",
  "name": "空降助手",
  "version": "0.4.0",
  "description": "跳过赞助广告、片头片尾、三连提醒，支持多方数据源、提交投票、高亮与桌面工作台",
  "author": {
    "name": "BiliWorkshop; based on BilibiliSponsorBlock contributors",
    "homepage": "https://github.com/BilibiliSponsorBlock/plugin"
  },
  "license": "GPL-3.0-only",
  "homepage": "https://github.com/...",
  "repo": "https://github.com/...",
  "apiVersion": 1,
  "minHost": "0.1.0",
  "clientRange": ">=1.21.0 <1.22.0",
  "permissions": ["player", "dom", "storage", "ui", "antd", "clipboard", "network:*"],
  "versions": [
    {
      "version": "0.4.0",
      "file": "biliworkshop.jump-0.4.0.zip",
      "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
      "size": 0,
      "publishedAt": "2026-12-20T00:00:00Z",
      "changelog": "首个公开测试版"
    }
  ]
}
```

> 上述 `sha256`/`size` 为占位符；真实值需由 CI 在打包后计算。`versions[].signature`、`versions[].url`、`revoked` 等字段属于 M2 计划，当前不会生成或消费。

## 计划中的工作流（M2，尚未实现）

1. **索引生成**：CI 读取提交的插件元数据与打包产物，校验 `manifest.json`、`id` 唯一、版本递增、`pages`/权限合法，计算 `sha256` 与 `size`，生成 `plugins.json`。
2. **签名**：CI 用 Ed25519 私钥对规范化后的索引/版本数据签名，生成 `plugins.json.sig`（离线保管私钥；当前仓库不含任何私钥）。Host 内置公钥验签。
3. **分发与镜像**：zip 作为 GitHub Release 资产；`plugins.json` 与 zip 同步到 Cloudflare R2/Pages 镜像；客户端配置主源 + 镜像列表，主源失败按顺序回退。
4. **客户端校验**（计划顺序）：验签 → `schemaVersion`/版本范围（`minHost`/`clientRange`）→ 下载 zip → 校验 `size`/`sha256` → 解压（拒绝 `..`/绝对路径/超 50 MB）→ 安装。镜像被篡改时签名/哈希校验失败，不信任单个镜像。
5. **撤销**：条目/版本标记 `revoked` + `revokedReason`；客户端提示并禁用，需在商店/安装条款中说明；恶意插件可强制禁用。
6. **审核**：作者向独立的 registry 仓库提 PR（元数据 + 公开源码 + Release 资产）；CI 从公开源码构建或验证产物一致性、检查权限合理性、禁止远程加载代码/混淆/`eval`/`new Function`/遥测/绕过付费或授权校验；人工审核后合并并签名发布。
7. **命名空间**：`biliworkshop.*` 为官方插件保留；`network: ["*"]` 通配权限仅官方插件可用（Host 已按 `biliworkshop.` 前缀限制）。

在 M2 落地前，管理器“商店”Tab 仅为空态 + 本地 zip 安装入口，详见 [docs/publishing.md](../docs/publishing.md)。
