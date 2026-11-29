import { describe, expect, it } from 'vitest';
import { diffRows } from './diff-rows';
import { LIBRARY_BY_KEY } from './library-meta';

// The shape the real comparison answers with (observed in the Electron run).
const real = [
  {
    field: 'name',
    changeType: 'MODIFIED',
    sourceValue: '调试道具',
    targetValue: '[Snapshot] 调试道具',
  },
  {
    field: 'contentJson',
    changeType: 'MODIFIED',
    sourceValue: '{"schema":1,"fields":{"usageNotes":"B","promptDescription":"同"}}',
    targetValue: '{"schema":1,"fields":{"usageNotes":"A","promptDescription":"同"}}',
  },
  {
    field: 'sourceIdentity',
    changeType: 'MODIFIED',
    sourceValue: 'USER_CREATED',
    targetValue: 'IMPORTED',
  },
  {
    field: 'sourceType',
    changeType: 'ADDED',
    sourceValue: null,
    targetValue: 'snapshot:temporary',
  },
];

describe('diffRows', () => {
  it('drops bookkeeping and names the professional fields that really differ', () => {
    expect(diffRows(real, LIBRARY_BY_KEY.get('PROP'))).toEqual([
      { key: 'usageNotes', label: '使用说明', global: 'B', project: 'A' },
    ]);
  });

  it('shows lists and parts as text and a changed name without the snapshot prefix', () => {
    const rows = diffRows(
      [
        {
          field: 'name',
          changeType: 'MODIFIED',
          sourceValue: '新名',
          targetValue: '[Snapshot] 旧名',
        },
        {
          field: 'contentJson',
          changeType: 'MODIFIED',
          sourceValue: '{"schema":1,"fields":{"parts":[{"name":"毛衣","note":"深灰"}]}}',
          targetValue: '{"schema":1,"fields":{"parts":[{"name":"毛衣"},{"name":"围巾"}]}}',
        },
      ],
      LIBRARY_BY_KEY.get('COSTUME'),
    );
    expect(rows).toEqual([
      { key: 'name', label: '名称', global: '新名', project: '旧名' },
      { key: 'parts', label: '成套组成', global: '毛衣 | 深灰', project: '毛衣、围巾' },
    ]);
  });

  it('reports identical content as no rows', () => {
    expect(
      diffRows(
        [{ field: 'name', changeType: 'MODIFIED', sourceValue: 'x', targetValue: '[Snapshot] x' }],
        undefined,
      ),
    ).toEqual([]);
  });
});
