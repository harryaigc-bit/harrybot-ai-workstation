# 世界观设定手册实施计划

2026-11-17。用户授权：先检索影视创作需要哪些世界观内容，再修改 UI 与实际数据/智能体链路。按既有卡片与弹窗习惯实施；不增加常驻功能解释段落。

依据 Screen Australia《Story Documents — Drama》的 Setting and Storyworld、Sundance Collab 的 Worldbuilding 课程纲要、BBC Maestro / Jed Mercurio 的 Series Bible 课程资料，整理为软件自己的写作模板；这些资料没有定义一个唯一的行业强制字段标准。

- [Screen Australia](https://www.screenaustralia.gov.au/getmedia/133af42b-7abe-4ebc-a164-799c1c7a4614/Story-Documents-Drama.pdf)：时空、世界压力、群体、规则、社会文化与气质。PDF 直读返回 403，使用其官方搜索索引可读的相关段落。
- [Sundance Collab](https://collab.sundance.org/catalog/Worldbuilding-Designing-the-World-Behind-the-Story)：设定应服务角色决策与情节，规则要进入剧本并经得起漏洞检查。
- [BBC Maestro](https://assets.cdn.bbcmaestro.com/fb6bcb97c856a4db3429dc092eed5b05.pdf?version=1623169272)：创作手册为协作者规定故事、风格、主题的边界。

选择：复用现有 SETTING/RULE/FACTION 表和业务接口，不新建另一套世界观数据库。七类背景设定使用有版本的结构化字段，规则和阵营保留已有自由文本并增加具体写作要求。已有文本不迁移、不覆盖。七类为时空背景、社会日常、权力秩序、科技/特殊机制、冲突压力、视听基调、连续性约束。必填项只用于明确晋升“正式”时校验，草稿可逐步填写。

实施顺序：

1. 安装版记录原世界观、主剧本与对话摘要；复现隐藏 SETTING 和 read_writing 缺失世界观。
2. 共享定义字段、输入边界与序列化格式；主进程验证保留字段、类型、类别、同类重复与并发修改。
3. 世界设定卡片与弹窗保存真实条目，展示旧 SETTING；规则与阵营内容可填写完整创作规范；只读与失败保留草稿。
4. read_writing/agent_context 返回同一规范与世界观条目，明确现有创作写入方法，接通智能体变更刷新。实际写入仍走授权项目业务工具。
5. 类型检查、lint、构建；更新安装包及已安装软件，在独立测试作品验证保存/重开/越界/冲突/智能体读写/实时刷新，在原作品仅做完整性比对。源码 Vitest 沿用用户此前安装版验证约束，不运行；更新源测试并明确验证边界。

没有复制现有角色档案、大纲或剧情时间线进世界观；人物/地点用既有业务关联。不开新付费模型通道，不为测试调用模型创作，不推送、合并或打标签。完成后自动打开安装版。
