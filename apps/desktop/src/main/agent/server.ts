import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import { createServer, type Server } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type { AgentPrincipal } from './settings';
import { identifier, safeAgentError, threeViewSchema, voiceprintSchema, workReferenceSchema, productionRefineSchema } from './contracts';
import { writingDefinitions } from './writing-tools';
import { creativeDefinitions } from './creative-contracts';
export function agentHosts(
  interfaces: Record<string, readonly Pick<NetworkInterfaceInfo, 'address' | 'family'>[] | undefined> = networkInterfaces(),
  platform: NodeJS.Platform = process.platform,
): string[] {
  const hosts = new Set(['127.0.0.1']);
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (!addresses) continue;
    const macTunnel = platform === 'darwin' && /^utun\d+$/.test(name) &&
      addresses.some(({ family, address }) => family === 'IPv6' && /^fd7a:115c:a1e0:/i.test(address));
    if (!/tailscale/i.test(name) && !macTunnel) continue;
    for (const { family, address } of addresses) {
      if (family !== 'IPv4') continue;
      const [first, second] = address.split('.').map(Number);
      if (first === 100 && second !== undefined && second >= 64 && second <= 127) hosts.add(address);
    }
  }
  return [...hosts];
}

export type AgentInvoke = (
  principal: AgentPrincipal,
  tool: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>;

export function createAgentServer(principal: AgentPrincipal, invoke: AgentInvoke): McpServer {
  const server = new McpServer({ name: 'hairuibo-workstation', version: '0.1.0' });
  const definitions = {
    agent_context: {
      description:
        'Read authorized project, character IDs (including roleLabel, defaultStateId and per-state sceneLookCount/behavior summaries), characterWardrobeGuide, characterBehaviorGuide, writing (with scriptScenes for sceneLooks binding when storyId resolves), image configuration and prompt draft/model options. Optional characterId/stateId includes the full saved character profile, behaviors, stateMetadata, related people/timeline and image references. The embedded client also supplies current-page selection. Call before generating or creating characters; never guess IDs.',
      schema: z
        .object({
          characterId: identifier.optional(),
          stateId: identifier.optional(),
          storyId: identifier.optional(),
          documentId: identifier.optional(),
        })
        .strict(),
      readOnly: true,
    },
    query_reference_db: {
      description: 'Search reference materials read-only. Supply storyId to use the work’s track, or creativeProfile for an unbound draft. Both include shared materials.',
      schema: z
        .object({
          query: z.string().trim().min(1).max(500),
          storyId: identifier.optional(),
          creativeProfile: z.enum(['MOVIE', 'SHORT_DRAMA']).optional(),
          page: z.number().int().min(0).max(1000).default(0),
          pageSize: z.number().int().min(1).max(50).default(20),
        })
        .strict(),
      readOnly: true,
    },
    generate_prompt: {
      description:
        'Run the existing Director Core pipeline in the currently open authorized project. Use the draft and model ID from agent_context; no provider or credential overrides.',
      schema: z
        .object({
          projectId: identifier,
          planningModelProfileId: identifier,
          draft: z.record(z.unknown()),
        })
        .strict(),
      readOnly: false,
    },
    generate_three_view: {
      description:
        'Generate ONE complete character sheet (face close-up on left; front body with NO head or neck, complete side and back on right), then crop and super-resolve from that same sheet and save to the character state. Never generates three independent images. Loads the saved character profile and existing portrait automatically; useExistingReference=false disables automatic picture selection. Explicit referenceAssetId is an existing project image asset. Reuse the same requestId when retrying.',
      schema: threeViewSchema,
      readOnly: false,
    },
    generate_work_reference: {
      description:
        'Generate and save a missing production reference image for an existing SCENE or PROP work entry. Takes the authorized projectId, workId, workEntryId and a visual description. Reuses existing usable attached images and uses only the application’s configured image provider.',
      schema: workReferenceSchema,
      readOnly: false,
    },
    generate_character_voiceprint: {
      description:
        'Synthesize a character voice sample audio (.wav) and voiceprint spectrogram image (.png) using local open-source Kokoro v1.1-zh or Windows Speech_OneCore (never wrong-gender fallback or robotic synth noise), or analyze an uploaded audioAssetId. Always pass explicit gender ("male" | "female") and an in-character sampleText when calling. Attaches VOICEPRINT + VOICE_SAMPLE + relatedAssetCards and syncs the project Sound Library (SOUND) entry.',
      schema: voiceprintSchema,
      readOnly: false,
    },
    refine_production_image: {
      description: 'Remove noise with the configured Nano CLI from an existing character sheet or a scene/prop reference in the current project. Requires the state ID, or the work and work entry IDs. Preserves the source asset.',
      schema: productionRefineSchema,
      readOnly: false,
    },
    ...writingDefinitions,
    ...creativeDefinitions,
  };
  for (const name of principal.tools) {
    const definition = definitions[name];
    server.registerTool(
      name,
      {
        description: definition.description,
        inputSchema: definition.schema,
        annotations: {
          readOnlyHint: definition.readOnly,
          destructiveHint: name === 'execute_creative_action',
          openWorldHint: !definition.readOnly,
        },
      },
      async (input: Record<string, unknown>, extra: { signal: AbortSignal }) => {
        try {
          const result = await invoke(principal, name, input, extra.signal);
          return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: JSON.stringify(safeAgentError(error)) }],
          };
        }
      },
    );
  }
  return server;
}

export async function startAgentHttp(options: {
  host: string;
  port: number;
  authenticate(token: string): AgentPrincipal | null;
  invoke: AgentInvoke;
}): Promise<{ address: string; close(): Promise<void> }> {
  const running = new Set<McpServer>();
  // Stateless HTTP requests still share cancellation routing within one client token.
  const operations = new Map<string, AbortController>();
  let address = '';
  const http: Server = createServer((req, res) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store');
      if (req.url !== '/mcp') {
        res.writeHead(404).end();
        return;
      }
      if (
        req.headers.host !== new URL(address).host ||
        (req.headers.origin && req.headers.origin !== new URL(address).origin)
      ) {
        res.writeHead(403).end();
        return;
      }
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
      const principal = match ? options.authenticate(match[1]!) : null;
      if (!principal) {
        res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="Hairuibo"' }).end();
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' }).end();
        return;
      }
      if (!req.headers['content-type']?.startsWith('application/json')) {
        res.writeHead(415).end();
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const value of req as AsyncIterable<Uint8Array>) {
        const chunk = Buffer.from(value);
        length += Buffer.byteLength(chunk);
        if (length > 256 * 1024) {
          res.writeHead(413, { Connection: 'close' }).end(() => req.destroy());
          return;
        }
        chunks.push(Buffer.from(chunk));
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.writeHead(400).end();
        return;
      }
      const message = z
        .object({
          jsonrpc: z.literal('2.0'),
          method: z.string(),
          id: z.union([z.string(), z.number()]).optional(),
          params: z.unknown().optional(),
        })
        .safeParse(body);
      const keyFor = (id: string | number): string => JSON.stringify([principal.id, id]);
      if (
        message.success &&
        message.data.method === 'notifications/cancelled' &&
        message.data.id === undefined
      ) {
        const cancellation = z
          .object({ requestId: z.union([z.string(), z.number()]) })
          .safeParse(message.data.params);
        if (cancellation.success) operations.get(keyFor(cancellation.data.requestId))?.abort();
        res.writeHead(202).end();
        return;
      }
      if (running.size >= 16) {
        res.writeHead(429).end();
        return;
      }
      const operationKey =
        message.success && message.data.method === 'tools/call' && message.data.id !== undefined
          ? keyFor(message.data.id)
          : null;
      if (operationKey && operations.has(operationKey)) {
        res.writeHead(409).end();
        return;
      }
      const cancellation = new AbortController();
      if (operationKey) operations.set(operationKey, cancellation);
      const disconnected = (): void => {
        if (!res.writableFinished) cancellation.abort();
      };
      res.once('close', disconnected);
      const server = createAgentServer(principal, async (owner, tool, input, signal) => {
        const current = options.authenticate(match![1]!);
        if (!current || current.id !== owner.id || !current.tools.includes(tool as never))
          throw new Error('Unauthorized');
        return options.invoke(current, tool, input, AbortSignal.any([signal, cancellation.signal]));
      });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      running.add(server);
      try {
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      } finally {
        res.off('close', disconnected);
        if (operationKey) operations.delete(operationKey);
        running.delete(server);
        await server.close();
      }
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  http.requestTimeout = 30_000;
  http.headersTimeout = 15_000;
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, options.host, () => {
      http.off('error', reject);
      resolve();
    });
  });
  const bound = http.address();
  if (!bound || typeof bound === 'string') throw new Error('HTTP bind failed');
  address = `http://${options.host}:${bound.port}/mcp`;
  return {
    address,
    close: async () => {
      for (const operation of operations.values()) operation.abort();
      await Promise.allSettled([...running].map((s) => s.close()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
