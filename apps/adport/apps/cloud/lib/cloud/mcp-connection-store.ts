import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decryptSecret, digestState, encryptSecret } from '@/lib/crypto';
import type { AuthProfileType, IntegrationType, PlatformFamilyId, RuntimeType } from './connection-catalog';

export interface StoredMcpAccount {
  id: string;
  name: string;
  currency?: string | null;
  timezone?: string | null;
  status?: string | null;
  businessName?: string | null;
  /** false when the provider says the account cannot be queried through this connection. */
  queryable?: boolean | null;
  /** Meta only: false while Ads MCP is still rolling out for this ad account. */
  mcpEnabled?: boolean | null;
  unavailableReason?: string | null;
  spend?: number | null;
  impressions?: number | null;
  clicks?: number | null;
  conversions?: number | null;
}

export interface StoredMcpLiveTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  cpa: number | null;
  currency: string;
  accountsWithData: number;
  accountsQueried: number;
}

export type LiveReportPreset = '7d' | '30d' | '90d' | '180d' | '365d' | 'lifetime' | 'custom';

export interface StoredMcpLiveSnapshot {
  fetchedAt: string;
  advertiserId: string;
  advertiserLabel?: string;
  preset?: LiveReportPreset;
  from: string;
  to: string;
  tool: string;
  totals?: StoredMcpLiveTotals;
  accountSummaries?: StoredMcpAccount[];
  rows: Array<Record<string, unknown>>;
}

export interface StoredMcpSyncState {
  autoSyncOnConnect: boolean;
  intervalMinutes: number;
  windowDays: number;
  lastSyncAt: string | null;
  nextSyncDueAt: string | null;
  lastSyncStatus: 'ok' | 'partial' | 'error' | 'never';
  lastSyncTrigger: 'on_connect' | 'scheduled_auto' | 'manual' | null;
  lastSyncMessage: string | null;
  accountsSynced: number;
  rowsSynced: number;
  postgresPersisted?: boolean;
  postgresJobId?: string | null;
  dailyRowsPersisted?: number;
  campaignRowsPersisted?: number;
  totalCampaignsOnPlatform?: number;
  completeCoverage?: boolean;
}

export interface StoredMcpConnectionSummary {
  id: string;
  organizationId: string;
  platform: PlatformFamilyId;
  connectorId: string;
  label: string;
  integrationType: IntegrationType;
  runtimeType: RuntimeType;
  authProfileId: string;
  authProfileLabel: string;
  authProfileType: AuthProfileType;
  endpointUrl: string;
  status: 'connected' | 'error' | 'pending';
  capabilities: string[];
  tokenLifespan: string;
  expiresAt: string | null;
  createdAt: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
  serverInfo: { name: string; version: string } | null;
  discoveredTools: string[];
  discoveredAccountCount: number | null;
  discoveredAccounts?: StoredMcpAccount[];
  selectedAccountIds?: string[];
  lastLiveReport?: StoredMcpLiveSnapshot | null;
  syncState?: StoredMcpSyncState | null;
  hasSecret: boolean;
}

export interface StoredMcpSecretPayload {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  tokenEndpoint?: string;
  scopes?: string[];
}

interface PersistedMcpRecord {
  summary: StoredMcpConnectionSummary;
  secretCiphertext: string | null;
}

interface PendingMcpOAuthState {
  stateHash: string;
  organizationId: string;
  userId: string;
  connectorId: string;
  authProfileId: string;
  label: string;
  endpointUrl: string;
  tokenEndpoint: string;
  redirectUri: string;
  scopes: string[];
  secretCiphertext: string;
  expiresAt: string;
}

interface VaultFile {
  version: 1;
  connections: PersistedMcpRecord[];
  oauthStates: PendingMcpOAuthState[];
}

function vaultFilePath(): string {
  if (process.env.MARCOM_MCP_VAULT_PATH) {
    return process.env.MARCOM_MCP_VAULT_PATH;
  }
  return path.join(process.cwd(), '.marcom-vault', 'mcp-connections.enc.json');
}

async function readVault(): Promise<VaultFile> {
  const file = vaultFilePath();
  try {
    const raw = await readFile(/* turbopackIgnore: true */ file, 'utf8');
    const parsed = JSON.parse(raw) as Partial<VaultFile>;
    return {
      version: 1,
      connections: Array.isArray(parsed.connections) ? parsed.connections : [],
      oauthStates: Array.isArray(parsed.oauthStates) ? parsed.oauthStates : [],
    };
  } catch {
    return { version: 1, connections: [], oauthStates: [] };
  }
}

async function writeVault(vault: VaultFile): Promise<void> {
  const file = vaultFilePath();
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ file, JSON.stringify(vault, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function connectionAad(organizationId: string, connectionId: string): string {
  return `marcom:mcp-conn:${organizationId}:${connectionId}`;
}

function oauthStateAad(organizationId: string, stateHash: string): string {
  return `marcom:mcp-oauth:${organizationId}:${stateHash}`;
}

export async function listStoredMcpConnections(organizationId: string): Promise<StoredMcpConnectionSummary[]> {
  const vault = await readVault();
  return vault.connections
    .filter(record => record.summary.organizationId === organizationId)
    .map(record => record.summary)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllStoredMcpConnections(): Promise<StoredMcpConnectionSummary[]> {
  const vault = await readVault();
  return vault.connections
    .map(record => record.summary)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Reconnect semantics: re-authorizing the same connector/auth profile/label updates the existing
 * connection instead of creating a duplicate that would compete for the same external accounts.
 */
export async function findReusableMcpConnectionId(
  organizationId: string,
  match: { connectorId: string; authProfileId: string; label: string },
): Promise<string | undefined> {
  const vault = await readVault();
  return vault.connections.find(
    item => item.summary.organizationId === organizationId
      && item.summary.connectorId === match.connectorId
      && item.summary.authProfileId === match.authProfileId
      && item.summary.label === match.label,
  )?.summary.id;
}

export async function getStoredMcpConnection(organizationId: string, connectionId: string): Promise<{
  summary: StoredMcpConnectionSummary;
  secret: StoredMcpSecretPayload;
} | null> {
  const vault = await readVault();
  const record = vault.connections.find(
    item => item.summary.organizationId === organizationId && item.summary.id === connectionId,
  );
  if (!record) return null;
  const secret = record.secretCiphertext
    ? decryptSecret<StoredMcpSecretPayload>(record.secretCiphertext, connectionAad(organizationId, connectionId))
    : {};
  return { summary: record.summary, secret };
}

export async function saveStoredMcpConnection(
  input: Omit<StoredMcpConnectionSummary, 'id' | 'createdAt' | 'hasSecret'> & { id?: string },
  secret: StoredMcpSecretPayload,
): Promise<StoredMcpConnectionSummary> {
  const vault = await readVault();
  const id = input.id ?? randomUUID();
  const now = new Date().toISOString();
  const hasSecret = Boolean(secret.accessToken || secret.refreshToken || secret.clientSecret);
  const existingIndex = vault.connections.findIndex(
    item => item.summary.organizationId === input.organizationId && item.summary.id === id,
  );
  const previous = existingIndex >= 0 ? vault.connections[existingIndex]!.summary : null;
  const summary: StoredMcpConnectionSummary = {
    ...input,
    // Reconnect keeps discovered assets, selection, last report and sync schedule.
    ...(previous?.discoveredAccounts ? { discoveredAccounts: previous.discoveredAccounts } : {}),
    ...(previous?.discoveredAccounts ? { discoveredAccountCount: previous.discoveredAccountCount } : {}),
    ...(previous?.selectedAccountIds ? { selectedAccountIds: previous.selectedAccountIds } : {}),
    ...(previous?.lastLiveReport ? { lastLiveReport: previous.lastLiveReport } : {}),
    ...(previous?.syncState ? { syncState: previous.syncState } : {}),
    id,
    createdAt: previous ? previous.createdAt : now,
    hasSecret,
  };
  const secretCiphertext = hasSecret
    ? encryptSecret(secret, connectionAad(input.organizationId, id))
    : null;
  const nextRecord: PersistedMcpRecord = { summary, secretCiphertext };
  if (existingIndex >= 0) {
    vault.connections[existingIndex] = nextRecord;
  } else {
    vault.connections.push(nextRecord);
  }
  await writeVault(vault);
  return summary;
}

export async function updateStoredMcpConnectionStatus(
  organizationId: string,
  connectionId: string,
  patch: Partial<Pick<
    StoredMcpConnectionSummary,
    | 'status'
    | 'lastVerifiedAt'
    | 'lastError'
    | 'serverInfo'
    | 'discoveredTools'
    | 'discoveredAccountCount'
    | 'discoveredAccounts'
    | 'selectedAccountIds'
    | 'lastLiveReport'
    | 'syncState'
    | 'expiresAt'
  >>,
): Promise<StoredMcpConnectionSummary | null> {
  const vault = await readVault();
  const index = vault.connections.findIndex(
    item => item.summary.organizationId === organizationId && item.summary.id === connectionId,
  );
  if (index < 0) return null;
  const updated: StoredMcpConnectionSummary = {
    ...vault.connections[index]!.summary,
    ...patch,
  };
  vault.connections[index] = { ...vault.connections[index]!, summary: updated };
  await writeVault(vault);
  return updated;
}

export async function updateStoredMcpSecret(
  organizationId: string,
  connectionId: string,
  secretPatch: Partial<StoredMcpSecretPayload>,
  expiresAt?: string | null,
): Promise<void> {
  const vault = await readVault();
  const index = vault.connections.findIndex(
    item => item.summary.organizationId === organizationId && item.summary.id === connectionId,
  );
  if (index < 0) return;
  const current = vault.connections[index]!;
  const existingSecret = current.secretCiphertext
    ? decryptSecret<StoredMcpSecretPayload>(current.secretCiphertext, connectionAad(organizationId, connectionId))
    : {};
  const merged: StoredMcpSecretPayload = { ...existingSecret, ...secretPatch };
  vault.connections[index] = {
    summary: {
      ...current.summary,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
      hasSecret: Boolean(merged.accessToken || merged.refreshToken || merged.clientSecret),
    },
    secretCiphertext: encryptSecret(merged, connectionAad(organizationId, connectionId)),
  };
  await writeVault(vault);
}

export async function deleteStoredMcpConnection(organizationId: string, connectionId: string): Promise<boolean> {
  const vault = await readVault();
  const before = vault.connections.length;
  vault.connections = vault.connections.filter(
    item => !(item.summary.organizationId === organizationId && item.summary.id === connectionId),
  );
  if (vault.connections.length === before) return false;
  await writeVault(vault);
  return true;
}

export async function createMcpOAuthState(input: {
  state: string;
  organizationId: string;
  userId: string;
  connectorId: string;
  authProfileId: string;
  label: string;
  endpointUrl: string;
  tokenEndpoint: string;
  redirectUri: string;
  scopes: string[];
  codeVerifier: string;
  clientId: string;
  clientSecret?: string;
}): Promise<void> {
  const vault = await readVault();
  const nowMs = Date.now();
  vault.oauthStates = vault.oauthStates.filter(item => Date.parse(item.expiresAt) > nowMs);
  const stateHash = digestState(input.state);
  const secretCiphertext = encryptSecret(
    {
      codeVerifier: input.codeVerifier,
      clientId: input.clientId,
      ...(input.clientSecret ? { clientSecret: input.clientSecret } : {}),
    },
    oauthStateAad(input.organizationId, stateHash),
  );
  vault.oauthStates.push({
    stateHash,
    organizationId: input.organizationId,
    userId: input.userId,
    connectorId: input.connectorId,
    authProfileId: input.authProfileId,
    label: input.label,
    endpointUrl: input.endpointUrl,
    tokenEndpoint: input.tokenEndpoint,
    redirectUri: input.redirectUri,
    scopes: input.scopes,
    secretCiphertext,
    expiresAt: new Date(nowMs + 10 * 60 * 1000).toISOString(),
  });
  await writeVault(vault);
}

export async function consumeMcpOAuthState(state: string, userId: string): Promise<{
  organizationId: string;
  connectorId: string;
  authProfileId: string;
  label: string;
  endpointUrl: string;
  tokenEndpoint: string;
  redirectUri: string;
  scopes: string[];
  codeVerifier: string;
  clientId: string;
  clientSecret?: string;
} | null> {
  const vault = await readVault();
  const nowMs = Date.now();
  const stateHash = digestState(state);
  const index = vault.oauthStates.findIndex(
    item => item.stateHash === stateHash && item.userId === userId && Date.parse(item.expiresAt) > nowMs,
  );
  if (index < 0) return null;
  const record = vault.oauthStates[index]!;
  vault.oauthStates.splice(index, 1);
  vault.oauthStates = vault.oauthStates.filter(item => Date.parse(item.expiresAt) > nowMs);
  await writeVault(vault);
  const secret = decryptSecret<{ codeVerifier: string; clientId: string; clientSecret?: string }>(
    record.secretCiphertext,
    oauthStateAad(record.organizationId, stateHash),
  );
  return {
    organizationId: record.organizationId,
    connectorId: record.connectorId,
    authProfileId: record.authProfileId,
    label: record.label,
    endpointUrl: record.endpointUrl,
    tokenEndpoint: record.tokenEndpoint,
    redirectUri: record.redirectUri,
    scopes: record.scopes,
    ...secret,
  };
}
