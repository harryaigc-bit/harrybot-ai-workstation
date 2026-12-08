import { useCallback, useEffect, useRef, useState } from 'react';
import type { Expression } from '@hairuibo/shared-types';
import type { FacsExpressionSummaryDto } from '@hairuibo/ipc-contracts';
import { ExpressionAuthoringWorkspace } from '../facs/authoring/ExpressionAuthoringWorkspace';
import { decodeAuthoringTarget, encodeAuthoringTarget } from '../facs/authoring/authoring-target';
import type { FacsWorkspaceSnapshot } from '../facs/ui-contract/types';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { useDatabase } from './DatabaseProvider';
import { takeEditorTarget } from './facs-reference';
import '../facs/authoring/authoring.css';
const sessions = new Map<string, FacsWorkspaceSnapshot>();
const NEW_TARGET = encodeAuthoringTarget({ kind: 'new' });
interface Library {
  readonly expressions: readonly Expression[];
  readonly builtIns: readonly FacsExpressionSummaryDto[];
}
export function FacsEditorPage(): React.ReactElement {
  const db = useDatabase();
  const [itemId, setItemId] = useState<string>(() => takeEditorTarget() ?? NEW_TARGET);
  const [epoch, setEpoch] = useState(0);
  const [menu, setMenu] = useState(false);
  const leaveRef = useRef<(() => Promise<boolean>) | null>(null);
  useEffect(
    () => db.registerNavigationGuard(() => leaveRef.current?.() ?? Promise.resolve(true)),
    [db.registerNavigationGuard],
  );
  const menuRef = useRef<HTMLDivElement>(null);
  const { data, reload } = useLoaded<Library>(async () => {
    const api = window.hairuiboAPI;
    const [expressions, builtIns] = await Promise.all([
      api.listExpressions({}),
      api.facsKnowledgeListBuiltInExpressions({}).then((answer) => (answer.ok ? answer.data : [])),
    ]);
    return { expressions, builtIns };
  }, 'facs-3d');
  useEffect(() => {
    if (!menu) return undefined;
    const dismiss = (event: Event): void => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setMenu(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
    };
  }, [menu]);
  const switchTo = useCallback(
    (id: string): void => {
      setMenu(false);
      if (id === itemId && id !== NEW_TARGET) return;
      const ask = leaveRef.current;
      void (ask ? ask() : Promise.resolve(true)).then((leave) => {
        if (!leave) return;
        if (id === NEW_TARGET) sessions.delete(NEW_TARGET);
        setItemId(id);
        setEpoch((value) => value + 1);
      });
    },
    [itemId],
  );
  const goToLibrary = useCallback((): void => {
    db.go({ key: db.nav.key, group: null, categoryPath: [], selected: null }, true);
  }, [db]);
  const custom = (data?.expressions ?? []).filter((expression) => !expression.isBuiltIn);
  const extras = (
    <div className="facs-open" ref={menuRef}>
      <button
        type="button"
        className="btn btn-secondary sm"
        data-od-id="facs-3d-new"
        data-testid="facs-new"
        onClick={() => {
          switchTo(NEW_TARGET);
        }}
      >
        新建表情
      </button>
      <button
        type="button"
        className="btn btn-secondary sm"
        data-testid="facs-open-menu"
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => {
          setMenu((value) => !value);
          void reload();
        }}
      >
        打开表情 ▾
      </button>
      {menu && (
        <div className="facs-open-menu" role="menu" data-od-id="facs-3d-open-menu">
          <div className="facs-open-label">我的表情</div>
          {custom.length === 0 && <div className="facs-open-empty">还没有自建表情</div>}
          {custom.map((expression) => (
            <button
              key={expression.id}
              type="button"
              role="menuitem"
              data-od-id={`facs-3d-open-${expression.id}`}
              onClick={() => {
                switchTo(encodeAuthoringTarget({ kind: 'user', id: expression.id }));
              }}
            >
              <b>{expression.name}</b>
              <small>{[expression.category, expression.mode].filter(Boolean).join(' · ')}</small>
              {sessions.has(`user:${expression.id}`) && <small>有未保存的更改</small>}
            </button>
          ))}
          {(data?.builtIns.length ?? 0) > 0 && (
            <div className="facs-open-label">系统表情（只读参考）</div>
          )}
          {data?.builtIns.map((seed) => (
            <button
              key={seed.ref.id}
              type="button"
              role="menuitem"
              data-od-id={`facs-3d-builtin-${seed.ref.id}`}
              onClick={() => {
                switchTo(encodeAuthoringTarget({ kind: 'builtin', id: seed.ref.id }));
              }}
            >
              <b>{seed.name['zh'] ?? seed.name['en'] ?? seed.ref.id}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <div className="facs-editor" data-od-id="facs-3d-workspace">
      <ExpressionAuthoringWorkspace
        key={`${itemId}#${epoch}`}
        target={decodeAuthoringTarget(itemId)}
        initialSession={sessions.get(itemId)}
        toolbarExtras={extras}
        leaveRef={leaveRef}
        onSessionChange={(snapshot) => {
          if (snapshot.dirty) sessions.set(itemId, snapshot);
          else sessions.delete(itemId);
        }}
        onDiscard={() => {
          sessions.delete(itemId);
        }}
        onSaved={() => {
          void reload();
        }}
        onClose={goToLibrary}
      />
    </div>
  );
}
