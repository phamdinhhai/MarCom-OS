import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveV10Action,
  executeV10Action,
  getV10ExecutionPolicy,
  previewV10Action,
  previewV10BulkActions,
  toMetaMinorUnits,
  updateV10ExecutionPolicy,
} from '@/lib/cloud/v10-action-executor';

vi.mock('@/lib/cloud/mcp-connection-store', () => ({
  getStoredMcpConnection: vi.fn(async (_orgId: string, connId: string) => {
    if (connId === 'meta-conn-1') {
      return { id: 'meta-conn-1', providerId: 'meta-ads', secret: { accessToken: 'EAAG_TEST_TOKEN' } };
    }
    if (connId === 'tiktok-conn-1') {
      return { id: 'tiktok-conn-1', providerId: 'tiktok-ads', secret: { accessToken: 'TT_MCP_OAUTH_TOKEN' } };
    }
    return null;
  }),
  listStoredMcpConnections: vi.fn(async () => [
    {
      id: 'meta-conn-1',
      platform: 'meta_ads',
      status: 'connected',
      label: 'Meta System User',
      accountIds: ['act_893697609960592'],
    },
    {
      id: 'tiktok-conn-1',
      platform: 'tiktok_ads',
      status: 'connected',
      label: 'TikTok MCP',
      accountIds: ['7541323488670895440'],
    },
  ]),
}));

describe('V10 Action Execution Boundary', () => {
  let tmpDir: string;
  const origVaultDir = process.env.MARCOM_VAULT_DIR;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'marcom-v10-exec-'));
    process.env.MARCOM_VAULT_DIR = tmpDir;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (origVaultDir === undefined) delete process.env.MARCOM_VAULT_DIR;
    else process.env.MARCOM_VAULT_DIR = origVaultDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeMockFetch(options?: {
    entityLevel?: 'adset' | 'campaign' | 'ad';
    currency?: string;
    dailyBudget?: string | null;
    status?: string;
    afterStatus?: string;
    afterBudget?: string;
    mutateOk?: boolean;
  }) {
    const currency = options?.currency ?? 'VND';
    const initialBudget = options?.dailyBudget === undefined ? '100000' : options.dailyBudget;
    const initialStatus = options?.status ?? 'ACTIVE';
    let mutated = false;
    const calls: Array<{ url: string; method: string }> = [];

    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });

      if (url.includes('/me/permissions')) {
        return new Response(
          JSON.stringify({
            data: [
              { permission: 'ads_management', status: 'granted' },
              { permission: 'ads_read', status: 'granted' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/act_') && method === 'GET') {
        return new Response(JSON.stringify({ id: 'act_893697609960592', currency, name: 'EDA95' }), { status: 200 });
      }
      if (method === 'POST') {
        if (options?.mutateOk === false) {
          return new Response(JSON.stringify({ error: { message: 'Meta rate limit', code: 17 } }), { status: 400 });
        }
        mutated = true;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      const curStatus = mutated && options?.afterStatus ? options.afterStatus : initialStatus;
      const curBudget = mutated && options?.afterBudget ? options.afterBudget : initialBudget;
      if (options?.entityLevel === 'ad') {
        return new Response(
          JSON.stringify({
            id: 'ad_123',
            name: 'TIKTOK_mess_xuandt_P122',
            status: curStatus,
            effective_status: curStatus,
            adset_id: 'adset_777',
            campaign_id: 'camp_555',
          }),
          { status: 200 },
        );
      }
      if (options?.entityLevel === 'campaign') {
        return new Response(
          JSON.stringify({
            id: 'camp_555',
            name: 'EDURA_ABO_CAMP',
            status: curStatus,
            effective_status: curStatus,
            ...(curBudget ? { daily_budget: curBudget } : {}),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 'adset_777',
          name: 'EDURA_ABO_ADSET',
          status: curStatus,
          effective_status: curStatus,
          ...(curBudget ? { daily_budget: curBudget } : {}),
          campaign_id: 'camp_555',
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    return { fetchImpl, calls };
  }

  it('defaults execution policy to read_only and blocks live execution until owner enables manual_approval', async () => {
    const policy = getV10ExecutionPolicy();
    expect(policy.mode).toBe('read_only');
    expect(policy.killSwitchActive).toBe(false);

    const { fetchImpl, calls } = makeMockFetch({ entityLevel: 'adset', status: 'ACTIVE', dailyBudget: '100000' });
    const draft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'adset',
        entityId: 'adset_777',
      },
      actionType: 'pause',
      fetchImpl,
    });
    expect(draft.eligible).toBe(true);
    expect(draft.payloadHash).toMatch(/^[a-f0-9]{64}$/);

    const approved = approveV10Action('org-1', {
      draftId: draft.draftId,
      payloadHash: draft.payloadHash,
      actorEmail: 'owner@edura.vn',
    });
    expect(approved.approvedAt).toBeTruthy();

    const receipt = await executeV10Action('org-1', {
      draftId: draft.draftId,
      payloadHash: draft.payloadHash,
      fetchImpl,
    });
    expect(receipt.status).toBe('blocked_read_only');
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(0);
  });

  it('rejects Ad-level budget edits and suggests the owning Ad Set', async () => {
    const { fetchImpl } = makeMockFetch({ entityLevel: 'ad', status: 'ACTIVE' });
    const draft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'ad',
        entityId: 'ad_123',
      },
      actionType: 'adjust_budget',
      budgetDeltaPct: 15,
      fetchImpl,
    });
    expect(draft.eligible).toBe(false);
    expect(draft.rejectionReason).toMatch(/Quảng cáo \(Ad\)/i);
    expect(draft.suggestedBudgetOwner).toEqual({ entityLevel: 'adset', entityId: 'adset_777' });
  });

  it('rejects ABO Campaign budget edits when Campaign has no CBO budget', async () => {
    const { fetchImpl } = makeMockFetch({ entityLevel: 'campaign', dailyBudget: null });
    const draft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'campaign',
        entityId: 'camp_555',
      },
      actionType: 'adjust_budget',
      budgetDeltaPct: 10,
      fetchImpl,
    });
    expect(draft.eligible).toBe(false);
    expect(draft.rejectionReason).toMatch(/ABO|không có ngân sách/i);
  });

  it('uses zero-decimal minor units for VND and 2-decimal cents for USD', async () => {
    const vndMock = makeMockFetch({ entityLevel: 'adset', currency: 'VND', dailyBudget: '100000' });
    const vndDraft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'adset',
        entityId: 'adset_777',
      },
      actionType: 'adjust_budget',
      budgetDeltaPct: 15,
      currency: 'VND',
      fetchImpl: vndMock.fetchImpl,
    });
    expect(vndDraft.eligible).toBe(true);
    expect(vndDraft.proposedDailyBudget).toBe(115000);
    expect(toMetaMinorUnits(vndDraft.proposedDailyBudget!, 'VND')).toBe(115000);

    const usdMock = makeMockFetch({ entityLevel: 'adset', currency: 'USD', dailyBudget: '10000' }); // $100.00
    const usdDraft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'adset',
        entityId: 'adset_777',
      },
      actionType: 'adjust_budget',
      budgetDeltaPct: 10,
      currency: 'USD',
      fetchImpl: usdMock.fetchImpl,
    });
    expect(usdDraft.eligible).toBe(true);
    expect(usdDraft.proposedDailyBudget).toBe(110);
    expect(toMetaMinorUnits(usdDraft.proposedDailyBudget!, 'USD')).toBe(11000);
  });

  it('rejects mismatched payloadHash on approve and blocks execution when kill switch is activated after approval', async () => {
    updateV10ExecutionPolicy({ mode: 'manual_approval', killSwitchActive: false });
    const { fetchImpl, calls } = makeMockFetch({ entityLevel: 'adset', status: 'ACTIVE' });
    const draft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'adset',
        entityId: 'adset_777',
      },
      actionType: 'pause',
      fetchImpl,
    });
    expect(() =>
      approveV10Action('org-1', { draftId: draft.draftId, payloadHash: '0000_wrong_hash', actorEmail: 'owner@edura.vn' }),
    ).toThrow(/payloadHash|không khớp/i);

    approveV10Action('org-1', { draftId: draft.draftId, payloadHash: draft.payloadHash, actorEmail: 'owner@edura.vn' });

    // Owner flips kill switch BEFORE execution
    updateV10ExecutionPolicy({ killSwitchActive: true, killSwitchReason: 'Emergency pause' });
    const receipt = await executeV10Action('org-1', {
      draftId: draft.draftId,
      payloadHash: draft.payloadHash,
      fetchImpl,
    });
    expect(receipt.status).toBe('blocked_kill_switch');
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(0);
  });

  it('executes approved Meta pause with read-back verification and idempotency', async () => {
    updateV10ExecutionPolicy({ mode: 'manual_approval', killSwitchActive: false });
    const { fetchImpl, calls } = makeMockFetch({
      entityLevel: 'adset',
      status: 'ACTIVE',
      afterStatus: 'PAUSED',
    });

    const draft = await previewV10Action('org-1', {
      entityRef: {
        provider: 'meta',
        accountId: 'act_893697609960592',
        entityLevel: 'adset',
        entityId: 'adset_777',
      },
      actionType: 'pause',
      fetchImpl,
    });
    approveV10Action('org-1', { draftId: draft.draftId, payloadHash: draft.payloadHash, actorEmail: 'owner@edura.vn' });

    const executed = await executeV10Action('org-1', {
      draftId: draft.draftId,
      payloadHash: draft.payloadHash,
      fetchImpl,
    });
    expect(executed.status).toBe('executed_verified');
    expect(executed.afterState?.status).toBe('PAUSED');
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(1);

    // Idempotent second call must NOT send another POST to Meta
    const replay = await executeV10Action('org-1', {
      draftId: draft.draftId,
      payloadHash: draft.payloadHash,
      fetchImpl,
    });
    expect(replay.status).toBe('executed_verified');
    expect(calls.filter(c => c.method === 'POST')).toHaveLength(1);
  });

  it('splits bulk preview cleanly into eligible and rejected targets (TikTok auth blocked)', async () => {
    const { fetchImpl } = makeMockFetch({ entityLevel: 'adset', status: 'ACTIVE', dailyBudget: '100000' });
    const bulk = await previewV10BulkActions('org-1', {
      actionType: 'pause',
      targets: [
        {
          provider: 'meta',
          accountId: 'act_893697609960592',
          entityLevel: 'adset',
          entityId: 'adset_777',
        },
        {
          provider: 'tiktok',
          accountId: '7541323488670895440',
          entityLevel: 'adset',
          entityId: 'tt_ag_1',
        },
      ],
      fetchImpl,
    });
    expect(bulk.eligible).toHaveLength(1);
    expect(bulk.rejected).toHaveLength(1);
    expect(bulk.rejected[0]?.entityRef.provider).toBe('tiktok');
    expect(bulk.rejected[0]?.rejectionReason).toMatch(/TikTok/i);
  });
});
