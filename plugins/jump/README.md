# 空降助手（`biliworkshop.jump`）

v0.4.1，运行在客户端 `index.html` 与 `player.html`。界面全部使用 Vue 3 渲染函数 + Antdv Next 组件，直接运行在插件自己的 Shadow DOM 中（`manifest.json` 声明 `permissions.antd: true`，Vue/Ant 运行时由宿主 preload 注入 `globalThis.__BILIWORKSHOP_UI__`，插件构建产物不内联组件库）。功能与原始图标基于 [BilibiliSponsorBlock/plugin](https://github.com/BilibiliSponsorBlock/plugin)（GPL-3.0-only）移植/复刻并适配 BiliWorkshop 插件运行时；与上游的差异见“已知边界”。

## 来源与许可

- **许可证**：本插件目录遵循 **GNU GPL v3（GPL-3.0-only）**，完整许可见 [`LICENSE`](LICENSE)；根仓库其余部分（除本目录外）仍为 MIT。GPL 仅授予版权许可，不授予 Bilibili/哔哩哔哩/小电视商标权；本项目与哔哩哔哩官方无隶属关系。
- **上游项目**：[BilibiliSponsorBlock/plugin](https://github.com/BilibiliSponsorBlock/plugin)（GPL-3.0-only）。原图标 `assets/LogoSponsorBlocker.svg` 直接复制自上游 `public/icons/`，未重画；其余资产逐项来源见 `THIRD_PARTY_NOTICES.md`。
- **修改声明**：本插件为适配 BiliWorkshop 插件运行时对上游功能/界面/数据访问方式进行了修改（2026-12-20）；修改说明、第三方资产逐项来源与署名（含上游贡献者）见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
- **对应源码**：`plugins/jump/src/` 为对应源码（TypeScript）；`plugins/jump/renderer.js` 由源码构建生成并带许可 banner。

## 功能

### 跳过与播放器

- 分类与动作：`sponsor`、`selfpromo`、`exclusive_access`（整片）、`interaction`、`poi_highlight`、`intro`、`outro`、`preview`、`padding`、`filler`、`music_offtopic`、`jumpscare`（静音）、`aigc_voiceover/script/video/overall`（整片）。
- 每个分类支持：自动、手动提示、仅标记、关闭。
- 自动跳过（`autoSkip` 默认开启，可在设置中关闭为仅手动提示）、手动跳过、倒计时提示卡片、撤销、点赞/点踩、忽略、提示堆叠、悬停暂停查看。
- 静音片段自动静音并恢复原状态。
- 倍速跳过（1.1–16x 可配置），可取消或改为直接跳过。
- 高能时刻（POI）跳转，`Alt+H` 跳到下一个高能点。
- 原生进度条分类颜色标记、面板预览时间线（可点击跳转）。
- 白名单、UP 主片头跳过规则、赞助商正则规则、最短片段时长、拖动进度条处理策略。
- 自定义快捷键：`Alt+J` 面板、`Alt+S` 跳过、`Alt+Z` 撤销、`Alt+U` 提交、`Alt+H` 高能点。

### 数据源

优先级：社区服务器/镜像 → AI 字幕 LLM 语义（可选）→ AI 字幕规则 → 本地弹幕（seg.so + list.so XML 回退）。

- 社区查询：`SHA-256(BVID)` 前 4 位哈希、全分类/全动作查询、`cid` 过滤、12 小时本地缓存。
- 服务器：主服务器 + 多镜像回退；支持从 `nkbe.top` 官方节点列表刷新（仅接受 HTTPS、无内嵌凭据、域名限定 `nkbe.top`/`prts.cc`/`mugendaimewtype.com` 及其子域、去重、最多 8 个，非法条目忽略并写日志）、手动配置。
- 搬运视频联动：绑定原视频 BV 后按原视频查询；首页描述区自动发现原视频 BV 并提供一键绑定。
- 首页缩略图：为可见视频卡片懒加载并显示社区分类标签。

#### 隐私与数据范围

- 不收集遥测，不读取/保存 B 站账号 Cookie。
- 社区**查询**只发送 BVID 的 SHA-256 前 4 位哈希与分类/动作参数（及 `cid` 本地过滤）。
- **投票**会按上游协议发送匿名 `userID`；**提交片段**会发送原始 BVID、`userID` 与提交内容；**整片标签**提交同理。`userID` 为本地随机生成，不与 B 站账号关联，但会随这些写操作离开客户端。
- **WebDAV 备份/恢复**与**配置导出/导入**（`JSON`）包含设置与本地 `userID`；设置可能包含 `llmApiKey`、`webdav.password` 等敏感字段，请妥善保管备份文件与 WebDAV 凭据，不要公开分享。
- AI 字幕 LLM 语义默认关闭，仅在使用者开启后把字幕文本发送到其自行填写的 endpoint，API Key 仅保存本地；本地 AI 字幕获取需要客户端登录会话（经 `bili.http`），但插件不直接读取 cookie。
- 日志：`bili.host.log` 写入插件日志，投票失败响应体会截断摘要记录；请勿在描述/设置中写入敏感信息。

### 社区工具

- 提交片段：分类选择、起点/终点使用 Ant `TimePicker`（`HH:mm:ss`，弹层渲染在插件 Shadow DOM overlay 内，可从当前时间快速填充并预览播报）、描述；整片类分类自动填满全视频。
- 投票：顶 / 踩（UUID 片段）；高能点通过提交 `poi_highlight` 创建。
- 投票接口对齐上游：`UUID/userID/type` 查询参数（`type=1` 点赞、`type=0` 点踩），单节点写请求、不跨镜像重放，成功后清理当前视频缓存并刷新票数。
- 本地贡献统计：跳过片段数、累计节省时间，可清零。
- 草稿/未提交列表：当前版本提交前通过预览确认，不持久化未提交草稿；后续可继续补全。
- WebDAV 备份/恢复（PUT/GET JSON + Basic Auth）。
- 配置导出/导入 JSON、复制到剪贴板。

### 设置与界面

- 精选视频页与独立播放器统一把入口放进当前可见播放器的原生控制栏（弹幕开关左侧），图标尺寸与间距跟随相邻弹幕开关；控制栏暂不可用时只隐藏并等待重试，不再回退屏幕右侧固定图标，也不会插到控制栏最左侧。
- 首页列表、动态、设置等没有播放视频的页面优先插入 B 站右侧悬浮按钮组的第一位（Shadow DOM 内 Ant Button，保留原生尺寸/背景/边框/圆角/阴影与状态圆点）；页面没有该按钮组时才回退右下角跟随主题的固定定位 Ant Button。
- 设置统一在哔哩工坊插件卡片的“设置”入口中修改，使用 Ant 组件渲染五个标签：分类、规则、名单、数据、关于。
- 设置由 Host 独立保存（`%APPDATA%\BiliWorkshop\data\biliworkshop.jump\settings.json`），统计与缓存与设置分离；修改后会实时广播到首页和播放页，无需重启。
- 播放页工作台与提交片段对话框为 Ant Modal，非模态面板外可穿透操作页面；支持标题栏拖动、视口夹紧、双击复位、位置记忆（`localStorage`），打开/关闭时从触发按钮位置缩放展开/收回；动画在 `prefers-reduced-motion: reduce` 时降级。
- 提示卡片使用 Ant Notification（`bottomLeft`，含投票/撤销等 Ant Button），toast 使用 Ant Message；弹层/消息容器挂载在插件自己的 Shadow DOM overlay 中，不落到页面 `document.body`。
- 全部使用 Shadow DOM，不污染客户端 DOM；不再使用宿主 `bili.ui.dialog/notify/toast` 桥（legacy 桥仍由宿主提供，但本插件已不依赖）。
- 仅桌面端布局，不做移动端适配。

## 已知边界

- 原仓库的浏览器扩展后台/弹窗/选项页没有直接对应物：请求与缓存改由 `bili.http` + `bili.storage` 在插件页完成。
- 与原上游的差异/尚未移植的原仓库外围功能：章节投票、评论区/动态赞助标记、缩略图完整批量标签接口、扩展自更新与 Wrapped 面板暂未完全移植；当前已实现首页缩略图分类标签与描述区搬运绑定，插件更新由 BiliWorkshop 的插件商店更新机制替代（社区插件随商店刷新自动更新，也可在插件市场手动更新）。
- WebDAV/投票/提交依赖上游社区服务端可用性；服务端不可用时保留本地回退和错误提示。
- LLM 默认关闭，字幕文本只发送到用户自行填写的 endpoint；真实第三方服务未在 CI 中验证。
- 隔离世界不是安全沙箱；插件可访问共享 DOM。GPL 仅授予版权许可，不授予上游/官方商标权。

## 构建与打包

先构建 CLI（仓库根 `npm run build` 会自动完成，或 `npm run build -w @biliworkshop/cli`）：

```powershell
# 仓库根目录
npm run build                 # 完整构建（含 CLI 与本插件）
npm run build:plugins         # 只构建 plugins/hello 与 plugins/jump（需已有 CLI dist）
npm run check:renderer        # 校验已提交的 renderer.js 与源码构建结果一致

node packages/cli/dist/index.js validate plugins/jump
node packages/cli/dist/index.js build plugins/jump
node packages/cli/dist/index.js pack plugins/jump --out build/plugins
```

或在 `plugins/jump` 目录执行（`package.json` 已声明脚本与 Vue/Antdv Next 依赖）：

```powershell
cd plugins/jump
npm run build
npm run pack
```

- 构建产物：`plugins/jump/renderer.js`（已提交，带确定性许可 banner；修改 `src/` 后请重新构建并提交，`npm run check:renderer` 会校验一致性）。
- 打包产物：`build/plugins/biliworkshop.jump/0.4.1/biliworkshop.jump-0.4.1.zip`（Release 资产，**不提交**；zip 内含 `manifest.json`、`renderer.js`、`assets/` 以及 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`README.md`）。`npm run pack` 已带 `--out ../../build/plugins`。
- 安装到 `%APPDATA%\BiliWorkshop\plugins-dev\`（开发热重载）或通过管理器“安装 zip”。
