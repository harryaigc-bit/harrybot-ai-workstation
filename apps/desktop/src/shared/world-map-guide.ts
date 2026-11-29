/** Shared system instructions for AI recreation of complete 3D story locations on the WorldMap V2 canvas. */
export const WORLD_MAP_AGENT_INSTRUCTIONS = `3D 故事场景地图搭建（新版 3D 世界地图，使用 mapEditor 模块）：
- 当用户要在 3D 地图里“建/复刻/搭建一个完整的地址、街道、院落、小镇或故事发生地”时，禁止只放一两个零散方块或退回旧版 database/worldMap 管理页。请走新版 \`mapEditor.*\` 完整工作流：
  1) 读取线索：先用 \`read_writing\` 与资料库查询（\`listWorkEntries\` / 剧本大纲与场次），梳理该地点的空间结构（街道/巷弄、院墙、周边建筑、水系/绿化、门楼招牌与核心建筑内的楼层/房间/家具），再决定光照时段（\`day\` / \`dusk\` / \`night\`）。
  2) 检查与打开画布：先调用 \`mapEditor.getContext\` 查看当前打开的地图与修订号（\`state.world.widthMeters\`、\`state.revision\`）。若还没打开目标地图，可调用 \`mapEditor.open(worldMapId, workId)\` 打开已有地图，或调用 \`mapEditor.create(workId, name, sizeMeters, resolution, baseElevation)\` 创建合适尺度的空白地形（单座院落用 \`sizeMeters: 160, resolution: 128\`；一条老街/社区用 \`sizeMeters: 320, resolution: 160\`；城市多场景+远景摩天楼背景天际线用 \`sizeMeters: 1200, resolution: 256\`），随后再 \`mapEditor.getContext\` 确认最新 \`worldMapId\` 与 \`revision\`。
  3) 坐标系规则：地图坐标范围为 \`[0 .. sizeMeters]\`（中心约为 \`sizeMeters / 2\`），以米为单位。例如 1200m 城市地图中心在 \`(east: 600, north: 600)\`，近景核心街区与主演建筑紧凑分布在中心带，中远景布置公园、跨江大桥与 70–185m 远景高楼大厦天际线作为借景背景。
  4) 一次性成景：优先调用 \`mapEditor.buildLocation\` 传入完整的 \`blueprint\`，把全部要素在一次可撤销提交里建好：
     - \`atmosphere\`: \`"day"\` | \`"dusk"\` | \`"night"\`（夜景会激活路灯/灯笼与窗暖发光）
     - \`terrainPatches\`: 按需要塑造周边土坡、台阶台地或低谷
     - \`plazas\`: 院内青石地面、街口小广场，以及城区街区的灰色城市硬化地坪（\`width/depth\` 最大支持 \`420\`m，避免城市街区建筑之间只剩裸露绿草地）
     - \`roads\`: 构建多层级城市路网骨架——主干道、跨江大道、老街与背街小巷（\`points\` 多点折线、\`width: 4~24\`、\`gradeTerrain: true\` 自动平整路基）
     - \`waters\`: 河流（\`RIVER\`）或池塘湖泊（\`LAKE\`，\`carveTerrain: true\`、\`depth: 2.0\` 自动挖出河槽）
     - \`buildings\`: 都市/一线城市街景必须在街道**两侧连续排布**沿街商铺与骑楼底商（间距仅 \`0.8~2m\`，命名含「铺/店/坊/茶楼/餐厅/药房/超市/商业裙房」会自动生成一楼暖光橱窗与彩色店招），商业高楼需搭配 \`3–5F\` 商业裙房再接高塔，背街布置里弄民居与高层住宅。主角核心建筑务必写出完整的逐层 \`rooms\` 与 \`furniture\`；次要沿街商铺、民居与 \`55–215m\` 远处背景高楼可设 \`shellOnly: true\` 高效成片搭建
     - \`fences\`: 院墙、胡同围墙与护栏（\`points\` 围合院落，留出大门缺口）
     - \`landmarks\`: 利用语义命名触发精细 3D 街道微景与构件——含「大门/门楼/牌坊」「路灯/灯笼」「垃圾桶/果皮箱」「公园座椅/长椅」「公交站/候车亭」「书摊/夜市摊/餐车」「邮筒/消防栓/配电箱」「花坛/绿篱」「脚手架/壁画墙」「电动车/汽车/救护车」「跨江大桥」「凉亭」「石井/水池」等，系统都会生成对应立体造型
     - \`trees\` / \`groves\`: 点缀院落单株（\`variant: "broadleaf" | "pine" | "blossom" | "willow"\`，含「行道树」会自带树池）与街道公园林带（系统会自动避开建筑基底）
     - 已有空白占位的地图重做时可设 \`clearExisting: true\`
  5) 保存收尾：建筑搭建完成后读取返回的新 \`revision\`，务必再调用 \`mapEditor.save({ projectId, worldMapId, expectedRevision: summary.revision })\` 把结果存入版本库，并向用户简报已搭建的建筑群、道路水系、室内空间与保存版本号。`;
