# 文档

BiliWorkshop 开发者与用户文档入口。

> 非官方项目，与哔哩哔哩无隶属关系；修改官方客户端可能违反其用户协议，风险自负。仓库根目录及除 `plugins/jump` 外的代码为 MIT，`plugins/jump` 为 GPL-3.0-only（见 [LICENSE](../LICENSE) 与 [plugins/jump/LICENSE](../plugins/jump/LICENSE)）。本项目不绕过付费内容、DRM、登录或授权校验，不分发官方客户端文件。

## 指南

- [快速开始](getting-started.md)：环境要求、安装依赖、构建、类型检查、测试、清理、安装器构建与运行流程。
- [插件开发](plugin-development.md)：插件目录结构、manifest、CLI、`permissions.antd` 与 Vue 3 + Antdv Next 运行时（`createAntApp`）、legacy 宿主 UI 桥、生命周期与设置。
- [权限说明](permissions.md)：`dom` / `player` / `storage` / `ui` / `clipboard` / `network` / `antd` 等权限的行为、风险与 `bili.http` 安全边界。
- [打包与发布](publishing.md)：打包内容、许可与第三方声明、`renderer.js` 产物策略、商店/M2 现状。
- [插件商店设计](plugin-store.md)：社区/未审核两区、命名空间、自动收录门槛、索引分发、权限确认、举报下架与已知风险。

## 其他文档

- 架构设计：[ARCHITECTURE.md](../ARCHITECTURE.md)
- MVP 计划：[MVP.md](../MVP.md)
- 空降助手（GPL-3.0-only）：[plugins/jump/README.md](../plugins/jump/README.md)、[plugins/jump/THIRD_PARTY_NOTICES.md](../plugins/jump/THIRD_PARTY_NOTICES.md)
- 插件索引：[registry/README.md](../registry/README.md)
- 参与贡献：[CONTRIBUTING.md](../CONTRIBUTING.md)
- 安全问题：[SECURITY.md](../SECURITY.md)
- 行为准则：[CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md)
