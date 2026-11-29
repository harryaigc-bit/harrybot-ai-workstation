import type { TerrainSnapshot, TerrainV2Result } from '@hairuibo/shared-types';
import {
  previewControlPointConstraint,
  previewSlopeConstraint,
  previewWorldScale,
  previewDisplayUnits,
  previewSelectiveRestore,
} from '@hairuibo/world-map-core';
import type { SceneEditor } from './scene-editor';
export interface PrecisionPanelControls {
  editor: SceneEditor;
  val: (id: string) => string;
  num: (id: string) => number;
  message: (text: string) => void;
  listen: (id: string, event: string, fn: () => void) => void;
  redraw: () => void;
  report: (r: TerrainV2Result<unknown>) => void;
}
export function bindPrecisionPanel({
  editor,
  val,
  num,
  message,
  listen,
  redraw,
  report,
}: PrecisionPanelControls): () => void {
  let proposal: {
      snapshot: TerrainSnapshot;
      token: ReturnType<typeof editor.session.state>['token'];
    } | null = null,
    historical: TerrainSnapshot | null = null;
  const preview = (r: TerrainV2Result<TerrainSnapshot>): void => {
    if (r.ok) {
      proposal = { snapshot: r.value, token: editor.session.state().token };
      message('Proposal validated. Accept to commit once; Save remains manual.');
    } else message(r.error.message);
  };
  const region = (): { minX: number; minY: number; maxX: number; maxY: number } => {
    const p = JSON.parse(val('region')) as number[];
    return { minX: p[0] ?? NaN, minY: p[1] ?? NaN, maxX: p[2] ?? NaN, maxY: p[3] ?? NaN };
  };
  listen('slope', 'click', () => {
    const r = region(),
      c = editor.session.terrain.describe().coordinates;
    preview(
      previewSlopeConstraint(editor.session.snapshot(), {
        region: r,
        start: {
          east: c.originEast + r.minX * c.spacingEast,
          north: c.originNorth + r.minY * c.spacingNorth,
          elevation: num('up'),
        },
        end: {
          east: c.originEast + r.maxX * c.spacingEast,
          north: c.originNorth + r.minY * c.spacingNorth,
        },
        gradePercent: num('grade'),
      }),
    );
  });
  listen('controlsPreview', 'click', () =>
    preview(
      previewControlPointConstraint(editor.session.snapshot(), {
        region: region(),
        points: JSON.parse(val('controls')) as { east: number; north: number; elevation: number }[],
        radius: 20,
      }),
    ),
  );
  listen('rescale', 'click', () =>
    preview(
      previewWorldScale(editor.session.snapshot(), {
        factor: num('factor'),
        externalReferences: false,
      }),
    ),
  );
  listen('accept', 'click', () => {
    if (proposal) {
      const p = proposal;
      proposal = null;
      const result = editor.session.restore(p.token, p.snapshot);
      if (result.ok) redraw();
      report(result);
    }
  });
  listen('reject', 'click', () => {
    proposal = null;
    message('Rejected');
  });
  listen('units', 'click', () =>
    report(
      editor.apply(
        previewDisplayUnits(editor.session.snapshot(), {
          displayUnit: val('unit') as 'METER' | 'KILOMETER' | 'ABSTRACT',
          abstractUnitsPerMeter: num('abstract'),
        }),
      ),
    ),
  );
  listen('checkpoint', 'click', () => {
    historical = editor.session.snapshot();
    message(
      'Captured preview checkpoint; immutable saved revisions are available via Save/history host',
    );
  });
  listen('restore', 'click', () => {
    if (!historical) {
      message('Choose/capture historical snapshot first');
      return;
    }
    const kind = val('restoreKind');
    const p = previewSelectiveRestore(
      editor.session.snapshot(),
      historical,
      kind === 'TERRAIN_REGION'
        ? { kind, region: region() }
        : {
            kind: kind as 'OBJECT' | 'SUBTREE' | 'LAYER',
            id: kind === 'LAYER' ? val('layer') : (editor.selected ?? ''),
          },
    );
    if (p.ok) {
      preview({ ok: true, value: p.value.snapshot });
      message(`Dependencies: ${JSON.stringify(p.value.dependencies)}`);
    } else message(p.error.message);
  });
  return () => {
    proposal = null;
    historical = null;
  };
}
