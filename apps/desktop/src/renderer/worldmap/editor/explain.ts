/**
 * The engine reports failures as short English codes and sentences. The editor shows Chinese text that
 * says what was refused and why; anything unknown keeps the engine's own wording as the reason so
 * nothing is hidden.
 */
const TABLE: ReadonlyArray<readonly [RegExp, string]> = [
  [/SAVE_RETRY_REQUIRED/i, '上一次保存还没有完成确认，请先重试保存。'],
  [
    /REVISION_CONFLICT|STALE_EPOCH|PAGED_BRUSH_REVISION_CONFLICT/i,
    '地图在这期间已经变化，操作被拒绝，请重试。',
  ],
  [/SESSION_BUSY/i, '上一项操作还在进行，请稍候再试。'],
  [/SESSION_CLOSED|UNIFIED_WORKBENCH_DISPOSED/i, '地图已经关闭。'],
  [/READ_ONLY|只读/i, '这张地图是只读的，不能修改。'],
  [
    /LOCKED_TERRAIN_ATTACHMENT/i,
    '地形上有被锁定图层的对象附着，修改会移动它们，所以被拒绝。请先解锁相关图层。',
  ],
  [
    /Layer is locked|Layer or parent is hidden or locked|layer.*locked/i,
    '所在图层已锁定或隐藏，不能编辑。请在右侧“图层”面板解锁或显示。',
  ],
  [/Terrain layer is hidden or locked/i, '地形图层已锁定或隐藏，不能修改地形。'],
  [/Initialize semantic layers first/i, '这张地图的语义图层还没有建立。'],
  [
    /Select an editable floor for a room/i,
    '房间需要放在一个可编辑的楼层里，家具需要放在房间里；请先在层级里选中楼层或房间。',
  ],
  [/Select a room before furniture/i, '家具只能放进房间：请先进入房间。'],
  [/Brush candidate area exceeds/i, '笔刷范围过大，超出单次编辑预算。请减小半径后分多笔完成。'],
  [
    /PAGED_BRUSH_SAMPLE_BUDGET|BRUSH.*BUDGET/i,
    '笔刷范围过大，超出单次编辑预算。请减小半径后分多笔完成。',
  ],
  [
    /UNIFIED_HISTORY_BUDGET|HISTORY_LIMIT/i,
    '撤销历史已达到上限，无法继续记录新的编辑。请先保存，再继续编辑。',
  ],
  [/COMMAND_BUDGET/i, '这次编辑影响的范围过大。'],
  [/ALLOCATION_LIMIT|budget/i, '操作超出了资源预算，已被拒绝；没有改动地图。'],
  [/NO_DATA/i, '目标位置没有地形数据。'],
  [/OUTSIDE/i, '目标位置在地图范围之外。'],
  [/PENDING/i, '地形数据还在载入，请稍候再试。'],
  [/ASSET_VERSION_CONFLICT/i, '同一个资产版本的内容不一致，已拒绝。'],
  [/INVALID_SAVE_ACK|INVALID_SAVED_WORLD/i, '保存结果与地图不一致，已拒绝。'],
  [
    /SENDER_REVOKED|REVOKED_AUTHORITY|PAGING_REVOKED/i,
    '与世界地图服务的连接已经失效，请重新打开这张地图。',
  ],
  [
    /PAGING_SESSION_QUOTA|PAGING_PERSISTED_SESSION_QUOTA|PAGING_DIRECTORY_QUOTA/i,
    '临时编辑空间已满（最多同时保留 8 份未保存的临时草稿）。',
  ],
  [/DISK_BUDGET|PAGING_DISK|QUOTA/i, '磁盘空间预算已用完，无法写入。已保存的历史不会被清理。'],
  [/Failed to fetch|ERR_|ENOENT|EACCES|EPERM/i, '读写文件失败，请检查磁盘权限与可用空间。'],
];

/** The readable text of anything that was thrown. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function explain(error: unknown, fallback = '操作失败'): string {
  const raw = messageOf(error).replace(
    /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,
    '',
  );
  for (const [pattern, text] of TABLE) if (pattern.test(raw)) return text;
  return raw.trim() ? `${fallback}：${raw.trim()}` : fallback;
}
