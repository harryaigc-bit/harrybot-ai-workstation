import assert from 'node:assert/strict';
export async function exerciseSecurity(page, config) {
  const current = await page.evaluate(async () => window.hairuiboAPI.getCurrentProjectContext());
  async function rejected(extra, channel = 'LOAD') {
    const result = await page.evaluate(
      async ({ scope, extra, channel }) => {
        try {
          await window.hairuiboAPI.portfolio[channel]({
            ...scope,
            ...extra,
            requestId: crypto.randomUUID(),
          });
          return { rejected: false };
        } catch (error) {
          return { rejected: true, message: String(error.message ?? error) };
        }
      },
      {
        scope: { projectId: current.projectId, sessionId: current.sessionId, revision: 0 },
        extra,
        channel,
      },
    );
    assert.equal(result.rejected, true);
    assert.ok(!result.message.includes('SELECT') && !result.message.includes(config.project.root));
  }
  await rejected({ projectId: config.other.id });
  await rejected(
    {
      command: {
        action: 'create-division',
        workId: crypto.randomUUID(),
        title: 'Rejected test',
        credential: 'TEST-ONLY-FORBIDDEN',
      },
    },
    'MUTATE',
  );
  await page.evaluate(async () => window.hairuiboAPI.closeProject());
  await rejected({});
  const readOnly = await page.evaluate(
    async (project) =>
      window.hairuiboAPI.openProject({
        projectId: project.id,
        projectRoot: project.root,
        readOnly: true,
      }),
    config.project,
  );
  const denied = await page.evaluate(async () => {
    const context = await window.hairuiboAPI.getCurrentProjectContext();
    const view = await window.hairuiboAPI.portfolio.LOAD({
      projectId: context.projectId,
      sessionId: context.sessionId,
      revision: 0,
      requestId: crypto.randomUUID(),
    });
    // resolved before the try so a missing production can never pass as a "rejection": the call is always sent
    const revision = view.production?.revision ?? 0;
    const workId = view.production?.state.works[0]?.id ?? crypto.randomUUID();
    try {
      await window.hairuiboAPI.portfolio.MUTATE({
        projectId: context.projectId,
        sessionId: context.sessionId,
        revision,
        requestId: crypto.randomUUID(),
        command: { action: 'create-division', workId, title: 'Readonly must reject' },
      });
      return false;
    } catch {
      return true;
    }
  });
  assert.ok(readOnly && denied);
  await page.evaluate(async () => window.hairuiboAPI.closeProject());
  return {
    crossProjectRejected: true,
    undeclaredCredentialRejected: true,
    closedSessionRejected: true,
    readOnlyRejected: true,
  };
}
