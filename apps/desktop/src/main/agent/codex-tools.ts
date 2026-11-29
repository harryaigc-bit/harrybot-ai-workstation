import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createAgentServer, type AgentInvoke } from './server';
import type { AgentPrincipal } from './settings';
/** The embedded Codex uses the same SDK schemas and validated handlers as external MCP clients. */
export interface CodexTools {
  definitions: {
    type: 'function';
    name: string;
    description: string;
    inputSchema: Tool['inputSchema'];
  }[];
  call(
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): ReturnType<Client['callTool']>;
  close(): Promise<void>;
}
export async function createCodexTools(
  principal: AgentPrincipal,
  invoke: AgentInvoke,
  extend?: (server: McpServer) => void,
): Promise<CodexTools> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createAgentServer(principal, invoke);
  extend?.(server);
  const client = new Client({ name: 'hairuibo-embedded-codex', version: '1' });
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const list = await client.listTools();
    return {
      definitions: list.tools.map((tool) => ({
        type: 'function' as const,
        name: tool.name,
        description: tool.description ?? tool.name,
        inputSchema: tool.inputSchema,
      })),
      call: (tool: string, args: Record<string, unknown>, signal: AbortSignal) =>
        client.callTool({ name: tool, arguments: args }, undefined, { signal, timeout: 900_000 }),
      close: async (): Promise<void> => {
        await client.close();
        await server.close();
      },
    };
  } catch (error) {
    await client.close();
    await server.close();
    throw error;
  }
}
