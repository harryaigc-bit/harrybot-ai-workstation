<p align="center">
  <img src="apps/desktop/resources/icons/hairuibo-window-256.png" alt="哈睿波特 AI 工作站图标" width="72">
</p>

<h1 align="center">哈睿波特 AI 工作站</h1>

<p align="center"><strong>Harrybot AI Workstation</strong> · 面向电影、AI 短剧和漫剧的桌面创作与制作工作站</p>

从系列总纲、剧本、角色和场景开始，在同一部作品里管理分镜、提示词、参考素材、视频生成、选片和粗剪。作品集保留镜头对应的剧本、造型、首尾帧和提示词，方便在返工时找到原始依据。

## 安装与更新

在 GitHub Releases 下载当前正式版。Windows 和 Linux 的发行包均为 x64。[下载最新版](https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/latest)

| 系统 | 安装包 | 使用方式 |
| --- | --- | --- |
| Windows x64 | `Harrybot-AI-Workstation-Setup-<版本>.exe` | 运行安装器。手动升级时先退出工作站，再选择原安装目录。 |
| Linux x64 | `Harrybot-AI-Workstation-<版本>-x86_64.AppImage` 或 `-amd64.deb` | 给 AppImage 添加执行权限后运行。Debian / Ubuntu 可用 `sudo apt install ./文件名.deb`。 |

在「总设置 → 版本与本地升级」点「检查更新」。应用会查与当前系统和架构匹配的安装包。Windows 可在应用内下载、校验并安装，国内镜像勾选项适用于发布方提供镜像的版本。Linux 通过下载入口取得新版。

备份前在「总设置 → 存储路径」核对应用数据、项目目录、项目素材和参考库的实际位置。Windows 便携数据可存于安装目录旁的 `user-data`，项目和参考库也可配置在其他位置。

## 从剧本到成片

| 工作区 | 可以完成的事 |
| --- | --- |
| 写作台 | 编辑作品简介、人物、世界观、大纲和分场正文。系列作品可以先写总纲，再批量派生各部的创作骨架。 |
| 角色库 | 管理作品角色、造型状态、外貌与服装、特征行为和声音参考。可从个人 IP 演员库派演，再按本部独立编辑角色。 |
| 提示词 | 从剧本拆分段落，绑定角色、首尾帧和参考素材。为指定模型生成并采用镜头提示词。 |
| 作品集 | 通过海报墙进入作品，查看角色关系和地图，按场或集排镜、预览素材、生成视频。选片后可合成本场或导出剪辑工程。 |
| 数据库 | 查询动作、表情、服装、道具、场景、镜头、光影、声音、对白等资料。把需要的通用条目复制到当前作品。 |
| 工作流 | 查看制作准备进度、执行中的任务和协作记录，按场次或分段定位待补项。 |
| ComfyUI 镜像 / Tela 操作台 | 从同一导航入口切换。ComfyUI 用于已有工作流和模型，Tela 可独立配置本地显卡或 Colab 运行时。 |

### 先定作品类型

电影按幕、场和剧情节拍组织。短剧按集、场和剧情节拍组织。资料检索会按作品赛道筛选，并复用通用条目。短剧可从剧本页导出抖音送审稿，工作站继续保存拍摄使用的人物、场景和道具绑定。

系列作品在作品导航进入「系列总纲与共享底座」。先确定总前提和分卷，整理共享世界观、常驻资产和跨部角色造型，再按总纲派生或同步分部骨架。单部剧本、角色造型和制作状态仍可分别编辑。

### 配置创作助手

在「总设置」配置需要的渠道，再在 AI 助手下拉框选择。已有 Codex 或 Antigravity CLI 的用户可接入本机 CLI。使用「Ollama 本机」时，先启动本机服务、下载模型，再连接模型端点。需要调用工具写入项目时，选择支持工具调用的模型。

<details>
<summary>Gemini MCP 与创作包</summary>

- **直接协作**。打开目标项目，在「Gemini MCP」设置启用服务，按界面指引设置 HTTPS 地址并授权。Gemini 获得工具后可读写当前绑定范围内的剧本、角色和制作资料。写入结果、失败和修订记录可在工作流的任务与协作流中查看。
- **创作包往返**。在助手中说明要导出的作品和续写位置，导出 `.hbpack.zip`。把压缩包交给外部创作助手，生成 `.hbreply.zip` 或 `.hbreply.json` 后拖回工作站，在预览界面核对并导入。创作包会随附可阅读的文本协议。
- **更换作品**。发起写入前确认 Gemini 正在读取目标作品。连接绑定在其他项目时，在 MCP 设置切换绑定或打开原项目。
- **连接条件**。远程客户端需要能访问 HTTPS 入口，且工作站端服务须在线。可按设置页选择 Tailscale Funnel，启用后通过界面进行连通性测试。

</details>

### 分镜、提示词与视频

1. 写完目标场或集，核对正文、出场角色、造型、场景和关键道具。
2. 在提示词页或作品集把正文拆为镜头。补齐首尾帧和参考素材，生成并采用对应镜头的提示词。
3. 在作品集选择视频引擎，核对画幅、提示词、参考素材和生成参数。提交后在工作流或相应引擎的任务队列查看结果。
4. 回到作品集选用成片。打开「导出本场」，可在 FFmpeg 环境就绪后合成画面 MP4，也可导出 FCPXML 或 OTIO 交给剪辑软件。

<details>
<summary>ComfyUI、Tela 与算力准备</summary>

| 路径 | 使用方法 |
| --- | --- |
| ComfyUI | 连接本机或远端 ComfyUI。使用 Colab 时先完成登录、实例准备和所需节点、模型的检查。可按需要挂载 Google Drive 复用模型。生成和超分的能力由所选工作流和模型决定。 |
| Tela | 从 ComfyUI 导航切到「Tela 操作台」，选择「本地显卡」或「Colab 云端」，启动引擎后选择文生视频、图生视频或参考生视频模式。可以从作品集导入镜头，提交后从队列查看进度，也可把已生成的视频挂回镜头。 |

Director Core 根据剧本、人物、空间和素材规划镜头。提示词的目标模型与视频引擎的实际模型分别选择，提交前在预览确认两者和参考素材相匹配。

遇到断线时，先到原作品或原引擎队列查已有任务的状态和结果，再决定是否重试。出现资料缺项时，可从工作流回到相应的场次、镜头或角色。

</details>

## 参考资料库

在「数据库」使用一键下载，或进入「资料库设置」检查更新。也可以选择已解压且包含 `database.db` 和 `manifest.json` 的资料库目录。项目已有的自建内容和参考库所在路径可分别查看。

当前公开包为 **v9.3.0**，清单记录 29 张表、9,873 条内容和 120 套场景母版。压缩包包含数据库与清单，图片和缩略图由本机资料库另行加载。公开包保留条目的来源链接、署名和许可字段，未收入人物参考原图及缩略图。早期版本中的 Cornell 对白、IMDb 来源片目和第三方镜头术语已分别改写为原创对白示例、场面调度案例和重新撰写的术语释义。

查某条资料时，可查看 `source`、`source_url`、`reference_url`、`license`、`credit` 等实际存在的字段。使用第三方图像或声音时，以对应来源的授权条件为准。[v9.3.0 数据包与 SHA-256 清单](data/reference-library/v9.3.0/)

<details>
<summary>展开 v9.0 历史来源档案</summary>

以下统计和来源说明对应已经停止公开下载的 v9.0 快照。该快照共有 8,537 行内容记录，部分记录在后续公开版中已替换或改写。

### 明确标注开放许可的来源

| 来源 | 库内实际使用 | 许可核对 |
| --- | --- | --- |
| Wikimedia Commons | 场景、服装、视觉风格、部分表情和动作参考图。按 `source`、`image_credit`、`diagram_credit` 等字段找文件页。 | 逐个文件核对作者和许可版本。库内含 CC BY、CC BY-SA、CC0 及公有领域标注。署名、修改说明和相同方式共享要求按文件页执行。Commons 再利用说明（`https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia`） |
| The Metropolitan Museum of Art | `props` 中 206 条链接到大都会艺术博物馆。每条可回到藏品页。 | Open Access 的合资格藏品图像和开放数据采用 CC0，以条目的开放标记为准。The Met Open Access（`https://www.metmuseum.org/hubs/open-access`） |
| Smithsonian Institution | `props` 中 21 条链接到史密森尼学会藏品页。 | 开放馆藏以对象及媒体的 CC0 标记为准，图像和元数据分别核对。Smithsonian Open Access（`https://www.si.edu/openaccess/faq`） |
| Cleveland Museum of Art | `props` 中 1 条链接到克利夫兰艺术博物馆。 | 开放数据及带 CC0 标记的可用图像按馆方政策使用。CMA Open Access（`https://www.clevelandart.org/open-access`） |
| Wikidata | 部分影片条目的结构化信息用于联查，影片在 `cases` 里保留来源或片目链接。 | Wikidata 结构化数据采用 CC0，关联的外部资料各有条款。Wikidata 许可（`https://www.wikidata.org/wiki/Wikidata:Licensing`） |
| Freesound | `sounds` 中 195 条指向 Freesound，其中 166 条在库内明确标记 CC0。其余 29 条的 `license` 字段记录项目声音规范。 | 下游使用按具体声音页确认上传者与许可。项目声音规范字段提供创作说明，授权取自来源页。Freesound 许可说明（`https://freesound.org/help/faq/#licenses`） |
| AI モデル顔データベース（あぎ） | `face_references` 的 1,499 条是站方提供的 AI 虚构人物参考，记录原图地址、许可和署名。 | 站方声明 CC0，同时请求避免二次分发或转载图片数据本身。当前 ZIP 仅保留记录与链接。站方利用规则（`https://ai-portrait-gallery.pages.dev/`） |

### 学术数据、行业资料与编辑整理

| 来源 | 库内实际使用 | 来源及许可边界 |
| --- | --- | --- |
| UCF101、HMDB51、AVA Actions v2.2 | `actions` 分别有 101、51、40 条带这三个名称的来源记录，用于动作类别整理。 | UCF101、AVA 按发布页及具体资源条款核对。HMDB51 当前项目页标注 CC BY 4.0。源视频权利单独核对，v9 ZIP 内无源视频文件。UCF101 论文（`https://arxiv.org/abs/1212.0402`） · HMDB51 项目页（`https://serre.lab.brown.edu/hmdb51.html`） · AVA v2.2（`https://sites.research.google/gr/ava/download/`） |
| Places365（MIT CSAIL） | 用类别清单建立早期场景分类，当前 `scenes.source` 有 344 条仍保留 Places365 来源字样。对应实景图另按文件页核对。 | 类别清单及原始图片使用各自的来源条款，图像以本库记录的 Wikimedia 文件页为准。Places365 项目仓库（`https://github.com/CSAILVision/places365`） |
| Cornell Movie-Dialogs Corpus | `dialogues` 有 500 条带 Cornell 来源标注，包含电影对白及译文、编辑分析与提示词字段。 | 原语料来自电影剧本。论文和发布页用于引注，台词再利用按原作品及语料条款核对。Cornell 语料发布页（`https://www.cs.cornell.edu/~cristian/Cornell_Movie-Dialogs_Corpus.html`） |
| IMDb Non-Commercial Datasets | `cases` 有 258 条注明 IMDb 来源，结合影片分析或项目整理。 | IMDb 官方条款限个人、非商业使用，并对再分发有约束。公开发布数据快照前应处理对应条目。IMDb 数据集条款（`https://data.imdb.com/non-commercial-datasets/`） · IMDb 使用说明（`https://help.imdb.com/article/imdb/general-information/can-i-use-imdb-data-in-my-software/G5JTRESSHJBBHTGX`） |
| GrokFilm（Tetsuo Corp.） | `shot_techniques` 中 300 条链接到该站，含术语与定义的整理或翻译。 | 站点标注版权，当前核对到的页面未给这批内容标明开放许可。GrokFilm 原站（`https://grokfilm.app/`） |
| FACS、Wikipedia 及公开编剧资料 | `expressions` 记录手册章节或条目来源。百科、论文、课程和创作中心材料在相应条目中记录出处。 | FACS 正式手册由权利方发行。百科条文按原页许可。抖音规则条目按 `source_doc` 与 `source_url` 查阅，现有链接含公开转载和编剧教学材料。FACS 官方说明（`https://www.paulekman.com/facial-action-coding-system/`） · 抖音投稿模板公开转载（`https://lmtw.com/mzw/content/detail/id/260100`） |
| 哈睿波特项目整理与 AI 生成示例 | 场景母版、导演范本、部分参考图及释义在各表以项目名或生成说明标记。 | 查看对应条目的来源与署名字段。引用原作品、转描图片或整理他人资料时，按原始出处核对。 |

### 怎样核对某条资料

先看条目的 `source`、`source_url` 或 `reference_url`。图片和声音还要看 `image_credit`、`diagram_credit`、`license`、`credit` 等实际存在的字段。人物脸参考可用 `source_image_url` 回到源图，抖音规则用 `source_doc` 和 `source_url` 查原文或转载页。来源或授权字段为空时，请按未核实处理。

查看道具藏品来源或查找音效许可时，可以在只读 SQLite 客户端执行：

```sql
SELECT id, source, source_url FROM props WHERE source_url IS NOT NULL;
SELECT id, license, source_url FROM sounds WHERE source_url IS NOT NULL;
```

这份清单记录来源和已查到的条款，单条资料的授权仍以原始来源和权利人声明为准。公开再分发时，需逐项核验第三方内容、署名和使用范围。

</details>

## 从源码运行

需要 Node.js 24 和项目声明的 pnpm 版本。从仓库根目录运行：

```powershell
pnpm install --frozen-lockfile
pnpm --filter @hairuibo/desktop dev
```

<details>
<summary>类型检查、测试与打包</summary>

```powershell
pnpm exec tsc -b packages/ipc-contracts
pnpm --filter @hairuibo/desktop typecheck
pnpm --filter @hairuibo/desktop test
```

原生 SQLite 模块的 ABI 与运行环境有关。切回 Node.js 单测前，可运行 `node scripts/native/ensure-native-abi.cjs node`。

Windows 在当前构建环境先生成解包应用，再交给 NSIS：

```powershell
pnpm --filter @hairuibo/desktop package --out "$PWD/apps/desktop/release/win-unpacked"
Set-Location apps/desktop
pnpm exec electron-builder --win nsis --x64 --prepackaged "$PWD/release/win-unpacked" --publish never "-c.directories.output=$PWD/release/windows-artifacts"
```

Linux 在 x64 环境运行 `pnpm --filter @hairuibo/desktop package:linux`。正式发布通过 GitHub Actions 从 `main` 构建两套系统的安装包，核对 SHA-256 后发布到同一个版本。

</details>

## 软件许可

原创软件源码和配套软件文档采用 MIT 许可证。分发软件副本或其中的实质性部分时，请随附完整许可证，保留版权声明、`harryaigc-bit` 署名和原仓库地址。[MIT 许可证](LICENSE)

参考资料库、第三方素材、依赖和随附的导演核心按各自的来源与许可使用。项目声明中的 `private: true` 用于防止工作区包被误发到 npm。
