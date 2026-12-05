import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMcpServer } from '@adport/mcp';
import { createMockContext } from '../../../packages/core/test/fixtures/mock-provider.js';
import { callMcpReadTool } from '@/lib/cloud/mcp-client';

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

  it('rejects non-allowlisted deterministic writes before opening a transport', async () => {
    const [clientTransport] = InMemoryTransport.createLinkedPair();
    await expect(callMcpReadTool({ transport: clientTransport, tool: 'campaign_set_budget' })).rejects.toThrow('not allowlisted');
  });
});
