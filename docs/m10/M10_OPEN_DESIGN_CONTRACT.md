# M10 Open Design authoritative UI handoff

Authority: user clarification attachment `70dbe30d-168b-4938-8ec3-acc574ca8077`, 2026-10-10. The user supplies the completed handoff analysis below; production baseline is m09-final and source absence is explicitly not a Hard Blocker. This supersedes pending-source notes in the initial PRECHECK.

```text
《M10 Open Design UI正式解析结果与继续开发指令》
当前澄清项已解决。
不要继续寻找一个已合入m09-final的Open Design Renderer分支。
用户提供的Open Design包已经完成审计。
M10以m09-final作为生产代码基线，以本指令解析出的Open Design作品集合同作为UI实现依据。
继续原M10 PRECHECK和A01-A14，不因现有Renderer缺少作品集生产页STOP。

1.UI来源
Open Design包：
给cluade的ui(1).zip
核心作品集来源：
portfolio.html
pf-store.js
workstation.html
app.css
workspace-memory-design.md
DESIGN-HANDOFF.md
DESIGN-MANIFEST.json

该包属于Open Design implementation handoff。
portfolio.html是作品集视觉和交互合同。
pf-store.js是作品段和时间线语义参考。
workspace-memory-design.md是工作区恢复合同。
app.css是视觉token和布局参考。

2.禁止复制的原型实现
禁止把以下原型技术直接移植到正式软件：
iframe常驻模块
workstation.html模块iframe壳
localStorage业务持久化
sessionStorage业务持久化
window.name业务持久化
window.OdPF作为正式Store
postMessage作为正式模块业务数据总线
浏览器页面常驻代替数据库保存
PROTOTYPE ONLY徽标
示例作品数据
示例Prompt
示例角色
示例视频结果

正式实现继续使用现有Electron：
Renderer
Preload
Main
Service
Repository
Project DB
ProjectSession

3.业务数据与Workspace State必须分离
业务数据进入Project DB：
时间线总时长
时间比例
Node
段
段顺序
Prompt绑定
角色绑定
Shot绑定
GenerationSegment绑定
ExecutionPackage绑定
VideoResult绑定

Workspace State独立保存：
当前作品
当前幕/集
当前段
当前Node
当前滚动位置
当前时间线视图位置
当前展开状态
当前页面上下文

Workspace State不得保存业务事实。
恢复顺序：
先恢复业务数据
再应用Workspace State定位。

4.U1合同
继续使用工作站现有正式U1。
作品集为一级入口。
不要因为Open Design原型重构整个全局Shell。
不要修改其他模块U1。

作品集生产页视觉参考保持Open Design：
左侧窄U1
中间紧凑U2
右侧大面积U3

M10只实现作品集所需部分。
最终全局尺寸和视觉统一仍由M14处理。

5.U2第一级
作品集进入后首先显示：
电影台
短剧台
创意广告 即将上线

电影台和短剧台作品数据独立。

6.U2第二级
选择电影台或短剧台后进入作品列表。
第一行：
添加作品

下面：
已有作品

提供返回作品集上一级入口。

不要把平台、作品、幕/集同时堆在一个U2页面。

7.U2第三级
选择作品后：
顶部返回电影台或短剧台
显示作品名称

第一项：
作品总览

电影作品下面显示：
幕

短剧作品下面显示：
集

电影必须使用“幕”。
短剧必须使用“集”。

8.作品总览U3
未选择具体幕/集时保留四个入口：
作品简介
大纲
角色关系图
地图

M10只接已有正式数据和必要导航。
不要重新开发这些模块。
不要重新设计独立工具窗口系统。
现有生产代码已有等价能力时复用。

9.具体幕/集U3
选择具体幕/集后：
作品总览四入口退出当前生产视图。

U3正式生产页固定三大区域：
时间线
段间管理
视频区域

默认顺序：
时间线
段间管理
视频区域

用户总设置选择视频置顶时：
视频区域
时间线
段间管理

三部分使用同一个U3纵向滚动容器。

10.U3顶部
显示：
当前幕/集名称
当前作品名称标签
保存状态

例如：
第一幕 · 退潮
潮汐之下

不得显示：
PROTOTYPE ONLY

保存状态必须来自真实持久化状态。
保存失败不得继续显示“已自动保存”。

11.时间线
Open Design时间线必须正式实现。

包含：
总时长
时间比例
横向可滚动Timeline
Node
Node名称
Node时间
相邻Node形成的段
Node之间“+”

总时长：
没有固定15秒限制
没有固定300秒限制
允许30秒
300秒
600秒
1200秒
或更长

总时长不得缩短到最后一个Node之前。
增加总时长只扩展尾部，不修改已有Node。

12.时间比例
原型提供：
0.6×
1×
1.6×

M10可保持这三个已确认档位。
时间比例只影响时间线显示比例。
不得改变真实业务时长。

13.Node交互
Node在线形时间线上。
左键拖动调整时间。
不得越过相邻Node。
相邻Node至少保持合法间隔。

Node名称最多12字。

Node右键：
编辑节点
删除节点

时间线空白处右键：
在当前位置新增节点

至少保留形成有效时间线所需Node数量。
删除Node必须正确更新段结构和绑定关系。
不得静默丢失段业务数据。

14.段语义
两个相邻Node之间是一个作品集“段”。

UI统一显示：
第1段
第2段
第3段

禁止正式UI继续显示：
Segment 1
Segment 2

内部已有技术类型可继续使用Segment命名。

作品集段：
没有15秒上限。

作品集段 != Shot
作品集段 != GenerationSegment
作品集段 != ExecutionTask

GenerationSegment时长限制来自目标模型Capability。

15.段快捷切换
保留Open Design段快捷切换区域。

每个段显示：
第N段
起始时间
结束时间

点击后切换当前段。
当前段有明确selected状态。

点击时间线Node之间“+”：
选择对应段
滚动到段间管理区域。

16.段间管理
固定三个区域：
提示词管理
角色资产
镜头资产

桌面宽屏参考Open Design三列布局。
原型比例约：
提示词 1
角色资产 1.35
镜头资产 1

不要改成其他三块结构。
不要新增第四个核心管理块。

17.提示词管理区
不得复制第二套Prompt Engine。

使用M09真实：
Prompt Variant
Prompt Version
active/adopted
history
stale
needs-regeneration
userEdited
targetModel
modelVersion
outputMode
generationMode

提供：
当前Prompt摘要
当前采用Version
必要状态
在提示词页中打开

保存的是引用和业务绑定。
不得因为UI方便建立新的Prompt事实源。

模型切换仍从Director IR重新编译。
禁止Prompt-to-Prompt翻译。

18.提示词页到作品集
Open Design原型已有“保存到作品集段”的概念。

正式实现改为：
Prompt Workspace
→选择作品
→选择幕/集
→选择已有段或新建段
→绑定Prompt Variant/Version

必须使用正式Service/IPC。
不得使用OdPF/postMessage/localStorage。

冲突时：
不得静默覆盖已经存在的Prompt绑定。
需要返回明确冲突状态供UI处理。

19.角色资产区
固定角色卡结构：
一个角色一个矩形卡

卡片从上到下：
面部特写
人物名称
身份标签
管理角色关联

空位：
同尺寸“请添加角色”卡。

不得把一个角色拆成多张碎片卡。

20.角色数据规则
角色数据来源：
正式角色库。

作品集保存：
角色引用
作品快照
段关联
必要资产关联

不得复制另一套角色库。

角色导入作品后：
不自动同步角色库更新。

如果角色库有更新：
显示更新状态
由用户主动选择同步。

保留：
一键同步

同步必须经过正式Service并有真实结果。
不得使用纯UI toast假同步。

21.管理角色关联
用于当前段内：
角色
服装
物品
状态
角色相关资产
必要出场关系

删除当前段角色：
只删除该段关联
不得默认删除角色库本体。

22.镜头资产区
镜头资产固定为第三块。

用途：
管理当前段/Shot所需镜头资产。

Open Design明确：
最终按钮和字段尚未冻结。

因此M10只实现业务必须的最小功能：
Shot列表
Shot顺序
基础状态
关联资产
Prompt绑定状态
GenerationSegment数量或必要摘要
必要的添加/选择/删除入口

不得自行设计复杂镜头卡。
不得自行增加大量未确认字段。
最终详细视觉留M14。

23.Shot规则
作品Shot实例与镜头数据库模板必须区分。

Director Core规划可以生成Shot。
人工可以修改允许字段。
人工修改必须保留provenance。
重新规划不得静默覆盖人工确认内容。

24.GenerationSegment
GenerationSegment显示属于生成层。

作品集段内部允许：
多个Shot
每个Shot允许多个GenerationSegment

H3时长限制只作用于GenerationSegment。
其他模型使用各自Capability。

不得因为GenerationSegment限制修改作品集段时长。

25.视频区域
保留Open Design小型视频区域。

视觉参考：
16:9
最大宽度约400px
不要重新做占据半屏的大播放器。

默认：
置底

总设置支持：
置顶
置底

默认值：
置底

26.视频区域功能范围
M10只显示和管理已有VideoResult。

至少支持：
生成结果列表/当前结果
adopted result
状态
来源GenerationSegment
来源ExecutionPackage
缺失文件状态

播放器全部按钮尚未冻结。
不要自行添加：
完整剪辑控制
复杂播放器工具栏
直接云生成按钮
导出工作台

这些不属于当前UI冻结内容。

27.Open Design视觉合同
仅作品集页面参考现有Open Design视觉语言。

主要token：
背景白色
surface #f5f5f7
主文字 #1d1d1f
次文字 #424245
muted #6e6e73
border #d2d2d7
accent #0071e3

圆角参考：
8px
12px
18px
pill

motion参考：
150ms
220ms

不要引入新的渐变主题。
不要变成框架默认Material UI。
不要使用大面积彩色卡片。

28.作品生产页空间关系
U3必须占主要空间。
时间线使用主要横向宽度。
Timeline自身允许横向滚动。
U3整体纵向滚动。

段间管理三块保持同一行优先。
如果当前生产Electron窗口宽度不足，再做合理自适应。
M10重点验收：
1366×768
1440×900
1920×1080

不得因为时间线过长让整个应用产生横向页面滚动。
只允许时间线容器自身横向滚动。

29.工作区恢复
必须实现Open Design要求的“返回即恢复现场”。

至少保存Workspace State：
platform
workId
actOrEpisodeId
segmentId
selectedNodeId
U3 scroll position
timeline display scale
必要展开状态

离开作品集进入：
提示词
写作台
角色库
数据库
工作流

再返回：
恢复离开时位置。

完全退出应用再启动并打开项目：
恢复业务数据
恢复合理Workspace State。

30.恢复边界
Workspace State指向已删除段：
回退相邻有效段。

指向已删除Node：
取消Node选择。

滚动位置超出范围：
限制到有效范围。

多个作品、幕、集：
Workspace State必须隔离。
不得串状态。

31.正式持久化
业务数据必须写Project DB。
不得以React state代替。
不得以页面不卸载代替。
不得以localStorage代替。

Workspace State可使用现有正式Workspace持久化机制。
不存在时按M10合同建立独立状态存储。
不得混入Prompt/Character/Shot业务事实。

32.自动保存
Open Design显示“已自动保存”。

正式实现必须有真实状态：
saving
saved
error

只有数据库写入成功：
显示已自动保存。

保存失败：
显示明确错误。
保留用户编辑内容。
提供现有设计体系允许的重试方式。

33.与M09连接
M10必须直接消费M09正式能力：
Prompt Variant
Prompt Version
Director IR
Director Planning
Asset Reference
GenerationExecutionPackage
Provider capability metadata

不得复制M09数据结构形成第二事实源。

34.现有m09-final没有作品集生产页
这不是Hard Blocker。

允许A12基于当前正式React/Electron Renderer新增作品集生产页面。

实现方式：
使用当前Renderer框架和组件体系
复用现有U1
接入正式U2
新增Portfolio U3
接入Main/Preload/Service/Repository

不要把portfolio.html直接塞进iframe。
不要把HTML字符串模板直接搬进React。
不要运行prototype shell作为产品页面。

35.实现顺序
继续执行原M10 A01-A14。

A01-A11优先完成：
正式数据合同
Portfolio Segment
Prompt binding
Character binding
Shot binding
GenerationSegment binding
ExecutionPackage binding
VideoResult
Persistence
Service
Main
IPC
Preload

A12正式实现本指令定义的Open Design作品集Renderer。

A13执行真实Movie/Short Drama E2E。

A14执行完整回归和视觉/运行验收。

不要因为A12页面当前不存在提前STOP。

36.A12组件边界建议
名称根据现有仓库规范确定，不得机械创建重复组件。

逻辑边界至少应存在：
PortfolioNavigator
PortfolioOverview
ActEpisodeWorkspace
Timeline
TimelineNode
PortfolioSegmentSelector
SegmentWorkspace
SegmentPromptPanel
SegmentCharacterPanel
SegmentShotPanel
PortfolioVideoArea
PortfolioWorkspaceState

如果现有组件已有等价能力：
复用。

不要为符合这些名称重复造组件。

37.A12视觉验收
对照Open Design作品集截图和portfolio.html验收。

必须确认：
U1/U2/U3层次一致
电影台三级跳转正确
短剧台三级跳转正确
时间线视觉关系正确
Node在线上
段位于相邻Node之间
+位于相邻Node中间
段快捷切换存在
段间三块顺序正确
角色卡结构正确
视频区域大小关系正确
默认视频置底
设置后视频可置顶
U3纵向滚动正确
Timeline横向滚动正确
无PROTOTYPE ONLY标记
无示例数据泄漏

38.术语修正
Open Design旧截图中的：
Segment 1
Segment 2

正式M10 UI改为：
第1段
第2段

允许开发代码继续使用：
Segment
PortfolioSegment
GenerationSegment

用户UI不得把作品段与GenerationSegment混淆。

39.移除旧15秒警告
旧截图中出现过“该段超过15秒”的作品段提示。

当前Open Design代码和pf-store.js已经明确修正：
作品Timeline段无15秒上限。

正式M10不得实现：
作品段超过15秒警告
作品段超过15秒禁止创建
作品段超过15秒自动拆分

只在GenerationSegment层执行目标模型Capability时长规则。

40.镜头UI冻结边界
Open Design明确镜头资产按钮和字段没有完全冻结。

因此如果业务必须新增界面：
只做最小操作。
禁止自行进行完整镜头资产UI设计。

M14再根据最终UI确认完善。

41.播放器冻结边界
Open Design明确播放器详细按钮没有冻结。

M10不得自行设计完整播放器。

只需要：
预览
当前结果状态
结果选择
与GenerationSegment/ExecutionPackage的必要关联信息。

42.测试
在原M10测试基础上增加UI合同测试。

至少验证：
U2 film→work→act
U2 drama→work→episode
overview→production
timeline render
long timeline segment
node drag
node add
node edit
node delete
12字限制
segment plus
segment quick switch
prompt binding
character card
manual character sync
shot panel
video bottom
video top
workspace switch restore
application restart restore
save success
save failure
stale prompt preservation
userEdited preservation

43.真实E2E
Movie：
作品
→第一幕
→时间线
→选择一个大于15秒的作品段
→绑定Prompt Variant/Version
→绑定角色
→载入Director Shot
→生成多个GenerationSegment
→建立ExecutionPackage
→建立测试VideoResult
→离开作品集
→进入数据库
→返回作品集
→状态恢复
→完全退出
→重启
→重新打开项目
→状态和业务数据恢复

Short Drama执行同等流程。

44.最终检查
PORTFOLIO_OPEN_DESIGN_CONTRACT_PASS=YES
PORTFOLIO_U2_THREE_LEVEL_PASS=YES
PORTFOLIO_OVERVIEW_PASS=YES
TIMELINE_VISUAL_CONTRACT_PASS=YES
TIMELINE_NODE_INTERACTION_PASS=YES
PORTFOLIO_SEGMENT_UNLIMITED_PASS=YES
PORTFOLIO_SEGMENT_15S_WARNING=NO
SEGMENT_THREE_PANEL_PASS=YES
PROMPT_PANEL_PASS=YES
CHARACTER_CARD_CONTRACT_PASS=YES
CHARACTER_MANUAL_SYNC_PASS=YES
SHOT_PANEL_MINIMAL_PASS=YES
VIDEO_AREA_PASS=YES
VIDEO_POSITION_SETTING_PASS=YES
BUSINESS_DATA_PROJECT_DB_PASS=YES
WORKSPACE_STATE_SEPARATED=YES
U1_SWITCH_RESTORE_PASS=YES
RESTART_RESTORE_PASS=YES
PROTOTYPE_STORAGE_IN_PRODUCTION=NO
PROTOTYPE_BADGE_IN_PRODUCTION=NO
M14_SCOPE_LEAK=NO

45.继续执行
本澄清不是新阶段。
它属于原M10 PRECHECK对Open Design来源的正式解析。

更新：
docs/m10/M10_PRECHECK_REPORT.md

记录：
OPEN_DESIGN_UI_SOURCE=USER_PROVIDED_HANDOFF
OPEN_DESIGN_PORTFOLIO_ANALYZED=YES
PRODUCTION_RENDERER_PREEXISTED=NO
M10_A12_IMPLEMENTATION_REQUIRED=YES
M10_PRECHECK_BLOCKED_BY_UI_SOURCE=NO

随后立即继续原M10 A01-A14。
普通问题RED→GREEN后继续。
不要再次因“找不到现成Open Design页面”STOP。
完成A14和M10_COMPLETION_REPORT后再STOP。
开始执行。
```
