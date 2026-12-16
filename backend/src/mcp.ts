import { type ToolContext, ToolError, TOOLS } from './tools';

/**
 * A stateless MCP server over Streamable HTTP, tools only. It speaks the
 * handshake-based protocol versions. Clients that prefer 2026-07-28 fall back
 * to these when they get a 400 with an ordinary JSON-RPC error.
 */
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const INSTRUCTIONS =
  "This is the user's personal food log. When they say what they ate, save it with log_food, " +
  'then confirm briefly what was saved. Say so when nutrition numbers are estimates.';

export interface McpResponse {
  status: number;
  body?: unknown;
}

type Id = string | number | null;

const failure = (status: number, id: Id, code: number, message: string): McpResponse => ({
  status,
  body: { jsonrpc: '2.0', id, error: { code, message } },
});

export async function handleMcp(
  rawBody: string,
  protocolVersion: string | undefined,
  ctx: ToolContext,
): Promise<McpResponse> {
  let message: any;
  try {
    message = JSON.parse(rawBody);
  } catch {
    return failure(400, null, -32700, 'Parse error');
  }
  if (typeof message !== 'object' || message?.jsonrpc !== '2.0') {
    return failure(400, null, -32600, 'Expected one JSON-RPC 2.0 message');
  }

  const id: Id = message.id ?? null;
  if (protocolVersion && !PROTOCOL_VERSIONS.includes(protocolVersion)) {
    return failure(
      400,
      id,
      -32600,
      `Unsupported MCP-Protocol-Version. Supported: ${PROTOCOL_VERSIONS.join(', ')}`,
    );
  }
  // Notifications and responses get no answer.
  if (message.id === undefined || message.method === undefined) return { status: 202 };

  const success = (result: unknown): McpResponse => ({
    status: 200,
    body: { jsonrpc: '2.0', id, result },
  });

  switch (message.method) {
    case 'initialize': {
      const requested = message.params?.protocolVersion;
      return success({
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'whatdidieat', title: 'What Did I Eat', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return success({});
    case 'tools/list':
      return success({ tools: TOOLS.map(({ run: _run, ...tool }) => tool) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === message.params?.name);
      if (!tool) return failure(200, id, -32602, `Unknown tool: ${message.params?.name}`);
      try {
        const result = await tool.run(message.params.arguments ?? {}, ctx);
        return success({
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
        });
      } catch (error) {
        if (!(error instanceof ToolError)) console.error(`${tool.name} failed`, error);
        const text =
          error instanceof ToolError
            ? error.message
            : 'The food log had an internal error. Check the log before trying again.';
        return success({ content: [{ type: 'text', text }], isError: true });
      }
    }
    default:
      return failure(200, id, -32601, `Method not found: ${message.method}`);
  }
}
