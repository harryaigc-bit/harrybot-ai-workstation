# 哈睿波特 AI 工作站

面向影视创作的 Windows 桌面工作站，串联剧本写作、角色与场景资产、导演提示词、作品集和云端视频制作。

## 安装与更新

1. 使用有仓库访问权限的 GitHub 账号打开 [Releases](https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases)。
2. 在正式发布的 Assets 中下载 Windows x64 安装包，文件名为 `Hairuibo-AI-Workstation-Setup-<版本>.exe`。已有工作站时先保存、退出，再选择原安装目录覆盖安装。
3. 从 v0.1.102 起，在「总设置 → 版本与本地升级」检查更新、下载并校验安装包，确认退出后覆盖安装。便携版的 `user-data` 目录会保留。

仓库公开后可以直接检查更新。私有阶段的应用内更新需要一次授权。创建 [GitHub 细粒度令牌](https://github.com/settings/personal-access-tokens/new)，仓库仅选 `harryaigc-bit/hairuibo-ai-workstation`，在 Repository permissions 中启用 Contents 读取权限。将令牌填入「GitHub 私有仓库授权」并保存。系统使用 Windows 安全存储加密保存，可在同一位置更换或清除。

公开发布可以在「国内下载镜像」填写 HTTPS 下载目录。镜像应放置与 GitHub Release 同名的 Setup 文件。应用优先从镜像取安装包，使用 GitHub 发布提供的 SHA-256 校验。镜像失败时回退到 GitHub。GitHub API 仍负责提供可信版本和校验信息。

## 功能与文档

- 写作台管理作品简介、大纲、剧本、世界观与场次。
- 角色库和参考资料库管理创作资产。v6 参考库包含场景母版和制作规则。
- 提示词区将剧本、分段、绑定素材和参考库检索结果交给导演核心。
- 作品集管理分段素材、视频生成任务和成片，工作流区查看制作进度。

[开发文档](docs/README.md) · [架构](docs/ARCHITECTURE.md) · [开发规则](docs/DEVELOPMENT_RULES.md)

## 发布 Windows 安装包

从干净提交构建，将桌面端的 `apps/desktop/package.json` 版本、Git 标签 `v<版本>` 和 Setup 文件名保持一致。用面向 Windows x64 的 NSIS 安装包做隔离验收，再将安装包上传为 GitHub Release 的资产。确认资产已上传且显示 SHA-256，然后将该版本发布为 Latest。应用只提供高于当前安装版本的正式发布。
