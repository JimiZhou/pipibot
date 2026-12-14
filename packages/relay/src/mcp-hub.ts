import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';

export interface HubMcpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export interface HubMcpRequestContext {
  tools: Tool[];
  callTool: (name: string, args: Record<string, unknown>) => Promise<HubMcpToolCallResult>;
}

/**
 * Stateless Streamable HTTP MCP handler powered by the official @modelcontextprotocol/sdk
 * (`StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`), matching the
 * proven Gemini Web / ChatGPT / Claude / Cursor remote MCP transport pattern.
 */
export async function handleStatelessHubMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  body: unknown,
  ctx: HubMcpRequestContext,
): Promise<void> {
  const server = new Server(
    { name: 'pipibot-relay-hub', version: '0.18.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: ctx.tools,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = String(request.params.name ?? '').trim();
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    return await ctx.callTool(name, args);
  });

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
