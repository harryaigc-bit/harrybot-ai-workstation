// WorldMap V2 control accounting: every control of the frozen atlas (workstation.html → 204 entries) is
// either wired to a real capability, wired but limited (PARTIAL), shown disabled with a reason, superseded by
// the embedded-U3 architecture, or removed (the six prototype-only DEMO controls).
//
//   node scripts/worldmap-v2/control-map.mjs          writes docs/worldmap-v2/UI_TO_API_MAPPING.md (+ .json)
//   node scripts/worldmap-v2/control-map.mjs --check  fails when a control is unaccounted for or has no UI tag
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const atlas = JSON.parse(readFileSync(join(root, 'docs/worldmap-v2/control-atlas.json'), 'utf8'));

const S = 'SUPPORTED';
const P = 'PARTIAL';
const D = 'DISABLED';
const X = 'SUPERSEDED';
const R = 'REMOVED';

const IPC = 'hairuiboAPI.worldMapV2';
// id | prefix → [status, where in the UI, real capability / call, note]
const EXACT = {
  'ENTRY-NEWMAP': [
    S,
    '地图库 · 顶部',
    `${IPC}.catalogCreate + engine createWorld`,
    '空白 / 生成 / 导入三种新建',
  ],
  'ENTRY-TAB-PROJECT': [S, '地图库 · 页签', `${IPC}.catalogList`, ''],
  'ENTRY-TAB-LIBRARY': [S, '地图库 · 页签', `${IPC}.templateList`, ''],
  'ENTRY-SEARCH': [S, '地图库 · 顶部', '按名称过滤已读取的目录', '客户端过滤'],
  'ENTRY-OPEN-CARD': [
    S,
    '地图库 · 卡片',
    `openSavedWorld → ${IPC}.request LIST/LOAD + 分页会话`,
    '',
  ],
  'ENTRY-CARD-MENU': [
    S,
    '地图库 · 卡片 ⋯',
    `打开 / 存为全局模板（${IPC}.portability TEMPLATE_ADD）`,
    '',
  ],
  'ENTRY-LIB-ADD': [S, '地图库 · 模板卡片', `${IPC}.templateInstantiate`, '创建独立副本'],
  'ENTRY-LIB-SAVE': [S, '更多 / 卡片菜单 → 对话框', `${IPC}.portability TEMPLATE_ADD`, '需已保存'],
  'ENTRY-BACK': [S, '编辑器顶栏 “地图库”', '离开保护 → 关闭会话 → 地图库视图', ''],
  'ENTRY-EXIT': [X, '—', '—', '地图直接嵌在作品集 / 数据库的 U3 里，没有需要退出的独立页面'],
  'ENTRY-SWITCH-MAP': [S, '右侧“层级”页签', '离开保护 → 关闭当前会话 → openSavedWorld', ''],
  'VIEW-2D': [S, '顶栏', 'Terrain2DView（同一文档的派生视图）', ''],
  'VIEW-3D': [S, '顶栏', 'Terrain3DView（Three.js，同一文档）', ''],
  'VIEW-CONTOUR': [S, '顶栏', 'Terrain2DView contour 模式', ''],
  'VIEW-SHADED': [S, '顶栏', 'Terrain2DView hillshade 模式', ''],
  'VIEW-INTERVAL': [S, '舞台右上', 'UnifiedViewport.setContours', ''],
  'VIEW-GRID': [S, '舞台右上', 'OverlayPainter 网格与比例尺', ''],
  'VIEW-VEREXAG': [
    S,
    '舞台右上（3D）',
    'Terrain3DView 场景纵向缩放（仅显示）',
    '拾取时按夸张反算，不改数据',
  ],
  'CAM-RESET': [S, '舞台左下', 'fitWorld + OrbitControls 复位', ''],
  'CAM-FOCUS': [S, '舞台左下', 'focusSelection（对象 / 框选区域）', ''],
  'CAM-ZOOM-IN': [S, '舞台左下', '2D 视窗缩放 / 3D 相机推进', ''],
  'CAM-ZOOM-OUT': [S, '舞台左下', '2D 视窗缩放 / 3D 相机拉远', ''],
  'CAM-TILT': [S, '舞台左下（3D）', 'Terrain3DView 相机俯角', ''],
  'TOOL-DOCK': [S, '顶栏', '界面状态', ''],
  'TOOL-SELECT': [S, '左侧工具栏', 'GestureHandler → ProjectionPick', ''],
  'TOOL-PAN': [S, '左侧工具栏', '2D 平移 / OrbitControls PAN', ''],
  'TOOL-TERRAIN': [S, '左侧工具栏', '打开地形笔刷面板', ''],
  'TOOL-PREC': [S, '左侧工具栏', '打开数值编辑面板', ''],
  'TOOL-WATER': [S, '左侧工具栏', '打开水系面板', ''],
  'TOOL-ROAD': [S, '左侧工具栏', '打开道路面板', ''],
  'TOOL-BUILD': [S, '左侧工具栏', '打开建筑面板', ''],
  'TOOL-OBJECT': [S, '左侧工具栏', '打开对象面板', ''],
  'TOOL-EXPAND': [S, '左侧工具栏', '打开扩展面板', ''],
  'TOOL-REGION': [S, '左侧工具栏', 'DirectSelectionController（导出 / 恢复范围）', ''],
  'TOOL-CLOSE-PANEL': [S, '工具面板', '关闭面板（有未应用草稿时拒绝）', ''],
  'STATUS-SYNC': [S, '状态栏', '修订号 / 同步状态说明', ''],
  'STATUS-RENDER-RETRY': [S, '横幅 / 状态栏', 'WorldEditor.retryRender（重新派生 2D / 3D）', ''],
  'MENU-MORE': [S, '顶栏', '导入 / 单位与缩放 / 存为模板', ''],
  'BRUSH-STROKE': [S, '画布手势', 'brushWorld（一笔一条撤销记录）', ''],
  'BLD-IMPORT': [
    S,
    '建筑面板',
    'parseModelImport + SceneEditor PUT_OBJECT(asset)',
    'GLB / glTF / OBJ，≤ 8 MB',
  ],
  'OBJ-ITEM': [
    P,
    '右侧“对象库”',
    'SceneEditor PUT_OBJECT',
    '引擎提供：树 / 围栏 / 障碍物 / 家具（仅房间）/ 导入模型',
  ],
  'OBJ-PLACE-CLICK': [S, '画布手势', 'SceneEditor PUT_OBJECT', ''],
  'EXP-EDGE-PROMPT': [S, '舞台浮层', '提示后打开扩展面板；不自动扩展', ''],
  'FLOOR-SELECT': [S, '楼层条', 'enterLevel(floor)', ''],
  'FLOOR-VIS': [P, '楼层条', 'SceneProjection.floor（一次只显示一层）', '不支持任意多层独立隐藏'],
  'ROOM-ENTER': [S, '画布点击 / 层级页签', 'enterLevel(room)', ''],
  'FURN-SELECT': [S, '画布点击 / 层级页签', 'enterLevel(furn)', ''],
  'FURN-ADD': [S, '楼层条', 'SceneEditor PUT_OBJECT(FURNITURE，挂在房间下)', ''],
  'SAVE-BTN': [S, '顶栏', 'UnifiedWorldSession.save → RevisionStore（不可变版本）', '只有手动保存'],
  'SAVE-DLG-SAVE': [S, '离开确认', 'ed.save() 后继续离开', ''],
  'SAVE-DLG-DISCARD': [S, '离开确认', '丢弃草稿后继续离开', ''],
  'SAVE-DLG-CANCEL': [S, '离开确认', '留在编辑器', ''],
  'SAVE-RETRY': [S, '横幅', '用同一份内容重试保存', ''],
  'SAVE-CONFLICT-COPY': [D, '冲突对话框', '—', '暂不支持把草稿另存为新地图；按钮禁用并说明原因'],
  'SAVE-CONFLICT-RELOAD': [S, '冲突对话框', 'discardToSaved（载入最新保存版本）', '需确认'],
  'SAVE-CONFLICT-CANCEL': [S, '冲突对话框', '稍后处理', ''],
  'DRAFT-KEEP': [S, '横幅', '继续编辑恢复出的草稿', ''],
  'DRAFT-DISCARD': [S, '横幅', 'discardToSaved', '需确认'],
  'STATE-READONLY-NOTICE': [S, '横幅', '项目只读（Main 判定）→ 所有写入被拒绝', ''],
  'HIST-UNDO': [S, '顶栏', 'UnifiedWorldSession.history(true)', ''],
  'HIST-REDO': [S, '顶栏', 'UnifiedWorldSession.history(false)', ''],
  'HIST-OPEN': [S, '顶栏', '历史对话框', ''],
  'HIST-REV': [S, '历史对话框', `${IPC}.request LIST / LOAD`, ''],
  'HIST-SCOPE': [S, '历史对话框', 'previewSelectiveRestore（整图 / 对象 / 图层 / 地形区域）', ''],
  'HIST-RESTORE': [S, '历史对话框', 'restoreHistoricalWorld（成为草稿，可撤销）', ''],
  'HIST-CLOSE': [S, '历史对话框', '—', ''],
  'CRE-TAB-BLANK': [S, '新建对话框', 'blankTerrainInput', ''],
  'CRE-TAB-GEN': [S, '新建对话框', 'generateTerrain（确定性）', ''],
  'CRE-TAB-IMPORT': [
    S,
    '新建对话框',
    'importPngHeightmap / proposeMeshConversion / .wmv2 导入',
    '',
  ],
  'CRE-NAME': [S, '新建对话框', 'catalogCreate.name', ''],
  'CRE-SIZE': [S, '新建对话框', '地形坐标系 spacing = 边长 ÷ (格点数 − 1)', '200–40000 米'],
  'CRE-UNIT': [S, '新建对话框', '场景 displayUnit / abstractUnitsPerMeter', ''],
  'CRE-RES': [S, '新建对话框', '分页地形格点数', ''],
  'CRE-BASE': [S, '新建对话框', 'baseElevation', ''],
  'CRE-GEN-RELIEF': [S, '新建对话框', 'generateTerrain amplitude', ''],
  'CRE-GEN-MOUNTAIN': [S, '新建对话框', 'generateTerrain wavelength', ''],
  'CRE-GEN-RIVERS': [D, '新建对话框', '—', '引擎不随地形生成河流；禁用并说明可用“水系 → 绘制河流”'],
  'CRE-GEN-SEED': [S, '新建对话框', 'generateTerrain seed', ''],
  'CRE-GEN-NL': [D, '新建对话框', '—', '没有配置在线生成服务；禁用并说明'],
  'CRE-IMP-FILE': [
    P,
    '新建对话框',
    'inspectHeightmap / parseModelImport / packageImport',
    '支持 PNG 灰度、GLB / glTF / OBJ、.wmv2；JPG / TIFF / FBX 给出明确的不支持提示',
  ],
  'CRE-IMP-MODE-TERRAIN': [S, '新建对话框', 'proposeMeshConversion → 新地图', ''],
  'CRE-IMP-MODE-MODEL': [S, '新建对话框', '独立模型对象（需在编辑器内）', ''],
  'CRE-IMP-AXIS': [S, '新建对话框', 'proposeMeshConversion axis', ''],
  'CRE-IMP-UNIT': [S, '新建对话框', 'proposeMeshConversion sourceUnit', '米 / 厘米 / 英尺'],
  'CRE-IMP-PREVIEW': [S, '新建对话框', '转换预览与诊断（paintRevisionPreview）', ''],
  'CRE-CONFIRM': [S, '新建对话框', 'catalogCreate → createWorld → 编辑器', '保存前不进入作品列表'],
  'CRE-CANCEL': [S, '新建对话框', '—', ''],
  'UNIT-OPEN': [S, '更多菜单', '单位与缩放对话框', ''],
  'UNIT-MODE-DISPLAY': [S, '单位对话框', 'previewDisplayUnits', ''],
  'UNIT-MODE-SCALE': [S, '单位对话框', 'previewWorldScale', ''],
  'UNIT-DISPLAY': [S, '单位对话框', 'previewDisplayUnits', ''],
  'UNIT-CUSTOM': [S, '单位对话框', 'abstractUnitsPerMeter', ''],
  'UNIT-FACTOR': [S, '单位对话框', 'previewWorldScale factor（0.01–100）', ''],
  'UNIT-ANCHOR': [
    P,
    '单位对话框',
    'previewWorldScale（以世界原点为中心）',
    '其他锚点暂不支持，下拉框只提供世界原点',
  ],
  'UNIT-CONFIRM': [S, '单位对话框', '一次可撤销操作', ''],
  'UNIT-CANCEL': [S, '单位对话框', '—', ''],
  'OUT-OPEN': [S, '顶栏', '导出对话框', ''],
  'OUT-IMPORT-OPEN': [S, '更多菜单', '导入（新建对话框 · 导入页签）', ''],
  'OUT-FORMAT': [
    S,
    '导出对话框',
    'GLB / glTF / OBJ（exportSceneGeometry）/ 原生 .wmv2（PACKAGE_EXPORT）',
    '',
  ],
  'OUT-RANGE': [S, '导出对话框', '整张地图 / 框选区域', ''],
  'OUT-REGION-DRAW': [S, '导出对话框', 'startRegion → onRegionDone 重新打开', ''],
  'OUT-COORD': [S, '导出对话框', 'GeometryExportOptions.coordinates', ''],
  'OUT-ORG': [S, '导出对话框', 'GeometryExportOptions.merged', ''],
  'OUT-MATERIAL': [
    S,
    '导出对话框',
    'GeometryExportOptions.geometryOnly',
    '贴图随 GLB / glTF 一起写出',
  ],
  'OUT-START': [S, '导出对话框', `ExportJob → ${IPC}.portability PUBLISH（校验后发布）`, ''],
  'OUT-CANCEL-RUN': [S, '导出对话框', 'AbortSignal + portability CANCEL', ''],
  'OUT-RETRY': [S, '导出对话框', '回到设置', ''],
  'OUT-DONE': [S, '导出对话框', `${IPC}.deliver（原生文件夹选择，渲染进程看不到路径）`, ''],
  'OUT-CLOSE': [S, '导出对话框', '—', ''],
  'GEN-OPEN': [S, '顶栏', '生成对话框', ''],
  'GEN-PROMPT': [
    P,
    '生成对话框',
    'GenerateSceneRequest.prompt（只记入来源信息）',
    '离线生成器不理解自然语言',
  ],
  'GEN-SCOPE-NEW': [D, '生成对话框', '—', '请用“新建地图 → 生成地形”；按钮禁用并说明'],
  'GEN-SCOPE-ADD': [S, '生成对话框', 'GenerateSceneRequest.mode=ADD', ''],
  'GEN-START': [
    S,
    '生成对话框',
    'offlineSceneWorkerExecutor → generateOfflineScene',
    '确定性离线；在线服务未配置',
  ],
  'GEN-CANCEL-RUN': [S, '生成对话框', 'AbortSignal（终止 worker）', ''],
  'GEN-LAYER-CHECK': [P, '生成对话框', 'allowedElements', '类别在生成前选择，而不是生成后勾选'],
  'GEN-ACCEPT': [S, '生成预览', 'validateScenePlan → session.restore（一次可撤销操作）', ''],
  'GEN-REJECT': [S, '生成预览', '丢弃预览', ''],
  'GEN-RETRY': [S, '生成对话框', '返回修改', ''],
  'DEMO-MENU': [R, '—', '—', '原型专用诊断控件，不进入产品'],
  'DEMO-SAVE-FAIL': [R, '—', '—', '原型专用诊断控件，不进入产品'],
  'DEMO-SAVE-CONFLICT': [R, '—', '—', '原型专用诊断控件，不进入产品'],
  'DEMO-READONLY': [R, '—', '—', '原型专用诊断控件，不进入产品'],
  'DEMO-RENDER-FAIL': [R, '—', '—', '原型专用诊断控件，不进入产品'],
  'DEMO-DRAFT': [R, '—', '—', '原型专用诊断控件，不进入产品'],
};
const PREFIX = [
  ['BRUSH-', [S, '地形笔刷面板', 'brushWorld / UnifiedWorldSession.apply', '']],
  [
    'PREC-',
    [
      S,
      '数值编辑面板',
      'previewControlPointConstraint / previewSlopeConstraint',
      '坐标对齐网格，应用后一次撤销记录',
    ],
  ],
  [
    'WATER-',
    [S, '水系面板', 'DirectSceneController 创建 RIVER / LAKE（+ previewConstruction 开挖）', ''],
  ],
  ['ROAD-', [S, '道路面板', 'DirectSceneController 创建 ROAD（+ 自动修整地形）', '']],
  ['BLD-', [S, '建筑面板', 'DirectSceneController 创建 BUILDING；previewBuildingFloorCount', '']],
  ['OBJ-', [S, '对象面板 / 对象库', 'SceneEditor PUT_OBJECT / BATCH（点 / 区域 / 路径排布）', '']],
  ['EXP-', [S, '扩展面板', 'planTerrainExpansion（预览后一次可撤销操作）', '']],
  ['LAYER-', [S, '右侧“图层”页签', 'SceneEditor PUT_LAYER / 当前图层', '']],
  ['INSP-', [S, '右侧“属性”页签', 'SceneEditor PUT_OBJECT / DELETE_SUBTREE / replaceModel', '']],
  ['HIER-', [S, '层级页签 / 面包屑 / 楼层条', 'enterLevel（世界→建筑→楼层→房间→家具）', '']],
  ['CUTAWAY', [S, '楼层条', 'SceneProjection.cutaway', '']],
  ['INTERIOR-RESTORE', [S, '楼层条', 'restoreFullBuilding', '']],
];

function rowOf(control) {
  const hit = EXACT[control.id] ?? PREFIX.find(([p]) => control.id.startsWith(p))?.[1];
  return hit
    ? { ...control, status: hit[0], where: hit[1], capability: hit[2], note: hit[3] }
    : null;
}

const rows = atlas.controls.map(rowOf);

// Controls the real architecture needs that the atlas does not list. They are tagged in the UI like the
// atlas controls and counted separately, so the atlas arithmetic stays exact.
const ADDED = [
  ['HIER-TAB', '层级页签', S, '右侧面板 · 页签', '层级树与地图切换（同一文档的派生视图）'],
  ['DB-WORK-SELECT', '选择作品', S, '数据库 · 作品地图', '选择作品后打开该作品自己的地图会话'],
  [
    'OBJ-IMPORT-FILE',
    '导入模型文件',
    S,
    '对象库',
    '选择 GLB / glTF / OBJ 文件 → 作为独立模型对象放置',
  ],
  [
    'OUT-DELIVER',
    '保存到文件夹…',
    S,
    '导出对话框',
    `${IPC}.deliver（原生文件夹对话框，主进程写入）`,
  ],
  [
    'SAVE-CONFLICT-OPEN',
    '处理冲突',
    S,
    '状态栏 · 保存冲突横幅',
    '打开保存冲突对话框（编辑不会丢失）',
  ],
  ['GEN-SCOPE-REPLACE', '替换范围内的内容', S, '生成对话框', '确定性离线场景生成 · 替换所选范围'],
  ['GEN-LIVE', '在线生成', D, '生成对话框', '—（未配置，不生成任何结果）'],
].map(([id, label, status, where, capability]) => ({
  id,
  label,
  status,
  where,
  capability,
  note: '',
}));
const missing = atlas.controls.filter((_c, i) => rows[i] === null).map((c) => c.id);

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory()
      ? sources(p)
      : /\.tsx?$/.test(name)
        ? [readFileSync(p, 'utf8')]
        : [];
  });
}
const code = sources(join(root, 'apps/desktop/src/renderer/worldmap')).join('\n');
const tagged = new Set(
  [...code.matchAll(/["'`]([A-Z0-9]+(?:-[A-Z0-9]+)+|CUTAWAY)["'`]/g)].map((m) => m[1]),
);
// <Actions ctl="WATER" /> derives WATER-CANCEL / WATER-APPLY
for (const m of code.matchAll(/ctl="([A-Z]+)"/g)) {
  tagged.add(`${m[1]}-CANCEL`);
  tagged.add(`${m[1]}-APPLY`);
}
// entries of the 更多 menu are context-menu items, not elements with their own tag
for (const id of ['UNIT-OPEN', 'OUT-IMPORT-OPEN']) tagged.add(id);
const gestures = new Set(
  [...code.matchAll(/data-wm-gestures="([^"]+)"/g)].flatMap((m) => m[1].split(' ')),
);
const untagged = rows
  .filter((r) => r && (r.status === S || r.status === P || r.status === D))
  .filter((r) => !tagged.has(r.id) && !gestures.has(r.id))
  .map((r) => r.id);

if (process.argv.includes('--check')) {
  const errors = [];
  if (atlas.total !== 204 || atlas.controls.length !== 204)
    errors.push('atlas must list 204 controls');
  if (missing.length) errors.push(`unaccounted controls: ${missing.join(', ')}`);
  if (untagged.length) errors.push(`controls without a UI tag: ${untagged.join(', ')}`);
  const addedUntagged = ADDED.filter((a) => !tagged.has(a.id)).map((a) => a.id);
  if (addedUntagged.length)
    errors.push(`added controls without a UI tag: ${addedUntagged.join(', ')}`);
  const removed = rows.filter((r) => r?.status === R).length;
  if (removed !== 6) errors.push(`expected 6 removed prototype controls, got ${removed}`);
  const demoLeft = [...tagged].filter((t) => t.startsWith('DEMO-'));
  if (demoLeft.length) errors.push(`prototype controls present in the UI: ${demoLeft.join(', ')}`);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log(`control map OK: ${rows.length} controls accounted for`);
} else {
  const count = (s) => rows.filter((r) => r.status === s).length;
  const lines = [
    '# WorldMap V2 · UI → API mapping',
    '',
    `Generated by \`scripts/worldmap-v2/control-map.mjs\` from the frozen atlas (\`docs/worldmap-v2/control-atlas.json\`, ${atlas.total} controls).`,
    '',
    `| Status | Count |`,
    `| --- | ---: |`,
    `| SUPPORTED (wired to a real capability) | ${count(S)} |`,
    `| PARTIAL (wired; the limit is stated in the UI) | ${count(P)} |`,
    `| DISABLED (shown, disabled, with the reason) | ${count(D)} |`,
    `| SUPERSEDED (replaced by the embedded-U3 architecture) | ${count(X)} |`,
    `| REMOVED (prototype-only DEMO controls) | ${count(R)} |`,
    `| **Total** | **${rows.length}** |`,
    '',
    `Atlas production controls = ${rows.length - count(R)} (204 atlas entries − 6 prototype-only DEMO controls).`,
    `Of these ${rows.length - count(R) - count(X)} exist in the UI (${count(S)} + ${count(P)} + ${count(D)}); ${count(X)} (\`ENTRY-EXIT\`) is superseded by the embedded-U3 architecture and has no control. The six REMOVED controls are absent from the UI.`,
    `${ADDED.length} further controls are not in the atlas but are needed by the real architecture (listed after the table). Controls present in the UI: ${rows.length - count(R) - count(X)} + ${ADDED.length} = ${rows.length - count(R) - count(X) + ADDED.length}.`,
    '',
    '| Control | Label | Status | Where | Capability / call | Note |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| \`${r.id}\` | ${r.label} | ${r.status} | ${r.where} | ${r.capability} | ${r.note} |`,
    ),
    '',
    '## Added beyond the atlas',
    '',
    '| Control | Label | Status | Where | Capability / call |',
    '| --- | --- | --- | --- | --- |',
    ...ADDED.map(
      (r) => `| \`${r.id}\` | ${r.label} | ${r.status} | ${r.where} | ${r.capability} |`,
    ),
    '',
  ];
  writeFileSync(join(root, 'docs/worldmap-v2/UI_TO_API_MAPPING.md'), lines.join('\n'));
  writeFileSync(
    join(root, 'docs/worldmap-v2/ui-to-api-mapping.json'),
    JSON.stringify(
      {
        atlas: rows.map(({ id, label, status, where, capability, note }) => ({
          id,
          label,
          status,
          where,
          capability,
          note,
        })),
        added: ADDED,
      },
      null,
      1,
    ),
  );
  console.log(
    `written: ${rows.length} controls (${missing.length} unaccounted, ${untagged.length} untagged)`,
  );
}
