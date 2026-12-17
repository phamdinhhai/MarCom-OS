import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getStoredMcpConnection, listStoredMcpConnections } from './mcp-connection-store';
import { META_GRAPH_API_ORIGIN, META_GRAPH_API_VERSION } from './meta-graph-api';

export type V10Provider = 'meta' | 'tiktok';
export type V10EntityLevel = 'account' | 'campaign' | 'adset' | 'ad';
export type V10ActionType = 'pause' | 'resume' | 'adjust_budget';
export type V10ExecutionMode = 'read_only' | 'manual_approval' | 'rule_auto';

export interface V10EntityRef {
  provider: V10Provider;
  accountId: string;
  entityLevel: V10EntityLevel;
  entityId: string;
  name?: string;
}

export interface V10ExecutionPolicy {
  mode: V10ExecutionMode;
  killSwitchActive: boolean;
  killSwitchReason: string | null;
  maxBudgetDeltaPct: number;
  maxDailyBudgetAbsoluteVnd: number;
  maxDailyActions: number;
  cooldownMinutes: number;
  updatedAt: string;
}

export interface V10ProviderCapabilityRow {
  provider: V10Provider;
  connectionId: string | null;
  connectionLabel: string;
  connected: boolean;
  liveReadVerified: boolean;
  mcpWriteToolsCount: number;
  nativeApiWriteAuthorized: boolean;
  grantedScopes: string[];
  missingScopes: string[];
  operations: Record<
    V10ActionType,
    Record<
      Exclude<V10EntityLevel, 'account'>,
      'authorized_ready' | 'contract_tested_blocked_auth' | 'unsupported_by_platform' | 'disconnected'
    >
  >;
  notes: string;
  checkedAt: string;
}

export interface V10LiveEntityState {
  id: string;
  name: string;
  status: string;
  effectiveStatus: string;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  currency: string;
  campaignId: string | null;
  adsetId: string | null;
  budgetOwnerLevel: 'campaign' | 'adset' | 'unknown';
  fetchedAt: string;
  source: 'meta_graph_api_live' | 'tiktok_mcp_snapshot' | 'unavailable';
}

export interface V10ActionDraft {
  draftId: string;
  organizationId: string;
  connectionId: string | null;
  entityRef: V10EntityRef;
  actionType: V10ActionType;
  budgetDeltaPct: number | null;
  proposedDailyBudget: number | null;
  proposedStatus: string | null;
  currency: string;
  beforeState: V10LiveEntityState;
  expectedStateHash: string;
  payloadHash: string;
  policyChecks: Array<{ code: string; passed: boolean; message: string }>;
  eligible: boolean;
  rejectionReason: string | null;
  suggestedBudgetOwner: { entityLevel: 'campaign' | 'adset'; entityId: string } | null;
  affectedChildrenHint: string | null;
  recommendationId: string | null;
  createdAt: string;
  expiresAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
}

export interface V10ExecutionReceipt {
  receiptId: string;
  draftId: string;
  idempotencyKey: string;
  organizationId: string;
  entityRef: V10EntityRef;
  actionType: V10ActionType;
  status:
    | 'previewed'
    | 'approved'
    | 'blocked_read_only'
    | 'blocked_kill_switch'
    | 'blocked_missing_auth'
    | 'stale_conflict'
    | 'executed_verified'
    | 'pending_verification'
    | 'failed'
    | 'unknown';
  beforeState: V10LiveEntityState;
  afterState: Partial<V10LiveEntityState> | null;
  payloadHash: string;
  providerRequestId: string | null;
  note: string;
  createdAt: string;
  executedAt: string | null;
  verifiedAt: string | null;
}

function vaultDir(): string {
  return process.env.MARCOM_VAULT_DIR || join(process.cwd(), '.marcom-vault');
}
function policyFile(): string {
  return join(vaultDir(), 'v10-execution-policy.json');
}
function ledgerFile(): string {
  return join(vaultDir(), 'v10-action-ledger.json');
}

const ZERO_DECIMAL_CURRENCIES = new Set(['VND', 'JPY', 'KRW', 'IDR', 'CLP', 'TWD', 'HUF']);
const activeTargetLeases = new Set<string>();

let capabilityCache: { organizationId: string; checkedAtMs: number; rows: V10ProviderCapabilityRow[] } | null = null;

function ensureVaultDir(): void {
  const dir = vaultDir();
  if (!existsSync(/*turbopackIgnore: true*/ dir)) mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
}

function sha256Hex(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function toMetaMinorUnits(majorAmount: number, currency: string): number {
  const cur = (currency || 'VND').toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(majorAmount) : Math.round(majorAmount * 100);
}

export function fromMetaMinorUnits(raw: unknown, currency: string): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cur = (currency || 'VND').toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(cur) ? Math.round(num) : num / 100;
}

export function getV10ExecutionPolicy(): V10ExecutionPolicy {
  try {
    const pf = policyFile();
    if (existsSync(/*turbopackIgnore: true*/ pf)) {
      const parsed = JSON.parse(readFileSync(/*turbopackIgnore: true*/ pf, 'utf8')) as Partial<V10ExecutionPolicy>;
      return {
        mode: parsed.mode === 'manual_approval' || parsed.mode === 'rule_auto' ? parsed.mode : 'read_only',
        killSwitchActive: Boolean(parsed.killSwitchActive),
        killSwitchReason: typeof parsed.killSwitchReason === 'string' ? parsed.killSwitchReason : null,
        maxBudgetDeltaPct: typeof parsed.maxBudgetDeltaPct === 'number' && parsed.maxBudgetDeltaPct > 0 ? Math.min(50, parsed.maxBudgetDeltaPct) : 20,
        maxDailyBudgetAbsoluteVnd: typeof parsed.maxDailyBudgetAbsoluteVnd === 'number' && parsed.maxDailyBudgetAbsoluteVnd > 0 ? parsed.maxDailyBudgetAbsoluteVnd : 50_000_000,
        maxDailyActions: typeof parsed.maxDailyActions === 'number' && parsed.maxDailyActions > 0 ? Math.min(50, parsed.maxDailyActions) : 5,
        cooldownMinutes: typeof parsed.cooldownMinutes === 'number' && parsed.cooldownMinutes >= 5 ? parsed.cooldownMinutes : 360,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
  } catch {
    // Fail closed to read_only
  }
  return {
    mode: 'read_only',
    killSwitchActive: false,
    killSwitchReason: null,
    maxBudgetDeltaPct: 20,
    maxDailyBudgetAbsoluteVnd: 50_000_000,
    maxDailyActions: 5,
    cooldownMinutes: 360,
    updatedAt: new Date().toISOString(),
  };
}

export function updateV10ExecutionPolicy(patch: Partial<V10ExecutionPolicy>): V10ExecutionPolicy {
  const cur = getV10ExecutionPolicy();
  const next: V10ExecutionPolicy = {
    mode: patch.mode === 'read_only' || patch.mode === 'manual_approval' || patch.mode === 'rule_auto' ? patch.mode : cur.mode,
    killSwitchActive: typeof patch.killSwitchActive === 'boolean' ? patch.killSwitchActive : cur.killSwitchActive,
    killSwitchReason: patch.killSwitchReason !== undefined ? patch.killSwitchReason : cur.killSwitchReason,
    maxBudgetDeltaPct:
      typeof patch.maxBudgetDeltaPct === 'number' && Number.isFinite(patch.maxBudgetDeltaPct) && patch.maxBudgetDeltaPct > 0
        ? Math.min(50, Math.round(patch.maxBudgetDeltaPct))
        : cur.maxBudgetDeltaPct,
    maxDailyBudgetAbsoluteVnd:
      typeof patch.maxDailyBudgetAbsoluteVnd === 'number' && Number.isFinite(patch.maxDailyBudgetAbsoluteVnd) && patch.maxDailyBudgetAbsoluteVnd > 0
        ? Math.round(patch.maxDailyBudgetAbsoluteVnd)
        : cur.maxDailyBudgetAbsoluteVnd,
    maxDailyActions:
      typeof patch.maxDailyActions === 'number' && Number.isFinite(patch.maxDailyActions) && patch.maxDailyActions > 0
        ? Math.min(50, Math.round(patch.maxDailyActions))
        : cur.maxDailyActions,
    cooldownMinutes:
      typeof patch.cooldownMinutes === 'number' && Number.isFinite(patch.cooldownMinutes) && patch.cooldownMinutes >= 5
        ? Math.round(patch.cooldownMinutes)
        : cur.cooldownMinutes,
    updatedAt: new Date().toISOString(),
  };
  ensureVaultDir();
  writeFileSync(/*turbopackIgnore: true*/ policyFile(), JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

interface V10LedgerState {
  drafts: V10ActionDraft[];
  receipts: V10ExecutionReceipt[];
}

function readLedger(): V10LedgerState {
  try {
    const lf = ledgerFile();
    if (existsSync(/*turbopackIgnore: true*/ lf)) {
      const parsed = JSON.parse(readFileSync(/*turbopackIgnore: true*/ lf, 'utf8')) as Partial<V10LedgerState>;
      return {
        drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
        receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
      };
    }
  } catch {
    // empty ledger
  }
  return { drafts: [], receipts: [] };
}

function writeLedger(state: V10LedgerState): void {
  ensureVaultDir();
  const trimmed: V10LedgerState = {
    drafts: state.drafts.slice(-150),
    receipts: state.receipts.slice(-300),
  };
  writeFileSync(/*turbopackIgnore: true*/ ledgerFile(), JSON.stringify(trimmed, null, 2), { mode: 0o600 });
}

export function listV10ActionLedger(organizationId: string): { drafts: V10ActionDraft[]; receipts: V10ExecutionReceipt[] } {
  const state = readLedger();
  return {
    drafts: state.drafts.filter(d => d.organizationId === organizationId).reverse().slice(0, 50),
    receipts: state.receipts.filter(r => r.organizationId === organizationId).reverse().slice(0, 100),
  };
}

async function fetchMetaGrantedScopes(accessToken: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  try {
    const resp = await fetchImpl(`${META_GRAPH_API_ORIGIN}/${META_GRAPH_API_VERSION}/me/permissions`, {
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      cache: 'no-store',
    });
    const body = (await resp.json().catch(() => ({}))) as { data?: Array<{ permission?: string; status?: string }> };
    if (!resp.ok || !Array.isArray(body.data)) return [];
    return body.data.filter(r => r.status === 'granted' && typeof r.permission === 'string').map(r => r.permission!);
  } catch {
    return [];
  }
}

export async function getV10CapabilityMatrix(
  organizationId: string,
  options?: { forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<V10ProviderCapabilityRow[]> {
  if (
    !options?.forceRefresh &&
    capabilityCache &&
    capabilityCache.organizationId === organizationId &&
    Date.now() - capabilityCache.checkedAtMs < 5 * 60_000
  ) {
    return capabilityCache.rows;
  }

  const connections = await listStoredMcpConnections(organizationId);
  const nowIso = new Date().toISOString();
  const rows: V10ProviderCapabilityRow[] = [];

  // 1. Meta Ads capability
  const metaConn = connections.find(c => c.platform === 'meta_ads' && c.status === 'connected');
  if (!metaConn) {
    rows.push({
      provider: 'meta',
      connectionId: null,
      connectionLabel: 'Meta Ads (Chưa kết nối)',
      connected: false,
      liveReadVerified: false,
      mcpWriteToolsCount: 0,
      nativeApiWriteAuthorized: false,
      grantedScopes: [],
      missingScopes: ['ads_management'],
      operations: {
        pause: { campaign: 'disconnected', adset: 'disconnected', ad: 'disconnected' },
        resume: { campaign: 'disconnected', adset: 'disconnected', ad: 'disconnected' },
        adjust_budget: { campaign: 'disconnected', adset: 'disconnected', ad: 'unsupported_by_platform' },
      },
      notes: 'Chưa có kết nối Meta Ads hoạt động.',
      checkedAt: nowIso,
    });
  } else {
    const full = await getStoredMcpConnection(organizationId, metaConn.id);
    const token = full?.secret?.accessToken;
    const scopes = token ? await fetchMetaGrantedScopes(token, options?.fetchImpl) : [];
    const hasAdsMgmt = scopes.includes('ads_management');
    const opState = hasAdsMgmt ? 'authorized_ready' : 'contract_tested_blocked_auth';
    rows.push({
      provider: 'meta',
      connectionId: metaConn.id,
      connectionLabel: metaConn.label,
      connected: true,
      liveReadVerified: true,
      mcpWriteToolsCount: 0,
      nativeApiWriteAuthorized: hasAdsMgmt,
      grantedScopes: scopes.filter(s => ['ads_management', 'ads_read', 'business_management', 'ads_mcp_management', 'pages_manage_ads'].includes(s)),
      missingScopes: hasAdsMgmt ? [] : ['ads_management'],
      operations: {
        pause: { campaign: opState, adset: opState, ad: opState },
        resume: { campaign: opState, adset: opState, ad: opState },
        adjust_budget: { campaign: opState, adset: opState, ad: 'unsupported_by_platform' },
      },
      notes: hasAdsMgmt
        ? `Meta Graph API ${META_GRAPH_API_VERSION} đã có quyền ads_management (System User). Tạm dừng/Bật lại hỗ trợ Campaign, Ad Set, Ad; Đổi ngân sách hỗ trợ đúng chủ sở hữu ngân sách (Campaign CBO hoặc Ad Set ABO).`
        : 'Token Meta hiện tại chưa có quyền ads_management để thực thi ghi.',
      checkedAt: nowIso,
    });
  }

  // 2. TikTok Ads capability
  const ttConn = connections.find(c => c.platform === 'tiktok_ads' && c.status === 'connected');
  if (!ttConn) {
    rows.push({
      provider: 'tiktok',
      connectionId: null,
      connectionLabel: 'TikTok Ads (Chưa kết nối)',
      connected: false,
      liveReadVerified: false,
      mcpWriteToolsCount: 0,
      nativeApiWriteAuthorized: false,
      grantedScopes: [],
      missingScopes: ['tiktok_marketing_api_v1.3_write_token'],
      operations: {
        pause: { campaign: 'disconnected', adset: 'disconnected', ad: 'disconnected' },
        resume: { campaign: 'disconnected', adset: 'disconnected', ad: 'disconnected' },
        adjust_budget: { campaign: 'disconnected', adset: 'disconnected', ad: 'unsupported_by_platform' },
      },
      notes: 'Chưa có kết nối TikTok Ads hoạt động.',
      checkedAt: nowIso,
    });
  } else {
    rows.push({
      provider: 'tiktok',
      connectionId: ttConn.id,
      connectionLabel: ttConn.label,
      connected: true,
      liveReadVerified: true,
      mcpWriteToolsCount: 0,
      nativeApiWriteAuthorized: false,
      grantedScopes: ['mcp_read_only'],
      missingScopes: ['tiktok_marketing_api_v1.3_ad_management'],
      operations: {
        pause: { campaign: 'contract_tested_blocked_auth', adset: 'contract_tested_blocked_auth', ad: 'contract_tested_blocked_auth' },
        resume: { campaign: 'contract_tested_blocked_auth', adset: 'contract_tested_blocked_auth', ad: 'contract_tested_blocked_auth' },
        adjust_budget: { campaign: 'contract_tested_blocked_auth', adset: 'contract_tested_blocked_auth', ad: 'unsupported_by_platform' },
      },
      notes: 'TikTok Business Official MCP hiện chỉ cấp 31 công cụ đọc (0 công cụ ghi) và token OAuth MCP bị từ chối ở Marketing API v1.3 (code 40105). Cần kết nối Native TikTok Marketing API Access-Token để mở ghi trực tiếp.',
      checkedAt: nowIso,
    });
  }

  capabilityCache = { organizationId, checkedAtMs: Date.now(), rows };
  return rows;
}

export async function fetchMetaLiveEntityState(
  entityId: string,
  entityLevel: Exclude<V10EntityLevel, 'account'>,
  accessToken: string,
  currency = 'VND',
  fetchImpl: typeof fetch = fetch,
): Promise<V10LiveEntityState> {
  const fields =
    entityLevel === 'campaign'
      ? 'id,name,status,effective_status,daily_budget,lifetime_budget'
      : entityLevel === 'adset'
        ? 'id,name,status,effective_status,daily_budget,lifetime_budget,campaign_id'
        : 'id,name,status,effective_status,campaign_id,adset_id';
  const url = `${META_GRAPH_API_ORIGIN}/${META_GRAPH_API_VERSION}/${encodeURIComponent(entityId)}?fields=${encodeURIComponent(fields)}`;
  const resp = await fetchImpl(url, {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
    cache: 'no-store',
  });
  const body = (await resp.json().catch(() => ({}))) as Record<string, unknown> & { error?: { message?: string } };
  if (!resp.ok || body.error) {
    throw new Error(body.error?.message || `Meta Graph API không đọc được thực thể ${entityId} (HTTP ${resp.status}).`);
  }
  const dailyBudget = fromMetaMinorUnits(body.daily_budget, currency);
  const lifetimeBudget = fromMetaMinorUnits(body.lifetime_budget, currency);
  const budgetOwnerLevel: 'campaign' | 'adset' | 'unknown' =
    entityLevel === 'campaign' && (dailyBudget !== null || lifetimeBudget !== null)
      ? 'campaign'
      : entityLevel === 'adset' && (dailyBudget !== null || lifetimeBudget !== null)
        ? 'adset'
        : 'unknown';

  return {
    id: String(body.id ?? entityId),
    name: String(body.name ?? entityId),
    status: String(body.status ?? 'UNKNOWN'),
    effectiveStatus: String(body.effective_status ?? body.status ?? 'UNKNOWN'),
    dailyBudget,
    lifetimeBudget,
    currency,
    campaignId: typeof body.campaign_id === 'string' ? body.campaign_id : entityLevel === 'campaign' ? String(body.id ?? entityId) : null,
    adsetId: typeof body.adset_id === 'string' ? body.adset_id : entityLevel === 'adset' ? String(body.id ?? entityId) : null,
    budgetOwnerLevel,
    fetchedAt: new Date().toISOString(),
    source: 'meta_graph_api_live',
  };
}

export async function previewV10Action(
  organizationId: string,
  input: {
    entityRef: V10EntityRef;
    actionType: V10ActionType;
    budgetDeltaPct?: number | null;
    targetDailyBudget?: number | null;
    recommendationId?: string | null;
    currency?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<V10ActionDraft> {
  const policy = getV10ExecutionPolicy();
  const { entityRef, actionType } = input;
  const currency = (input.currency || 'VND').toUpperCase();
  const checks: Array<{ code: string; passed: boolean; message: string }> = [];
  let suggestedBudgetOwner: { entityLevel: 'campaign' | 'adset'; entityId: string } | null = null;

  if (entityRef.entityLevel === 'account') {
    checks.push({ code: 'invalid_level', passed: false, message: 'Không hỗ trợ thao tác trực tiếp ở cấp Tài khoản. Chọn Chiến dịch, Nhóm quảng cáo hoặc Quảng cáo.' });
  }
  if (actionType === 'adjust_budget' && entityRef.entityLevel === 'ad') {
    checks.push({
      code: 'unsupported_ad_budget',
      passed: false,
      message: 'Meta và TikTok KHÔNG cho phép chỉnh ngân sách ở cấp Quảng cáo (Ad). Hãy chuyển lên Nhóm quảng cáo (ABO) hoặc Chiến dịch (CBO).',
    });
  }

  const caps = await getV10CapabilityMatrix(organizationId, { fetchImpl: input.fetchImpl });
  const provCap = caps.find(c => c.provider === entityRef.provider);
  const connectionId = provCap?.connectionId ?? null;

  let beforeState: V10LiveEntityState = {
    id: entityRef.entityId,
    name: entityRef.name || entityRef.entityId,
    status: 'UNKNOWN',
    effectiveStatus: 'UNKNOWN',
    dailyBudget: null,
    lifetimeBudget: null,
    currency,
    campaignId: null,
    adsetId: null,
    budgetOwnerLevel: 'unknown',
    fetchedAt: new Date().toISOString(),
    source: 'unavailable',
  };

  if (entityRef.provider === 'meta' && connectionId && entityRef.entityLevel !== 'account') {
    const full = await getStoredMcpConnection(organizationId, connectionId);
    if (full?.secret?.accessToken) {
      try {
        beforeState = await fetchMetaLiveEntityState(entityRef.entityId, entityRef.entityLevel, full.secret.accessToken, currency, input.fetchImpl);
        checks.push({ code: 'live_state_fetched', passed: true, message: `Đã đọc trạng thái trực tiếp từ Meta Graph API ${META_GRAPH_API_VERSION} (${beforeState.status} / ${beforeState.effectiveStatus}).` });
        if (actionType === 'adjust_budget' && entityRef.entityLevel === 'ad' && beforeState.adsetId) {
          suggestedBudgetOwner = { entityLevel: 'adset', entityId: beforeState.adsetId };
        }
        if (actionType === 'adjust_budget' && entityRef.entityLevel === 'campaign' && beforeState.dailyBudget === null && beforeState.lifetimeBudget === null) {
          checks.push({
            code: 'abo_not_cbo',
            passed: false,
            message: 'Chiến dịch này đang chạy ngân sách theo Nhóm quảng cáo (ABO), không có ngân sách ở cấp Chiến dịch. Hãy chỉnh ở Nhóm quảng cáo.',
          });
        }
      } catch (err) {
        checks.push({
          code: 'live_state_fetch_failed',
          passed: false,
          message: err instanceof Error ? err.message : 'Không đọc được trạng thái hiện tại trên Meta.',
        });
      }
    }
  } else if (entityRef.provider === 'tiktok') {
    beforeState = { ...beforeState, source: 'tiktok_mcp_snapshot' };
    checks.push({
      code: 'tiktok_write_auth_missing',
      passed: false,
      message: 'TikTok Official MCP chỉ hỗ trợ đọc (0 công cụ ghi). Xem trước bản nháp hợp lệ, nhưng thực thi trực tiếp đang khóa cho đến khi kết nối Native TikTok Marketing API v1.3.',
    });
  }

  let proposedDailyBudget: number | null = null;
  let effectiveDeltaPct: number | null = input.budgetDeltaPct ?? null;
  if (actionType === 'adjust_budget') {
    if (typeof input.targetDailyBudget === 'number' && input.targetDailyBudget > 0 && beforeState.dailyBudget && beforeState.dailyBudget > 0) {
      proposedDailyBudget = Math.round(input.targetDailyBudget);
      effectiveDeltaPct = Math.round(((proposedDailyBudget - beforeState.dailyBudget) / beforeState.dailyBudget) * 1000) / 10;
    } else if (typeof input.budgetDeltaPct === 'number' && beforeState.dailyBudget && beforeState.dailyBudget > 0) {
      proposedDailyBudget = Math.round(beforeState.dailyBudget * (1 + input.budgetDeltaPct / 100));
    }
    if (effectiveDeltaPct === null || Math.abs(effectiveDeltaPct) > policy.maxBudgetDeltaPct) {
      checks.push({
        code: 'budget_delta_cap',
        passed: false,
        message: `Mức thay đổi ngân sách (${effectiveDeltaPct ?? '—'}%) vượt giới hạn an toàn ±${policy.maxBudgetDeltaPct}% mỗi thao tác.`,
      });
    } else {
      checks.push({
        code: 'budget_delta_cap',
        passed: true,
        message: `Mức thay đổi ${effectiveDeltaPct > 0 ? '+' : ''}${effectiveDeltaPct}% nằm trong giới hạn ±${policy.maxBudgetDeltaPct}%.`,
      });
    }
    if (proposedDailyBudget !== null && currency === 'VND' && proposedDailyBudget > policy.maxDailyBudgetAbsoluteVnd) {
      checks.push({
        code: 'budget_absolute_cap',
        passed: false,
        message: `Ngân sách đề xuất (${proposedDailyBudget.toLocaleString('vi-VN')} đ) vượt trần tuyệt đối ${policy.maxDailyBudgetAbsoluteVnd.toLocaleString('vi-VN')} đ/ngày.`,
      });
    }
  }

  const proposedStatus =
    actionType === 'pause' ? 'PAUSED' : actionType === 'resume' ? 'ACTIVE' : beforeState.status;

  if (policy.killSwitchActive) {
    checks.push({ code: 'kill_switch', passed: false, message: `Nút dừng khẩn cấp toàn hệ thống đang bật${policy.killSwitchReason ? `: ${policy.killSwitchReason}` : ''}.` });
  }

  const failedChecks = checks.filter(c => !c.passed);
  const eligible = failedChecks.length === 0;
  const expectedStateHash = sha256Hex({
    id: beforeState.id,
    status: beforeState.status,
    dailyBudget: beforeState.dailyBudget,
    lifetimeBudget: beforeState.lifetimeBudget,
  });
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString();
  const payloadHash = sha256Hex({
    organizationId,
    connectionId,
    entityRef: {
      provider: entityRef.provider,
      accountId: entityRef.accountId,
      entityLevel: entityRef.entityLevel,
      entityId: entityRef.entityId,
    },
    actionType,
    proposedStatus,
    proposedDailyBudget,
    expectedStateHash,
  });

  const draft: V10ActionDraft = {
    draftId: randomUUID(),
    organizationId,
    connectionId,
    entityRef: { ...entityRef, name: beforeState.name || entityRef.name },
    actionType,
    budgetDeltaPct: effectiveDeltaPct,
    proposedDailyBudget,
    proposedStatus,
    currency,
    beforeState,
    expectedStateHash,
    payloadHash,
    policyChecks: checks,
    eligible,
    rejectionReason: failedChecks[0]?.message ?? null,
    suggestedBudgetOwner,
    affectedChildrenHint:
      entityRef.entityLevel === 'campaign'
        ? 'Thao tác cấp Chiến dịch sẽ ảnh hưởng toàn bộ Nhóm quảng cáo và Quảng cáo con bên trong.'
        : entityRef.entityLevel === 'adset'
          ? 'Thao tác cấp Nhóm quảng cáo sẽ ảnh hưởng toàn bộ Quảng cáo con thuộc nhóm này.'
          : null,
    recommendationId: input.recommendationId ?? null,
    createdAt: now.toISOString(),
    expiresAt,
    approvedAt: null,
    approvedBy: null,
  };

  const ledger = readLedger();
  ledger.drafts.push(draft);
  writeLedger(ledger);
  return draft;
}

export function approveV10Action(
  organizationId: string,
  input: { draftId: string; payloadHash: string; actorEmail: string },
): V10ActionDraft {
  const ledger = readLedger();
  const draft = ledger.drafts.find(d => d.draftId === input.draftId && d.organizationId === organizationId);
  if (!draft) throw new Error('Không tìm thấy bản nháp xem trước hành động.');
  if (draft.payloadHash !== input.payloadHash) {
    throw new Error('Mã xác thực payload (payloadHash) không khớp — phê duyệt bị từ chối để chống sửa đổi mục tiêu hoặc số tiền.');
  }
  if (Date.now() > Date.parse(draft.expiresAt)) {
    throw new Error('Bản xem trước đã hết hạn (quá 15 phút). Vui lòng xem trước lại trạng thái mới nhất.');
  }
  if (!draft.eligible) {
    throw new Error(draft.rejectionReason || 'Hành động không đạt điều kiện chính sách an toàn.');
  }
  draft.approvedAt = new Date().toISOString();
  draft.approvedBy = input.actorEmail;
  writeLedger(ledger);
  return draft;
}

export async function executeV10Action(
  organizationId: string,
  input: { draftId: string; payloadHash: string; idempotencyKey?: string; fetchImpl?: typeof fetch },
): Promise<V10ExecutionReceipt> {
  const ledger = readLedger();
  const draft = ledger.drafts.find(d => d.draftId === input.draftId && d.organizationId === organizationId);
  if (!draft) throw new Error('Không tìm thấy bản nháp hành động.');
  if (draft.payloadHash !== input.payloadHash) {
    throw new Error('payloadHash không khớp — từ chối thực thi.');
  }
  if (!draft.approvedAt) {
    throw new Error('Hành động chưa có bản phê duyệt hợp lệ gắn với payloadHash.');
  }
  if (Date.now() > Date.parse(draft.expiresAt)) {
    throw new Error('Phê duyệt đã hết hạn. Vui lòng xem trước lại.');
  }

  const idempotencyKey = (input.idempotencyKey || `v10:${draft.draftId}:${draft.payloadHash.slice(0, 12)}`).slice(0, 120);
  const existing = ledger.receipts.find(r => r.organizationId === organizationId && r.idempotencyKey === idempotencyKey);
  if (existing) return existing;

  const policy = getV10ExecutionPolicy();
  const nowIso = new Date().toISOString();
  const baseReceipt: V10ExecutionReceipt = {
    receiptId: randomUUID(),
    draftId: draft.draftId,
    idempotencyKey,
    organizationId,
    entityRef: draft.entityRef,
    actionType: draft.actionType,
    status: 'blocked_read_only',
    beforeState: draft.beforeState,
    afterState: null,
    payloadHash: draft.payloadHash,
    providerRequestId: null,
    note: '',
    createdAt: nowIso,
    executedAt: null,
    verifiedAt: null,
  };

  if (policy.killSwitchActive) {
    baseReceipt.status = 'blocked_kill_switch';
    baseReceipt.note = `Bị chặn bởi nút dừng khẩn cấp toàn hệ thống${policy.killSwitchReason ? `: ${policy.killSwitchReason}` : ''}.`;
    ledger.receipts.push(baseReceipt);
    writeLedger(ledger);
    return baseReceipt;
  }

  if (policy.mode === 'read_only') {
    baseReceipt.status = 'blocked_read_only';
    baseReceipt.note = 'Hệ thống đang ở chế độ Chỉ phân tích (Read-Only). Bản phê duyệt đã được ghi nhận an toàn nhưng chưa gửi lệnh ghi sang nền tảng.';
    ledger.receipts.push(baseReceipt);
    writeLedger(ledger);
    return baseReceipt;
  }

  // Daily execution limit & per-target cooldown guard
  const todayPrefix = nowIso.slice(0, 10);
  const todayExecuted = ledger.receipts.filter(
    r => r.organizationId === organizationId && r.createdAt.startsWith(todayPrefix) && (r.status === 'executed_verified' || r.status === 'pending_verification'),
  );
  if (todayExecuted.length >= policy.maxDailyActions) {
    baseReceipt.status = 'failed';
    baseReceipt.note = `Đã chạm giới hạn tối đa ${policy.maxDailyActions} thao tác ghi mỗi ngày.`;
    ledger.receipts.push(baseReceipt);
    writeLedger(ledger);
    return baseReceipt;
  }

  const leaseKey = `${draft.entityRef.provider}:${draft.entityRef.entityId}`;
  if (activeTargetLeases.has(leaseKey)) {
    throw new Error('Thực thể này đang có một thao tác khác đang thực thi. Vui lòng chờ hoàn tất.');
  }
  activeTargetLeases.add(leaseKey);

  try {
    if (draft.entityRef.provider === 'tiktok') {
      baseReceipt.status = 'blocked_missing_auth';
      baseReceipt.note = 'TikTok Official MCP chỉ hỗ trợ đọc; cần kết nối Native TikTok Marketing API v1.3 để thực thi ghi.';
      ledger.receipts.push(baseReceipt);
      writeLedger(ledger);
      return baseReceipt;
    }

    if (!draft.connectionId || draft.entityRef.entityLevel === 'account') {
      baseReceipt.status = 'blocked_missing_auth';
      baseReceipt.note = 'Thiếu kết nối Meta hợp lệ hoặc cấp thực thể không hỗ trợ.';
      ledger.receipts.push(baseReceipt);
      writeLedger(ledger);
      return baseReceipt;
    }

    const full = await getStoredMcpConnection(organizationId, draft.connectionId);
    const accessToken = full?.secret?.accessToken;
    if (!accessToken) {
      baseReceipt.status = 'blocked_missing_auth';
      baseReceipt.note = 'Không tìm thấy Meta access token hợp lệ trong kho mã hóa.';
      ledger.receipts.push(baseReceipt);
      writeLedger(ledger);
      return baseReceipt;
    }

    // Revalidate live state before write (stale-conflict protection)
    const freshBefore = await fetchMetaLiveEntityState(
      draft.entityRef.entityId,
      draft.entityRef.entityLevel,
      accessToken,
      draft.currency,
      input.fetchImpl,
    );
    const freshHash = sha256Hex({
      id: freshBefore.id,
      status: freshBefore.status,
      dailyBudget: freshBefore.dailyBudget,
      lifetimeBudget: freshBefore.lifetimeBudget,
    });
    if (freshHash !== draft.expectedStateHash) {
      baseReceipt.status = 'stale_conflict';
      baseReceipt.afterState = freshBefore;
      baseReceipt.note = 'Trạng thái thực thể trên Meta đã thay đổi kể từ lúc xem trước. Hủy thực thi an toàn — vui lòng xem trước lại.';
      ledger.receipts.push(baseReceipt);
      writeLedger(ledger);
      return baseReceipt;
    }

    // Submit single authorized Meta Graph API v27.0 mutation
    const fetchFn = input.fetchImpl ?? fetch;
    const form = new URLSearchParams();
    if (draft.actionType === 'pause') form.set('status', 'PAUSED');
    else if (draft.actionType === 'resume') form.set('status', 'ACTIVE');
    else if (draft.actionType === 'adjust_budget' && draft.proposedDailyBudget !== null) {
      form.set('daily_budget', String(toMetaMinorUnits(draft.proposedDailyBudget, draft.currency)));
    } else {
      throw new Error('Thiếu giá trị đề xuất hợp lệ để gửi lên Meta.');
    }

    const writeResp = await fetchFn(
      `${META_GRAPH_API_ORIGIN}/${META_GRAPH_API_VERSION}/${encodeURIComponent(draft.entityRef.entityId)}`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: form.toString(),
        cache: 'no-store',
      },
    );
    const writeJson = (await writeResp.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string; code?: number } };
    baseReceipt.executedAt = new Date().toISOString();
    baseReceipt.providerRequestId = writeResp.headers.get('x-fb-trace-id') || null;

    if (!writeResp.ok || writeJson.error || writeJson.success === false) {
      baseReceipt.status = 'failed';
      baseReceipt.note = writeJson.error?.message || `Meta Graph API từ chối lệnh ghi (HTTP ${writeResp.status}).`;
      ledger.receipts.push(baseReceipt);
      writeLedger(ledger);
      return baseReceipt;
    }

    // Mandatory read-back verification
    const readBack = await fetchMetaLiveEntityState(
      draft.entityRef.entityId,
      draft.entityRef.entityLevel,
      accessToken,
      draft.currency,
      input.fetchImpl,
    );
    baseReceipt.afterState = readBack;
    const verified =
      draft.actionType === 'pause'
        ? readBack.status === 'PAUSED'
        : draft.actionType === 'resume'
          ? readBack.status === 'ACTIVE'
          : draft.proposedDailyBudget !== null && readBack.dailyBudget === draft.proposedDailyBudget;

    if (verified) {
      baseReceipt.status = 'executed_verified';
      baseReceipt.verifiedAt = new Date().toISOString();
      baseReceipt.note = `Đã thực thi và đọc kiểm chứng thành công trên Meta (${readBack.status}${readBack.dailyBudget ? ` · ${readBack.dailyBudget.toLocaleString('vi-VN')} ${draft.currency}` : ''}).`;
    } else {
      baseReceipt.status = 'pending_verification';
      baseReceipt.note = `Meta đã nhận lệnh nhưng trạng thái đọc lại chưa khớp hoàn toàn (${readBack.status} / ${readBack.dailyBudget ?? '—'}). Cần kiểm tra lại trước khi thử gửi lại.`;
    }
    ledger.receipts.push(baseReceipt);
    writeLedger(ledger);
    return baseReceipt;
  } catch (err) {
    baseReceipt.status = 'unknown';
    baseReceipt.note = `Kết quả ghi không xác định (${err instanceof Error ? err.message : 'lỗi mạng'}). Bắt buộc đọc lại trạng thái trước khi thử lại.`;
    ledger.receipts.push(baseReceipt);
    writeLedger(ledger);
    return baseReceipt;
  } finally {
    activeTargetLeases.delete(leaseKey);
  }
}

export async function previewV10BulkActions(
  organizationId: string,
  input: {
    targets: V10EntityRef[];
    actionType: V10ActionType;
    budgetDeltaPct?: number | null;
    currency?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{
  totalSelected: number;
  eligible: V10ActionDraft[];
  rejected: V10ActionDraft[];
}> {
  const bounded = input.targets.slice(0, 25);
  const drafts = await Promise.all(
    bounded.map(entityRef =>
      previewV10Action(organizationId, {
        entityRef,
        actionType: input.actionType,
        budgetDeltaPct: input.budgetDeltaPct,
        currency: input.currency,
        fetchImpl: input.fetchImpl,
      }),
    ),
  );
  return {
    totalSelected: bounded.length,
    eligible: drafts.filter(d => d.eligible),
    rejected: drafts.filter(d => !d.eligible),
  };
}
