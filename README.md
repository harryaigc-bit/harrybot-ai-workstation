<p align="center">
  <img src="apps/desktop/resources/icons/hairuibo-window-256.png" alt="哈睿波特 AI 工作站图标" width="72">
</p>

<h1 align="center">哈睿波特 AI 工作站</h1>

<p align="center">把电影和短剧的剧本、角色素材、导演提示词与成片放在同一个作品里。</p>

<p align="center">
  <a href="https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest"><b>下载 Windows 版</b></a> ·
  <a href="docs/guides/installation.md">安装与更新</a> ·
  <a href="docs/guides/creative-workflow.md">创作指南</a> ·
  <a href="docs/README.md">文档中心</a>
</p>

![临时示例作品《雾港来信》的写作台，左侧为场次导航，右侧为剧本正文](docs/images/writing-desk.png)

## 工作站能做什么

| 工作环节 | 功能 |
| --- | --- |
| 写作与开发 | 从简介、大纲、剧本写到人物和世界观。可手写，也可通过已连接的 Codex 或 Antigravity CLI 让助手写回指定作品。 |
| 人物与素材 | 按作品整理角色造型、声音、场景和道具，查看 2D／3D 角色关系图，并用世界地图规划场景空间。 |
| 提示词与分段 | 智能或手动分段，绑定人物、场景、道具与参考图。导演核心读取原文和绑定素材，按目标模型生成提示词。 |
| 视频制作 | 在作品集确认提示词、素材、画幅和生成套餐，再提交已配置的 ComfyUI 或 Colab。随套餐设置执行云端超分，成片返回作品集播放。 |
| 进度与恢复 | 在工作流页查看剧本、图片、绑定和提示词各环节的完成情况，定位具体缺项。断线后可从作品集查看原视频任务。 |

### 电影台与短剧台

- **电影台**按幕、场和人物弧光组织写作与导演规划，检索 v9 电影资料和通用资料。
- **短剧台**按集与场写作，检索短剧资料和通用资料。在剧本页可以导出抖音送审正文，作品内的场景与道具绑定继续用于分段和视频制作。

## 开始创作

1. 在 [Releases](https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest) 下载 Windows x64 安装包并运行。当前仓库为私有，下载需要有访问权限的 GitHub 账号。
2. 打开「写作台」，新建并确认电影或短剧作品。先写一场剧本，或在「AI 写作」填写创意，请助手写回。
3. 补齐这一场的角色、场景和道具。在「提示词」分段、绑定素材并生成提示词。
4. 到「作品集」确认采用的提示词和生成预览。云端环境就绪后提交，完成后在原作品播放。

本地写作、整理素材和查看作品可以先开始。使用 AI 写作、提示词生成或云端视频功能时，在总设置配置所用的模型或运行环境。查看 [安装后如何配置](docs/guides/installation.md#按需配置服务) 和 [完整创作流程](docs/guides/creative-workflow.md)。

## 文档与下载

| 需求 | 入口 |
| --- | --- |
| 安装、检查更新或了解本机数据目录 | [安装与更新](docs/guides/installation.md) · [存储与备份](docs/reference/storage.md) |
| 配置 ComfyUI／Colab、提交视频或恢复任务 | [视频生成与恢复](docs/guides/video-generation.md) |
| 下载 v9 参考库 SQLite 和校验清单 | [v9 数据包](data/reference-library/v9.0.0/) |
| 查找界面操作、设置和常见问题 | [使用手册](apps/desktop/src/shared/workstation-help.md) · [文档中心](docs/README.md) |
| 从源码运行、开发和发布安装包 | [开发与发布](docs/DEVELOPMENT_RULES.md) · [应用架构](docs/ARCHITECTURE.md) |
