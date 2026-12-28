# Registry（早期草案，已废弃）

> 本目录的 `schema.json` 与 `example-index.json` 是最初的 M2 草案（签名、GitHub Release zip、投稿审核等），已被当前的独立 registry 仓库方案取代，**不再作为实现依据**，仅作历史参考保留。

## 当前定稿方案

商店只分两个区：`biliworkshop社区`（BiliWorkshop 维护）与 `未审核`（第三方自助发布、自动收录）。registry 放在**独立仓库**中，初始模板见 [registry-starter/](../registry-starter/README.md)：

- `registry.json` — 社区区，手工登记（hello、jump 等）；
- `community.json` — 未审核区，GitHub Actions 定时抓 `topic:biliworkshop-plugin` 生成；
- `scripts/` — 校验与生成脚本；
- `.github/workflows/update-community.yml` — 每小时抓取并发布 GitHub Pages。

要点：

- 所有插件都从 npm 安装（优先 npmmirror）；
- 首版只做 `sha256` 校验，**不做索引签名**（sha256 只能防下载损坏，不能防止镜像篡改）；
- manifest 的 `biliworkshop.*` 命名空间保留给社区插件；
- 未审核插件安装前必须弹出权限清单逐条确认，默认手动更新。

客户端商店链路（M2）已实现：管理器“商店”Tab 提供 `biliworkshop社区` / `未审核` 两个标签、搜索排序、置灰禁装、详情抽屉与权限逐条确认弹窗，详见 [docs/publishing.md](../docs/publishing.md) 的“商店、索引与校验”一节。
