import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { ListToolsRequestSchema, type Implementation } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { AgentPrincipal } from './settings';
import { identifier, safeAgentError, threeViewSchema, voiceprintSchema, workReferenceSchema } from './contracts';
import { writingDefinitions } from './writing-tools';
import { creativeDefinitions } from './creative-contracts';
import { creativeWorkDefinitions } from './creative-work';
import type { createGeminiOAuth } from './gemini-oauth';
import { geminiProgressSchema } from './gemini-mcp-activity';
import { geminiRunDefinition } from './gemini-creative-run';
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

function buildAgentTools(principal: AgentPrincipal) {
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
      description: 'Search reference materials. Provide query or up to six alternative keywords for one deduplicated result. Supply storyId for the work’s track, or creativeProfile for an unbound draft. Both include shared materials.',
      schema: z
        .object({
          query: z.string().trim().min(1).max(500).optional(),
          keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(6).optional(),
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
          portfolioShotId: identifier.optional(),
          planningMode: z.enum(['LINEAR', 'COVERAGE']).optional(),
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
        'Design or synthesize a character voice sample audio (.wav) and voiceprint spectrogram image (.png) using the configured Cloud Voice Design engine (MiniMax / ElevenLabs / OpenAI), Volcengine Seed-TTS, local CosyVoice 2, local Kokoro v1.1-zh / Windows Speech_OneCore, or an uploaded audioAssetId. Accepts optional voiceDesignPrompt, explicit gender ("male" | "female"), ageGroup, and an in-character sampleText. Attaches VOICEPRINT + VOICE_SAMPLE + relatedAssetCards and syncs the Sound Library (SOUND) entry.',
      schema: voiceprintSchema,
      readOnly: false,
    },
    refine_production_image: {
      description: 'Remove noise with the configured Nano CLI from an existing character sheet or a scene/prop reference in the current project. Requires the state ID, or the work and work entry IDs. Preserves the source asset.',
      schema: z
        .object({
          projectId: identifier,
          stateId: identifier.optional(),
          workId: identifier.optional(),
          workEntryId: identifier.optional(),
        })
        .strict(),
      readOnly: false,
    },
    ...writingDefinitions,
    ...creativeDefinitions,
    ...creativeWorkDefinitions,
    report_creative_progress: {
      description: 'Before a multi-step writing task, and at meaningful milestones, report a short author-facing status, target scenes and next step in the workstation. Summarize observable progress and blockers. Do not include internal reasoning or imply that a draft has already been saved.',
      schema: geminiProgressSchema,
      readOnly: true,
    },
    gemini_creative_run: geminiRunDefinition,
  };
  return principal.tools.map((name) => {
    const { description, readOnly, schema } = definitions[name];
    const annotations = {
      readOnlyHint: readOnly,
      destructiveHint: name === 'execute_creative_action',
      idempotentHint: readOnly || name === 'save_creative_work' || name === 'gemini_creative_run' || name === 'report_creative_progress',
      openWorldHint: false,
    };
    return { name, description, annotations, schema };
  });
}

export function createAgentServer(
  principal: AgentPrincipal,
  invoke: AgentInvoke,
  identity: Implementation = { name: 'hairuibo-workstation', version: '0.1.0' },
  inlineInputSchemas = false,
): McpServer {
  const server = new McpServer(identity, principal.tools.includes('report_creative_progress') ? {
    instructions: 'Use only gemini_creative_run to create or continue a full draft. Do not call report_creative_progress or agent_context between steps. Generate only the step returned by start or submit, then submit it with its operation ID. At a checkpoint, report saved progress in chat and wait for the user to ask to continue. Use list, then next, to reconnect to an interrupted run. Base progress on the saved or pending review receipts. For individual edits, report progress and read only the needed scenes.',
  } : undefined);
  const tools = buildAgentTools(principal);
  for (const { name, description, annotations, schema } of tools) {
    server.registerTool(
      name,
      { description, inputSchema: schema, annotations },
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
  if (inlineInputSchemas && tools.length > 0) {
    // Gemini needs each field's schema inline. The SDK still validates calls with Zod.
    server.server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: tools.map(({ schema, ...tool }) => ({
        ...tool,
        inputSchema: {
          ...zodToJsonSchema(schema, { $refStrategy: 'none', strictUnions: true, pipeStrategy: 'input' }),
          type: 'object' as const,
        },
      })),
    }));
  }
  return server;
}

function normalizeHostHeader(value: string | undefined, protocol: string): string {
  const lower = (value ?? '').trim().toLowerCase();
  if (protocol === 'https:') return lower.replace(/:443$/u, '');
  if (protocol === 'http:') return lower.replace(/:80$/u, '');
  return lower;
}

const gzipAsync = promisify(gzip);

function acceptsGzip(header: string | undefined): boolean {
  return header?.split(',').some((entry) => {
    const [name, ...parameters] = entry.trim().toLowerCase().split(';');
    return name?.trim() === 'gzip' && !parameters.some((value) => /^\s*q\s*=\s*0(?:\.0*)?\s*$/u.test(value));
  }) ?? false;
}

async function handleCompressedMcp(
  transport: WebStandardStreamableHTTPServerTransport,
  req: IncomingMessage, res: ServerResponse, origin: URL, body: unknown,
): Promise<void> {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const response = await transport.handleRequest(new Request(new URL('/mcp', origin), {
    method: 'POST', headers,
  }), { parsedBody: body });
  const bytes = Buffer.from(await response.arrayBuffer());
  const shouldCompress = bytes.length >= 1024 &&
    response.headers.get('content-type')?.startsWith('application/json');
  const output = shouldCompress ? await gzipAsync(bytes) : bytes;
  if (res.destroyed || res.writableEnded) return;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  if (shouldCompress) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', output.length);
  }
  res.writeHead(response.status).end(output);
}

export async function startAgentHttp(options: {
  host: string;
  port: number;
  authenticate(token: string): AgentPrincipal | null;
  invoke: AgentInvoke;
  gemini?: ReturnType<typeof createGeminiOAuth>;
  onToolValidationError?: (principal: AgentPrincipal, tool: string, error: z.ZodError) => void;
}): Promise<{ address: string; close(): Promise<void> }> {
  const identity = options.gemini
    ? { name: 'harrybot-workstation', title: 'Harrybot AI Workstation', version: '0.1.0' }
    : undefined;
  const running = new Set<McpServer>();
  // Generic MCP tokens identify a client for cancellation routing. Gemini OAuth
  // identifies a project connection shared by chats, so it uses each HTTP request's signal.
  const operations = new Map<string, AbortController>();
  const shutdownController = new AbortController();
  let address = '';
  const http: Server = createServer((req, res) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store');
      if (options.gemini) res.setHeader('Connection', 'close');
      const local = new URL(address);
      const publicOrigin = options.gemini ? new URL(options.gemini.origin) : local;
      const incomingHost = normalizeHostHeader(req.headers.host, options.gemini ? 'https:' : local.protocol);
      const localHost = normalizeHostHeader(local.host, local.protocol);
      const publicHost = normalizeHostHeader(publicOrigin.host, publicOrigin.protocol);
      const loopbackLocalhostHost =
        local.hostname === '127.0.0.1' ? `localhost:${local.port}` : null;
      const hostAllowed =
        incomingHost === localHost ||
        incomingHost === publicHost ||
        (loopbackLocalhostHost !== null && incomingHost === loopbackLocalhostHost);
      if (
        !hostAllowed ||
        (req.headers.origin && req.headers.origin.toLowerCase() !== publicOrigin.origin.toLowerCase())
      ) {
        res.writeHead(403).end();
        return;
      }
      if (req.url !== '/mcp') {
        if (options.gemini && req.url?.startsWith('/') && !req.url.startsWith('//') &&
            await options.gemini.handle(req, res, new URL(req.url, publicOrigin))) return;
        res.writeHead(404).end();
        return;
      }
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '');
      const principal = match ? options.authenticate(match[1]!) : null;
      if (!principal) {
        res.writeHead(401, { 'WWW-Authenticate': options.gemini?.challenge ?? 'Bearer realm="Hairuibo"' }).end();
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' }).end();
        return;
      }
      if (options.gemini) res.setHeader('Vary', 'Accept-Encoding');
      const mediaType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
      if (mediaType !== 'application/json') {
        res.writeHead(415).end();
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const value of req as AsyncIterable<Uint8Array>) {
        const chunk = Buffer.from(value);
        length += Buffer.byteLength(chunk);
        if (length > 4 * 1024 * 1024) {
          res
            .writeHead(413, { Connection: 'close', 'Content-Type': 'application/json; charset=utf-8' })
            .end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: null,
                error: { code: -32600, message: 'Request payload exceeds 4 MiB limit' },
              }),
              () => req.destroy(),
            );
          return;
        }
        chunks.push(Buffer.from(chunk));
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res
          .writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: 'Parse error' },
            }),
          );
        return;
      }
      if (Array.isArray(body)) {
        res
          .writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32600, message: 'JSON-RPC batching is not supported' },
            }),
          );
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
        !options.gemini && message.success && message.data.method === 'tools/call' && message.data.id !== undefined
          ? keyFor(message.data.id)
          : null;
      if (operationKey && operations.has(operationKey)) {
        res.writeHead(409).end();
        return;
      }
      if (options.onToolValidationError && message.success && message.data.method === 'tools/call') {
        const toolParams = message.data.params && typeof message.data.params === 'object' && !Array.isArray(message.data.params)
          ? message.data.params as Record<string, unknown>
          : null;
        if (toolParams && typeof toolParams['name'] === 'string') {
          const entry = buildAgentTools(principal).find(({ name }) => name === toolParams['name']);
          if (entry) {
            const parsed = entry.schema.safeParse(toolParams['arguments'] ?? {});
            if (!parsed.success) options.onToolValidationError(principal, entry.name, parsed.error);
          }
        }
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
        return options.invoke(
          current,
          tool,
          input,
          AbortSignal.any([signal, cancellation.signal, shutdownController.signal]),
        );
      }, identity, Boolean(options.gemini));
      const transportOptions = { sessionIdGenerator: undefined, enableJsonResponse: true };
      const transport = options.gemini && acceptsGzip(req.headers['accept-encoding'])
        ? new WebStandardStreamableHTTPServerTransport(transportOptions)
        : new StreamableHTTPServerTransport(transportOptions);
      running.add(server);
      let finishShutdown!: () => void;
      const shutdown = new Promise<void>((resolve) => {
        finishShutdown = resolve;
      });
      const onShutdown = (): void => {
        cancellation.abort();
        if (!res.writableFinished) res.end();
        finishShutdown();
      };
      if (shutdownController.signal.aborted) onShutdown();
      else shutdownController.signal.addEventListener('abort', onShutdown, { once: true });
      try {
        await server.connect(transport);
        if (!shutdownController.signal.aborted) {
          const handled = transport instanceof WebStandardStreamableHTTPServerTransport
            ? handleCompressedMcp(transport, req, res, publicOrigin, body)
            : transport.handleRequest(req, res, body);
          await Promise.race([handled, shutdown]);
        }
      } finally {
        shutdownController.signal.removeEventListener('abort', onShutdown);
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
  http.requestTimeout = 10 * 60_000;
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
      shutdownController.abort();
      for (const operation of operations.values()) operation.abort();
      await Promise.allSettled([...running].map((s) => s.close()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
