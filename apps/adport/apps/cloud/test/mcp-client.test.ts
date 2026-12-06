import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@adport/mcp';
import { createMockContext } from '../../../packages/core/test/fixtures/mock-provider.js';
import { callMcpReadTool, createMcpHttpTransport } from '@/lib/cloud/mcp-client';

describe('deterministic MCP read client', () => {
  it('performs handshake, discovers tools and calls an allowlisted read tool without an LLM', async () => {
    const server = createMcpServer({ runtime: await createMockContext(), catalog: { profile: 'full', providers: null }, scopes: ['tools:read'] });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    try {
      const result = await callMcpReadTool({ transport: clientTransport, tool: 'accounts_list' });
      expect(result.tools).toContain('accounts_list');
      expect(result.result.structuredContent).toMatchObject({ accounts: expect.arrayContaining([expect.objectContaining({ id: 'mock-1' })]) });
    } finally {
      await server.close();
    }
  });

  it('rejects non-HTTP loopback schemes and embedded endpoint credentials', async () => {
    expect(() => createMcpHttpTransport('ftp://127.0.0.1/mcp')).toThrow('HTTPS');
    expect(() => createMcpHttpTransport('ws://localhost:8080/mcp')).toThrow('HTTPS');
    expect(() => createMcpHttpTransport('https://user:secret@example.com/mcp')).toThrow('embedded credentials');
    expect(() => createMcpHttpTransport('https://example.com/mcp?token=secret')).toThrow('query state');
  });

  it('rejects non-allowlisted deterministic writes before opening a transport', async () => {
    const [clientTransport] = InMemoryTransport.createLinkedPair();
    await expect(callMcpReadTool({ transport: clientTransport, tool: 'campaign_set_budget' })).rejects.toThrow('not allowlisted');
  });

  it('executes the same read workflow over an approved local Streamable HTTP endpoint', async () => {
    const server = createServer(async (request, response) => {
      if (request.headers.authorization !== 'Bearer fixture-mcp-token') { response.writeHead(401); response.end(); return; }
      let body = ''; for await (const chunk of request) body += chunk;
      const message = JSON.parse(body) as { id: number; method: string };
      const result = message.method === 'initialize'
        ? { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'fixture-http-mcp', version: '1.0.0' } }
        : message.method === 'tools/list'
          ? { tools: [{ name: 'accounts_list', description: 'Fixture accounts', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }] }
          : { content: [{ type: 'text', text: JSON.stringify({ accounts: [{ id: 'http-fixture-account' }] }) }], structuredContent: { accounts: [{ id: 'http-fixture-account' }] } };
      response.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'fixture-session' });
      response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    try {
      const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}`), { requestInit: { headers: { Authorization: 'Bearer fixture-mcp-token' } } });
      const result = await callMcpReadTool({ transport, tool: 'accounts_list' });
      expect(result.server).toEqual({ name: 'fixture-http-mcp', version: '1.0.0' });
      expect(result.result.structuredContent).toMatchObject({ accounts: [{ id: 'http-fixture-account' }] });
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  });
});
