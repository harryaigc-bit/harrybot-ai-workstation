<p align="center">
  <img src="apps/desktop/resources/icons/hairuibo-window-256.png" alt="哈睿波特 AI 工作站图标" width="72">
</p>

<h1 align="center">哈睿波特 AI 工作站</h1>

<p align="center"><strong>Harrybot AI Workstation</strong> · 面向电影、AI 短剧和漫剧的桌面创作与制作工作站</p>

从系列总纲、剧本、角色和场景开始，在同一部作品里管理分镜、提示词、参考素材、视频生成、选片和粗剪。作品集保留镜头对应的剧本、造型、首尾帧和提示词，方便在返工时找到原始依据。

## 下载安装

在 GitHub Releases 下载当前正式版。Windows 和 Linux 的发行包均为 x64。[下载最新版](https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/latest)

| 系统 | 安装包 | 使用方式 |
| --- | --- | --- |
| Windows x64 | `Harrybot-AI-Workstation-Setup-<版本>.exe` | 运行安装器。手动升级时先退出工作站，再选择原安装目录。 |
| Linux x64 | `Harrybot-AI-Workstation-<版本>-x86_64.AppImage` 或 `-amd64.deb` | 给 AppImage 添加执行权限后运行。Debian / Ubuntu 可用 `sudo apt install ./文件名.deb`。 |

<!-- workstation-help:start -->

## 快速开始

### 做完第一场

1. 打开或新建**项目**。项目是本机的工作空间，一个项目可以包含多部作品。
2. 打开 **写作台 → 新建作品**，选择电影或短剧。先写一句故事梗概，在「大纲」建一场，再到「剧本」写这场正文。
3. 到「人物」或「角色库」检查出场人物，把本场所用的场景、道具和角色造型关联好。
4. 到 **作品集 → 该作品 → 对应场或集**，拆分镜头、检查参考素材，生成并采用提示词。想先完成剧本时，到这一步之前即可停下。
5. 想生成视频时，先连接所选引擎，提交一个镜头验证。完成后在作品集播放、采用视频，再按需要导出。

### 页面怎么找

| 要做什么 | 去哪里 |
| --- | --- |
| 新建项目、作品或系列 | 打开项目后到「写作台」，在作品导航切换电影、短剧或系列 |
| 写简介、大纲、正文和世界观 | 写作台 |
| 建角色、换装、复用个人 IP、补四视图 | 角色库 |
| 查动作、表情、服装、场景、镜头、道具和声音资料 | 数据库 |
| 拆分剧本或写镜头提示词 | 提示词，或作品集的分场制作页 |
| 核对参考、生成视频、选片、导出 | 作品集 |
| 查写入结果、任务状态和协作记录 | 工作流 |
| 连本机或云端视频引擎 | ComfyUI 导航中的「ComfyUI 镜像」或「Tela 操作台」 |
| 配 AI、修改存储路径、检查更新和看帮助 | 总设置 |

U1 是一级模块导航，U2 是模块内的作品或分类目录，U3 是主编辑区。操作说明优先使用界面上的名称。需要助手时打开随行助手，或从工作流进入。

## 写作台与系列作品

### 单部剧本

- **电影台**按幕、场和剧情节拍安排内容。**短剧台**按集、场和剧情节拍安排内容。先确认作品类别，助手和资料检索随后使用对应赛道的规则。
- 在「作品简介」写梗概，在「世界观」维护长期设定。在「大纲」编排幕或集与场次，再在「剧本」写入对应场次正文。编辑后等界面显示保存完成。
- 短剧交付时在剧本页点 **导出抖音送审稿**，检查集标题、场次、出场人物、对白与集尾。内部剧本中的人物、场景和道具绑定仍供制作使用。

### 多部作品共用设定

从作品导航打开系列，进入 **系列总纲与共享底座**。先明确系列主线和分卷，再填写共享世界观、常驻资产、分部规划与跨部人物造型。保存总纲后可按需批量派生或同步作品骨架。选择具体分部以后，再编辑该部的剧本和角色档案。

## 配置与使用 AI 助手

### 先选连接方式

| 手头已有的渠道 | 怎么用 |
| --- | --- |
| Codex CLI 或反重力 Antigravity | 到「总设置 → API / CLI / MCP」检查对应 CLI 和登录状态，再在助手的「智能体」选择渠道 |
| 本机 Ollama | 启动 Ollama 服务并下载模型，在助手选「Ollama 本机」后选择模型。需要读取或写入项目时，选择支持工具调用的模型 |
| Gemini 桌面端等外部 AI | 客户端支持 MCP 时按下一章授权。只有普通聊天功能时，用创作包或让 AI 根据本手册指导操作 |

「总设置 → 能力渠道」可分别配置 AI 助手、作品集、提示词、图片和视频所用的渠道。生图和生视频各自需要配置生成服务。本地创作时，要把所需能力分别接到本机 Ollama、本机 ComfyUI 或相应的本地引擎。

### 一句话把任务交代清楚

打开目标作品后，在随行助手里说明作品、任务范围、已完成的内容和期望交付。例如：

> 在短剧《雾港来信》续写第一集第三场。沿用第二场结尾的人物关系和道具状态，保留已写的前两场。写完后告诉我第三场正文保存在哪里，以及还有哪些资产待补。

从零创作时可以通过「创作需求」卡补充题材、篇幅、人物、场景和道具。剧本和分镜准备完成后，视频提交仍要按所选引擎核对提示词、素材和算力。助手给出文字回复后，可到具体作品和工作流查看实际保存结果。

## 外部 AI 连接与 Gemini MCP

### 配好 HTTPS 和项目授权

1. 打开要协作的项目，在 **总设置 → API / CLI / MCP** 打开 Gemini MCP 配置。按向导准备 Tailscale HTTPS 通道；已有可用 HTTPS 地址时，可使用自定义地址。
2. 点 **启用 Gemini MCP**，测试连通性，再把界面给出的 HTTPS 地址添加到 Gemini 或兼容的远程客户端。按授权页提示核对六位编号，等工作站确认连接。
3. 在客户端新对话中启用工作站工具，先请它只读列出可用作品。读回标题和类型后，再交代写入任务。
4. 更换项目时，在设置中切换授权绑定。结束协作时可点「停止并撤销授权」。仅在可信客户端使用连接地址与授权资料。

Tailscale Funnel 提供公网 HTTPS 入口，工作站仍靠授权校验识别客户端及绑定项目。关闭工作站、HTTPS 通道失效或授权撤销后，外部客户端可能无法继续调用。用户端连接政策以所用平台为准。

### 连接失败怎么查

先看工作站「测试连通性」和授权状态，再核对客户端是否启用了对应工具、授权项目是否一致。远端能访问地址只说明通道可达，还要让客户端完成一次只读请求。最近已有保存回执时，先读回对应作品和场次再继续。

## 给 AI 的操作与验证规则

### 先选择当前可用的能力

- **只有聊天或只读帮助页**。用界面路径、前置条件、操作顺序和成功标志指导用户。需要代为写入时，可交付草稿或按创作包协议生成回执。只有收到工作站成功回执或读回保存结果，才可报告已写入。
- **具备界面操作能力**。先识别当前项目和作品，按本指南中的真实入口操作。写入后读回界面；遇到只读、权限、失效连接或缺失资源时报告阻断和最后成功步骤。
- **具备工作站工具**。先检查当前会话实际提供的工具和参数 Schema。可用时用 `agent_context` 辅助定位，再用 `get_creative_work` 确认目标作品、赛道、场次、断点和修订。以工具返回的 ID 为准，写操作只在用户已授权的范围内执行。

### 选择正确的写法

- **整部新作或分步续写**。可用时走 `gemini_creative_run`，新任务从 `start` 开始，按返回的步骤和 `operationId` 提交。到检查点先报告实际进度，收到继续指令再续跑。中断后用 `list` 找回任务，再用 `next` 读原任务的待做步骤。正文按该流程一次提交一场。
- **已有作品的局部补写**。先读目标作品和必要场次。用 `save_creative_work` 提交需要变动的字段，已有作品用 `target.kind = "existing"`，携带真实 `storyId` 与最新 `expectedRevision`。每批携带独立的 `operationId`，采用返回的修订号继续。需要查造型时用 `list_work_character_states` 批量读本部角色。
- **跨部角色与成片**。区分个人 IP 母版、前作原档与本作品副本。更新本部造型时使用本部 ID。重分镜或替换已采用视频前先确认目标和范围。Gemini 创作连接可规划文本、分镜与提示词，视频或声纹生成由实际可用的工作站入口执行。

### 回执怎么读

报告作品、场次、实际写入字段和未完成项。待审回执按待审报告，已落盘需有保存凭证或读回结果。遇到版本冲突先重读对应场次，保留用户已保存的内容再提交修正。提交结果未知时先查凭证及目标数据，避免重复创建作品、场次或任务。需要验收剧本时，可用 `export_creative_script` 检查短篇正文，较长作品分批读场或从剧本页导出全稿。

## 创作包、回执与断点续写

1. 在写作台或助手中指定作品、创作需求和续写起点，导出 **创作包 `.hbpack.zip`**。可先在作品里核对已完成场次。
2. 把包交给外部 AI。请它先读随包文本协议、已有正文和断点，沿用角色、道具和连续性，只生成目标部分。
3. 将 **`.hbreply.zip` 或 `.hbreply.json`** 拖进助手或工作站窗口。也可在助手输入「导入回执」打开导入入口。
4. 在预览中核对作品、场次、角色和影响范围，确认后写入。再到写作台和角色库检查结果。短剧需另外核对送审稿。

## 角色、场景与参考资产

- **角色与造型**。打开当前作品的角色库，先补基础资料，再建立各场所用造型，按需记录行为、声音参考和四视图。绑定时要选中对应人物和该场实际使用的造型。
- **个人 IP 跨作品复用**。在通用角色库维护演员母版，从母版派演到作品。作品里的副本可以独立改造型、服装与剧情。需要复用某套造型时，到角色形象区选择复用，核对来源和目标。
- **图像和声音**。上传或选择已有参考。需要生成时，先配置可用的生图、精修或声音引擎。用本机 ComfyUI 生图需准备对应节点和模型。
- **场景、道具和地图**。在资料库查找参考，并按需复制到作品。打开作品集的作品总览查看角色关系图和地图；回到分镜把素材绑定到具体镜头。
- **FACS 表情**。在「数据库 → 表情库」查看「2D 资料」或进入「3D 编辑」，保存表情后再用于项目。地图和 FACS 有草稿时使用编辑器里的保存按钮。

## 分镜、提示词、选片与导出

### 从正文到镜头

1. 进入 **作品集 → 作品 → 场或集**。空场可点「按剧本自动拆分镜头并生成提示词」，也可手动规划。电影按场安排镜头，短剧先核对本集节奏及目标时长。
2. 绑定每镜的角色造型、场景、道具和首尾帧，预览采用的提示词和参考素材。独立使用「提示词」时先选定平台和目标作品，再选择需要处理的场次。
3. 提交前核对画幅、片段时长、视频引擎、模型和参考素材。引擎有不同的模型和输入要求，以提交页的校验提示为准。

### 从成片到交付

任务完成后先播放预览，再采用想要的镜头版本。要导出本场，在分场工作区打开「导出本场」，按需选合成 MP4 或导出 FCPXML／OTIO。MP4 合成需要可用的 FFmpeg；工程导出后可到支持该格式的剪辑软件继续编辑。重拆分前先查看当前已采用的提示词和成片。

## ComfyUI、Tela 与任务恢复

- **ComfyUI**。从「ComfyUI 镜像」连接本机或远端 ComfyUI。用 Colab 时先登录并准备实例，按需挂载 Drive，再检查对应工作流所需的节点和模型。超分取决于实际启用的工作流套餐。生成后确认成片回到原作品。
- **Tela**。从 ComfyUI 导航切到「Tela 操作台」，选择「本地显卡」或「Colab 云端」。等运行时就绪，再选择文生视频、图生视频或参考生视频。可从作品集导入镜头，完成后从任务队列查看结果，或把结果挂回目标镜头。
- **看运行与落盘进度**。到工作流查看制作准备情况和「任务与协作流」，可按任务、作品或工具查找。生成中、已生成、已入库和已采用分别反映不同阶段。
- **断线恢复**。保留原作品和对应引擎，在原任务队列查看任务 ID、运行状态和结果。先确认已有成片是否入库，再决定重试。需要释放 Colab 算力时，先确认任务结束，再停止实例。

## 资料库、更新、备份与常见问题

### 安装资料与更新软件

- 「数据库」提供参考库一键下载。「资料库设置」可检查更新，或选择包含 `database.db` 和 `manifest.json` 的已解压目录。公开包含数据库和清单，原图与缩略图按本机资料库路径加载。
- 到 **总设置 → 版本与本地升级 → 检查更新**。Windows 可下载、校验并安装，发布方提供镜像时可勾选国内镜像。Linux 通过对应下载入口获取安装包。
- 换机或重装前，在 **总设置 → 存储路径** 查实际位置。备份项目、素材和参考库。Windows 便携数据可能在安装目录旁的 `user-data`，项目也可能设置在其他位置。

### 常见症状检查

| 症状 | 先看哪里 |
| --- | --- |
| 找不到作品、场次或角色 | 核对当前项目、平台、作品、场次，以及角色是否属于本部合集 |
| 无法保存或 AI 写入失败 | 检查只读状态、工具授权和绑定项目，再到任务与协作流看具体错误 |
| 提示词无法生成或作品集没有采用版本 | 核对是否已有正文、镜头、参考素材和提示词渠道，再查看生成及采用状态 |
| 视频仍在排队或界面没出现成片 | 在原引擎队列看任务状态，回到原镜头核对入库与采用结果 |
| 参考库条目有文字但没有图 | 核对该条目的来源与本机图片目录，公开包中的数据库记录可能只含路径或来源 |

<!-- workstation-help:end -->

## 参考资料库来源与许可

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

更新内置使用指南时，编辑 `apps/desktop/src/shared/workstation-help.md` 后运行 `node scripts/sync-workstation-help.cjs`，同步本文中的使用指南。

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
