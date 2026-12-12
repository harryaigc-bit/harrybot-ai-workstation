import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { connectLocalAgent } from './local-pipe-client';
import { binding, doubaoHome, protect, tokenPath } from './doubao-local';

async function main(): Promise<void> {
  const [action, name, arg] = process.argv.slice(2);
  const probe = action === 'tools' ? process.env['HAIRUIBO_DOUBAO_PROBE'] : undefined;
  delete process.env['HAIRUIBO_DOUBAO_PROBE'];
  const config = binding.parse(
    JSON.parse(probe ?? (await readFile(join(doubaoHome(), 'runtime.json'), 'utf8'))),
  );
  const token = z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .parse(await protect(await readFile(tokenPath(config), 'utf8'), false));
  const socket = await connectLocalAgent(config.profile, token);
  const client = new Client({ name: 'harrybot-doubao', version: '1.0.0' });
  // The existing authenticated pipe uses the SDK's newline-delimited, bidirectional transport.
  const transport = new StdioServerTransport(socket, socket);
  socket.once('close', () => transport.onclose?.());
  try {
    socket.resume();
    await client.connect(transport);
    const { tools } = await client.listTools();
    const found = tools.find((t) => t.name === name);
    if (action === 'tools') process.stdout.write(JSON.stringify(tools.map((t) => t.name)) + '\n');
    else if (!found) {
      process.stderr.write('工具不存在或未获授权，请检查 tools。\n');
      process.exitCode = 2;
    } else if (action === 'schema') process.stdout.write(JSON.stringify(found) + '\n');
    else if (action === 'call') {
      let input = '{}';
      if (arg === 'stdin') {
        input = '';
        process.stdin.setEncoding('utf8');
        for await (const chunk of process.stdin) {
          input += String(chunk);
          if (input.length > 8000000) throw new Error('input');
        }
      } else if (arg) input = Buffer.from(arg, 'base64').toString('utf8');
      const args = z.record(z.unknown()).parse(JSON.parse(input));
      const result = await client.callTool({ name: found.name, arguments: args }, undefined, {
        timeout: 300000,
      });
      process.stdout.write(JSON.stringify(result) + '\n');
      if (result.isError) process.exitCode = 2;
    } else throw new Error('command');
  } finally {
    await client.close();
    socket.destroy();
  }
}
void main().catch(() => {
  process.stderr.write('工作站调用失败。请打开已授权的项目，检查本机授权和 JSON 参数。\n');
  process.exitCode = 1;
});
