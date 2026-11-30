# v9 参考资料库下载、来源与许可

海瑞博 AI 创作工作站的 v9 参考资料库是一个 SQLite 汇编，含开放授权素材的索引、研究资料、影视文本引用、编辑整理与 AI 生成示例。下列说明对应仓库的 v9 快照和表内记录。公开可下载、开放许可和有条件使用的资料分别遵循其原始条款。

[下载数据库 ZIP](reference-library-v9.0.0-database.zip) · [SHA-256 校验清单](SHA256SUMS.txt) · [数据包清单](manifest.json) · [安装说明](../../../docs/guides/installation.md#接入-v9-参考资料库)

ZIP 包含 `database.db` 和 `manifest.json`。图片和声音等素材可用 SQLite 中记录的本地相对路径或原始 URL 定位，使用条件详见相应来源和许可字段。

## 明确标注开放许可的来源

| 来源 | 库内实际使用 | 许可核对 |
| --- | --- | --- |
| Wikimedia Commons | 场景、服装、视觉风格、部分表情和动作参考图。按 `source`、`image_credit`、`diagram_credit` 等字段找文件页。 | 逐个文件核对作者和许可版本。库内含 CC BY、CC BY-SA、CC0 及公有领域标注。署名、修改说明和相同方式共享要求按文件页执行。[Commons 再利用说明](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) |
| The Metropolitan Museum of Art | `props` 中 206 条链接到大都会艺术博物馆。每条可回到藏品页。 | Open Access 的合资格藏品图像和开放数据采用 CC0，以条目的开放标记为准。[The Met Open Access](https://www.metmuseum.org/hubs/open-access) |
| Smithsonian Institution | `props` 中 21 条链接到史密森尼学会藏品页。 | 开放馆藏以对象及媒体的 CC0 标记为准，图像和元数据分别核对。[Smithsonian Open Access](https://www.si.edu/openaccess/faq) |
| Cleveland Museum of Art | `props` 中 1 条链接到克利夫兰艺术博物馆。 | 开放数据及带 CC0 标记的可用图像按馆方政策使用。[CMA Open Access](https://www.clevelandart.org/open-access) |
| Wikidata | 部分影片条目的结构化信息用于联查，影片在 `cases` 里保留来源或片目链接。 | Wikidata 结构化数据采用 CC0，关联的外部资料各有条款。[Wikidata 许可](https://www.wikidata.org/wiki/Wikidata:Licensing) |
| Freesound | `sounds` 中 195 条指向 Freesound，其中 166 条在库内明确标记 CC0。其余 29 条的 `license` 字段记录项目声音规范。 | 下游使用按具体声音页确认上传者与许可。项目声音规范字段提供创作说明，授权取自来源页。[Freesound 许可说明](https://freesound.org/help/faq/#licenses) |
| AI モデル顔データベース（あぎ） | `face_references` 的 1,499 条是站方提供的 AI 虚构人物参考，记录原图地址、许可和署名。 | 站方声明 CC0，同时请求避免二次分发或转载图片数据本身。当前 ZIP 仅保留记录与链接。[站方利用规则](https://ai-portrait-gallery.pages.dev/) |

## 学术数据、行业资料与编辑整理

| 来源 | 库内实际使用 | 来源及许可边界 |
| --- | --- | --- |
| UCF101、HMDB51、AVA Actions v2.2 | `actions` 分别有 101、51、40 条带这三个名称的来源记录，用于动作类别整理。 | UCF101、AVA 按发布页及具体资源条款核对。HMDB51 当前项目页标注 CC BY 4.0。源视频权利单独核对，v9 ZIP 内无源视频文件。[UCF101 论文](https://arxiv.org/abs/1212.0402) · [HMDB51 项目页](https://serre.lab.brown.edu/hmdb51.html) · [AVA v2.2](https://sites.research.google/gr/ava/download/) |
| Places365（MIT CSAIL） | 用类别清单建立早期场景分类，当前 `scenes.source` 有 344 条仍保留 Places365 来源字样。对应实景图另按文件页核对。 | 类别清单及原始图片使用各自的来源条款，图像以本库记录的 Wikimedia 文件页为准。[Places365 项目仓库](https://github.com/CSAILVision/places365) |
| Cornell Movie-Dialogs Corpus | `dialogues` 有 500 条带 Cornell 来源标注，包含电影对白及译文、编辑分析与提示词字段。 | 原语料来自电影剧本。论文和发布页用于引注，台词再利用按原作品及语料条款核对。[Cornell 语料发布页](https://www.cs.cornell.edu/~cristian/Cornell_Movie-Dialogs_Corpus.html) |
| IMDb Non-Commercial Datasets | `cases` 有 258 条注明 IMDb 来源，结合影片分析或项目整理。 | IMDb 官方条款限个人、非商业使用，并对再分发有约束。公开发布数据快照前应处理对应条目。[IMDb 数据集条款](https://data.imdb.com/non-commercial-datasets/) · [IMDb 使用说明](https://help.imdb.com/article/imdb/general-information/can-i-use-imdb-data-in-my-software/G5JTRESSHJBBHTGX) |
| GrokFilm（Tetsuo Corp.） | `shot_techniques` 中 300 条链接到该站，含术语与定义的整理或翻译。 | 站点标注版权，当前核对到的页面未给这批内容标明开放许可。[GrokFilm 原站](https://grokfilm.app/) |
| FACS、Wikipedia 及公开编剧资料 | `expressions` 记录手册章节或条目来源。百科、论文、课程和创作中心材料在相应条目中记录出处。 | FACS 正式手册由权利方发行。百科条文按原页许可。抖音规则条目按 `source_doc` 与 `source_url` 查阅，现有链接含公开转载和编剧教学材料。[FACS 官方说明](https://www.paulekman.com/facial-action-coding-system/) · [抖音投稿模板公开转载](https://lmtw.com/mzw/content/detail/id/260100) |
| 海瑞博项目整理与 AI 生成示例 | 场景母版、导演范本、部分参考图及释义在各表以项目名或生成说明标记。 | 查看对应条目的来源与署名字段。引用原作品、转描图片或整理他人资料时，按原始出处核对。 |

## 怎样核对某条资料

先看条目的 `source`、`source_url` 或 `reference_url`。图片和声音还要看 `image_credit`、`diagram_credit`、`license`、`credit` 等实际存在的字段。人物脸参考可用 `source_image_url` 回到源图，抖音规则用 `source_doc` 和 `source_url` 查原文或转载页。来源或授权字段为空时，请按未核实处理。

查看道具藏品来源或查找音效许可时，可以在只读 SQLite 客户端执行：

```sql
SELECT id, source, source_url FROM props WHERE source_url IS NOT NULL;
SELECT id, license, source_url FROM sounds WHERE source_url IS NOT NULL;
```

这份清单记录来源和已查到的条款，单条资料的授权仍以原始来源和权利人声明为准。公开再分发时，需逐项核验第三方内容、署名和使用范围。
