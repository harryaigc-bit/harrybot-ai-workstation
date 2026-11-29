// AUTHORED TEST FIXTURE: a real completed M11 workflow export built through the sealed M10/M11
// public services (Core packages with explicit test_override capability provenance).
import { readFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  WorkflowSourceResolver,
  WorkflowRepository,
  approveTemplateMapping,
  createImportedTemplate,
  compileWorkflowPlan,
  writeWorkflowPackage,
  createWorkflowRecord,
} from '@hairuibo/workflow-production';
import { prepareWorkflowSource } from '../../workflow-production/tests/native-fixture.mjs';
import { fixtureBase, underDesktop } from '../../prompt-workspace/src/testing/fixture-base.ts';

/**
 * A destination for an export that cannot sit next to its fixture (see exportWorkflow). Removed when the test
 * process ends; a runner that kills its workers leaves some behind, so anything older than ten minutes is swept
 * before a new one is made.
 */
const relocated = [];
process.once('exit', () => {
  for (const directory of relocated) rmSync(directory, { recursive: true, force: true });
});
function relocatedDestination() {
  const base = fixtureBase('m13/workflow-exports');
  for (const name of readdirSync(base)) {
    const stale = join(base, name);
    try {
      if (Date.now() - statSync(stale).mtimeMs > 600_000)
        rmSync(stale, { recursive: true, force: true });
    } catch {
      // another worker removed it first
    }
  }
  const destination = mkdtempSync(join(base, 'export-'));
  relocated.push(destination);
  return destination;
}

const T2V = new URL(
  '../../workflow-production/tests/fixtures/video_minimax_h3_t2v.json.txt',
  import.meta.url,
);

export async function exportWorkflow(fixture, options = {}) {
  const seeded = await prepareWorkflowSource(fixture, options);
  const source = await new WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
    seeded.selection,
  );
  const template = approveTemplateMapping(
    createImportedTemplate(fixture.projectId, readFileSync(T2V, 'utf8'), '真实H3模板.json'),
    [],
  );
  const repo = new WorkflowRepository(fixture.db);
  repo.saveTemplate(fixture.projectId, template, 0);
  const plan = compileWorkflowPlan(source.snapshot, [template], { kind: 'INHERIT' });
  // next to the fixture — unless that is under a Desktop folder, where the export guard refuses to write
  const destination = underDesktop(fixture.root)
    ? relocatedDestination()
    : join(fixture.root, 'workflow-exports');
  mkdirSync(destination, { recursive: true });
  let record;
  const result = await writeWorkflowPackage(plan, destination, source, (written) => {
    record = createWorkflowRecord(plan, written);
    repo.saveRecord(fixture.projectId, record);
  });
  const units = record.sourceSnapshot.segments.flatMap((segment) => segment.units);
  return { seeded, plan, record, result, units };
}
