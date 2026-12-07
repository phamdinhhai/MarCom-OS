import 'server-only';
import { Client, StreamableHTTPClientTransport, type CallToolResult, type Tool, type Transport } from '@modelcontextprotocol/client';

const DEFAULT_READ_ONLY_TOOLS = new Set(['accounts_list', 'report', 'audit_preview', 'capabilities_list']);

export function createMcpHttpTransport(url: string, accessToken?: string): StreamableHTTPClientTransport {
  const endpoint = new URL(url);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback)) {
    throw new Error('MCP endpoints must use HTTPS unless they target local loopback HTTP.');
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('MCP endpoints must not contain embedded credentials or query state.');
  }
  return new StreamableHTTPClientTransport(endpoint, accessToken ? { requestInit: { headers: { Authorization: `Bearer ${accessToken}` } } } : undefined);
}

export type McpReadWorkflow = {
  server: { name: string; version: string } | null;
  tools: string[];
  result: CallToolResult;
};

export type McpProbeResult = {
  server: { name: string; version: string } | null;
  tools: Array<{ name: string; description: string | null; readOnly: boolean }>;
  discoveryTool: string | null;
  discoveryResult: CallToolResult | null;
};

export async function probeMcpServer({
  transport,
  allowedTools,
  discoveryTool,
  discoveryArgs = {},
}: {
  transport: Transport;
  allowedTools?: ReadonlySet<string>;
  discoveryTool?: string | null;
  discoveryArgs?: Record<string, unknown>;
}): Promise<McpProbeResult> {
  const client = new Client({ name: 'marcom-os', version: '1.0.0' });
  try {
    await client.connect(transport);
    const catalog = await client.listTools();
    const tools = catalog.tools.map((item: Tool) => ({
      name: item.name,
      description: item.description ?? null,
      readOnly: item.annotations?.readOnlyHint !== false,
    }));
    const server = client.getServerVersion();
    let executedTool: string | null = null;
    let discoveryResult: CallToolResult | null = null;
    if (discoveryTool) {
      const candidate = catalog.tools.find((item: Tool) => item.name === discoveryTool);
      const permitted = !allowedTools || allowedTools.has(discoveryTool);
      if (candidate && permitted && candidate.annotations?.readOnlyHint !== false) {
        const call = await client.callTool({ name: discoveryTool, arguments: discoveryArgs });
        if (!call.isError) {
          executedTool = discoveryTool;
          discoveryResult = call;
        }
      }
    }
    return {
      server: server ? { name: server.name, version: server.version } : null,
      tools,
      discoveryTool: executedTool,
      discoveryResult,
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function callMcpReadTool({
  transport,
  tool,
  args = {},
  allowedTools = DEFAULT_READ_ONLY_TOOLS,
}: {
  transport: Transport;
  tool: string;
  args?: Record<string, unknown>;
  allowedTools?: ReadonlySet<string>;
}): Promise<McpReadWorkflow> {
  if (!allowedTools.has(tool)) throw new Error(`MCP tool is not allowlisted for read execution: ${tool}`);
  const client = new Client({ name: 'marcom-os', version: '1.0.0' });
  try {
    await client.connect(transport);
    const catalog = await client.listTools();
    const selected = catalog.tools.find((item: Tool) => item.name === tool);
    if (!selected) throw new Error(`MCP server does not expose the requested tool: ${tool}`);
    if (selected.annotations?.readOnlyHint === false) throw new Error(`MCP tool is not read-only: ${tool}`);
    const result = await client.callTool({ name: tool, arguments: args });
    if (result.isError) throw new Error(`MCP read tool failed: ${tool}`);
    const server = client.getServerVersion();
    return { server: server ? { name: server.name, version: server.version } : null, tools: catalog.tools.map(item => item.name), result };
  } finally {
    await client.close().catch(() => undefined);
  }
}
