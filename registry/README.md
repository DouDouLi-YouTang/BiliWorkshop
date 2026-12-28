# Registry（早期草案，已废弃）

> 本目录的 `schema.json` 与 `example-index.json` 是最初的 M2 草案（签名、GitHub Release zip、投稿审核等），已被 [docs/plugin-store.md](../docs/plugin-store.md) 取代，**不再作为实现依据**，仅作历史参考保留。

## 当前定稿方案

商店只分两个区：`biliworkshop社区`（BiliWorkshop 维护）与 `未审核`（第三方自助发布、自动收录）。registry 放在**独立仓库**中，初始模板见 [registry-starter/](../registry-starter/README.md)：

- `registry.json` — 社区区，手工登记（hello、jump 等）；
- `community.json` — 未审核区，GitHub Actions 定时抓 `topic:biliworkshop-plugin` 生成；
- `scripts/` — 校验与生成脚本；
- `.github/workflows/update-community.yml` — 每小时抓取并发布 GitHub Pages。

要点：

- 所有插件都从 npm 安装（优先 npmmirror）；
- 首版只做 `sha256` 校验，**不做索引签名**（已知风险见 [docs/plugin-store.md](../docs/plugin-store.md) §4.4）；
- manifest 的 `biliworkshop.*` 命名空间保留给社区插件；
- 未审核插件安装前必须弹出权限清单逐条确认，默认手动更新。

在 M2 落地前，管理器“商店”Tab 仅为空态 + 本地 zip 安装入口。
