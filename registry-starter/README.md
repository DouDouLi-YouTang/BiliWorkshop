# biliworkshop registry

BiliWorkshop 插件商店的索引仓库（独立仓库，不放在主程序仓库里）。

## 目录

- `registry.json` — 社区区（`biliworkshop社区`）手工登记，只放 BiliWorkshop 自己维护的插件。
- `community.json` — 未审核区索引，GitHub Actions 自动生成，**不要手改**。
- `scripts/validate-registry.mjs` — 校验 `registry.json`。
- `scripts/build-community.mjs` — 抓 `topic:biliworkshop-plugin` → 核对 4 条门槛 → 生成 `community.json`。
- `.github/workflows/update-community.yml` — 每小时跑一次 + 手动触发，生成后发布到 GitHub Pages。

## 首次启用

1. 把本目录作为独立仓库的根目录 push 上去（建议仓库名 `biliworkshop-registry`）。
2. 把 `registry.json` 里的 `<TODO: ...>` 占位符填好（npmPackage / sha256 / description / repository），再跑 `node scripts/validate-registry.mjs` 确认通过。
3. 仓库 Settings → Pages → Source 选 **GitHub Actions**。
4. Actions 里手动跑一次 `update-community`，确认 `community.json` 生成成功。
5. 索引地址（Pages）：
   - `https://<owner>.github.io/<repo>/registry.json`
   - `https://<owner>.github.io/<repo>/community.json`

## 未审核区收录门槛（4 条全满足才收录）

1. 公开 GitHub 仓库，根目录有 `LICENSE`；
2. 仓库 topics 含 `biliworkshop-plugin`；
3. npm 包的 `repository` 指回这个 GitHub 仓库；
4. 仓库根目录有合法 `manifest.json`（`id` 不能以 `biliworkshop.` 开头）和入口文件。

## 需要按项目实际调整的一处

`build-community.mjs` 的 `pickEntry(manifest)` 默认依次读 `entry` / `main` / `entryPoint` 找入口文件。
如果 BiliWorkshop 的 manifest 入口字段叫别的名字，改 `pickEntry()` 这一处即可（代码里已标 `TODO`）。

## 本地试跑

```bash
GITHUB_TOKEN=ghp_xxx node scripts/validate-registry.mjs
GITHUB_TOKEN=ghp_xxx node scripts/build-community.mjs
```
