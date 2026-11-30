<p align="center">
  <img src="apps/desktop/resources/icons/hairuibo-window-256.png" alt="海瑞博 AI 创作工作站图标" width="72">
</p>

<h1 align="center">海瑞博 AI 创作工作站</h1>

<p align="center"><b>Hairuibo AI Workstation</b> · 面向电影与 AI 短剧／漫剧的 Windows 桌面导演工作站</p>

<p align="center">
  <a href="https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest"><b>下载 Windows 版</b></a> ·
  <a href="docs/guides/installation.md">安装与更新</a> ·
  <a href="docs/guides/creative-workflow.md">创作指南</a> ·
  <a href="docs/README.md">文档中心</a>
</p>

把作品简介、大纲、剧本、角色造型、场景道具和成片保存在同一个作品里。提示词和视频制作可以回到具体场次，核对原剧本、采用版本和所用参考素材。

![示例作品《雾港来信》的写作台，左侧为场次导航，右侧为剧本正文](docs/images/writing-desk.png)

<sub>界面截图取自 v0.1.109 安装版，窗口标题沿用「哈睿波特 AI 工作站」。</sub>

## 从一场戏到一段成片

| 工作区 | 可以完成的事 |
| --- | --- |
| 写作台 | 写简介、大纲、分场剧本、人物和世界观。可以手写，也可以用已连接的 Codex 或 Antigravity CLI 将创作结果写回指定作品。 |
| 角色与资产 | 管理同一角色的多套造型、表演习惯和声纹，整理场景、道具与参考素材。用 2D／3D 角色关系图梳理人物，用世界地图规划空间。 |
| 提示词 | 按剧情节拍智能分段，或手动划分段落。将剧本、角色状态和参考素材交给导演核心，按目标模型编译提示词。 |
| 作品集与工作流 | 预览每段采用的提示词、素材、画幅和生成套餐。通过已配置的 ComfyUI 或 Colab 生成，按套餐完成超分后回到作品集播放。准备进度可定位到场次或段落，断线后可继续查看原任务。 |

### 电影台与短剧台

| 维度 | 电影台 | 短剧台 |
| --- | --- | --- |
| 写作结构 | 按幕、场和节拍推进人物选择、冲突与人物弧光。 | 按集、场和节拍建剧本，聚焦开场冲突、情节推进和集尾悬念。 |
| v9 资料检索 | 电影资料与通用资料。 | 短剧资料与通用资料。 |
| 正文与制作 | 保存分场正文、角色造型和场景道具绑定。 | 可导出抖音送审正文，内部场次与资产绑定继续用于制作。 |

### 导演规划与提示词

Director Core 支持快速生成、导演增强、专业导演和精准控制四档。它从叙事、空间、主体、节奏、摄影、光线、表演和声音八个维度规划镜头。提示词目标包括 MiniMax H3、Seedance 2.0／2.5、Kling 3.0、Veo 3.1 和 Gemini Omni 1.2 Flash。实际执行使用所配置的生成服务及套餐。[创作流程](docs/guides/creative-workflow.md) · [导演内核版本](packages/prompt-engine/src/core-release-pin.ts)

## 参考资料库与来源

v9 是单独安装的 SQLite 参考资料库，含 8,537 行内容记录及 120 套场景母版，覆盖场景、服化道、动作、表情、镜头、光影、声音与对白等。资料使用各自的来源许可。开放授权来源包括 Wikimedia Commons 的逐文件授权素材，以及 The Met、Smithsonian、Cleveland Museum of Art 的开放馆藏。IMDb 非商业数据、Cornell 电影对白等按各自的来源条款核对。 [v9 下载、条目来源与许可](data/reference-library/v9.0.0/)

## 开始创作

1. 用有仓库访问权限的 GitHub 账号下载 [Windows x64 安装包](https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest)。
2. 在写作台新建电影或短剧作品。先完成一个场次的剧本，再补齐这场所需的人物、场景和道具。
3. 在提示词页完成分段和参考绑定。到作品集核对采用的提示词与生成预览，环境就绪后提交视频。

本地写作与素材整理可以先开始。模型或云端服务按制作需要配置。[安装、更新与服务配置](docs/guides/installation.md)

## 文档与开发

| 要完成的事 | 入口 |
| --- | --- |
| 熟悉界面、快捷键和常见操作 | [软件使用手册](apps/desktop/src/shared/workstation-help.md) |
| 配置云端生成，提交或找回视频任务 | [视频生成与恢复](docs/guides/video-generation.md) |
| 备份或搬移本机项目、素材和参考库 | [存储与备份](docs/reference/storage.md) |
| 了解源码、运行测试和打包 | [应用架构](docs/ARCHITECTURE.md) · [开发与发布](docs/DEVELOPMENT_RULES.md) |

## 许可

应用源码仓库目前为私有。根包以 `UNLICENSED` 标记，第三方组件及参考资料适用各自的许可或来源条款。[软件许可字段](package.json) · [资料库来源与许可](data/reference-library/v9.0.0/)
