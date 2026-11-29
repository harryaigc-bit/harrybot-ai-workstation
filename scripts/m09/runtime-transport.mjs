import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { DeterministicPlanningModel } from '../../docs/m09/precheck/fixtures/h04-inputs.mjs';

/** Local fixture replaces HTTP responses only; production Main/IPC/Core remain real. */
export async function startRuntimeTransport(config) {
  const model = new DeterministicPlanningModel();
  const requests = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', async () => {
      try {
        assert.equal(request.url, '/v1/chat/completions');
        assert.equal(request.headers.authorization, undefined);
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const systemPrompt = body.messages.find((message) => message.role === 'system').content;
        const content = body.messages.find((message) => message.role === 'user').content;
        const prompt =
          typeof content === 'string' ? content : content.find((part) => part.type === 'text').text;
        const primary = (systemPrompt + prompt).includes('PRIMARY semantic parsing only.');
        console.log(JSON.stringify({ transportStage: primary ? 'PRIMARY' : 'planning' }));
        requests.push({
          primary,
          model: body.model,
          imageCount:
            typeof content === 'string'
              ? 0
              : content.filter((part) => part.type === 'image_url').length,
        });
        let data;
        if (primary) {
          const context = JSON.parse(prompt.slice(prompt.indexOf('{"context":'))).context;
          data = await model.parsePlanningRequest(context);
          const characterId = context.characters[0]?.characterId;
          assert.equal(characterId, config.characterId);
          data.characterContexts[0].characterId = characterId;
          data.observableEvidence[0].characterId = characterId;
        } else {
          assert.ok(prompt.includes('Qualified model-neutral Director Planning input'));
          data = (await model.generate({ purpose: 'director_plan', prompt, systemPrompt })).data;
          data = JSON.parse(JSON.stringify(data).replaceAll('<Subject 1>', config.characterId));
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(data) } }] }));
      } catch (error) {
        console.error('Runtime test transport failed:', error.message);
        response.writeHead(500, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: 'Test transport input failed.' }));
      }
    });
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(config.port, '127.0.0.1', done);
  });
  return {
    requests,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}
