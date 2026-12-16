import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createSign, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type BusinessTemplateCode =
  | 'EDURA_MARKETING_V1'
  | 'EDURA_SALE_V1'
  | 'EDURA_JLPT_MARKETING_V1'
  | 'EDURA_JLPT_SALE_V1';

export const BUSINESS_TEMPLATE_CODES: readonly BusinessTemplateCode[] = [
  'EDURA_MARKETING_V1',
  'EDURA_SALE_V1',
  'EDURA_JLPT_MARKETING_V1',
  'EDURA_JLPT_SALE_V1',
] as const;

export function isBusinessTemplateCode(value: unknown): value is BusinessTemplateCode {
  return typeof value === 'string' && (BUSINESS_TEMPLATE_CODES as readonly string[]).includes(value);
}

export interface StoredSheetSourceConfig {
  templateCode: BusinessTemplateCode;
  name: string;
  spreadsheetUrl: string;
  spreadsheetId: string;
  syncIntervalMinutes: number;
  minDateCutoff?: string | null;
  organizationId?: string | null;
  enabled: boolean;
  lastSyncedAt?: string | null;
  lastStatus?: 'idle' | 'ok' | 'error';
  lastMessage?: string | null;
}

export interface StoredGoogleServiceAccountSecret {
  type: 'service_account';
  project_id: string;
  private_key_id?: string;
  private_key: string;
  client_email: string;
  client_id?: string;
  token_uri: string;
}

interface EncryptedVaultRecord {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
}

interface GoogleSheetsVaultState {
  serviceAccount?: StoredGoogleServiceAccountSecret | null;
  sources: StoredSheetSourceConfig[];
  updatedAt: string;
}

export interface GoogleSheetsConfigSummary {
  hasServiceAccount: boolean;
  clientEmail: string | null;
  projectId: string | null;
  sources: StoredSheetSourceConfig[];
  updatedAt: string | null;
}

const VAULT_DIR = join(process.cwd(), '.marcom-vault');
const VAULT_FILE = join(VAULT_DIR, 'google-sheets-config.enc.json');

function deriveVaultKey(): Buffer {
  const seed =
    process.env.ADPORT_CLOUD_ENCRYPTION_KEY?.trim() ||
    process.env.MARCOM_REPORTING_TOKEN?.trim() ||
    'marcom-os-local-single-user-vault-key';
  return createHash('sha256').update(`v6-gsheets:${seed}`).digest();
}

function readVaultState(): GoogleSheetsVaultState {
  if (!existsSync(VAULT_FILE)) {
    return { serviceAccount: null, sources: [], updatedAt: new Date().toISOString() };
  }
  const raw = JSON.parse(readFileSync(VAULT_FILE, 'utf8')) as EncryptedVaultRecord;
  const decipher = createDecipheriv('aes-256-gcm', deriveVaultKey(), Buffer.from(raw.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(raw.tag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(raw.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext) as GoogleSheetsVaultState;
}

function writeVaultState(state: GoogleSheetsVaultState): void {
  if (!existsSync(VAULT_DIR)) mkdirSync(VAULT_DIR, { recursive: true });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveVaultKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(state), 'utf8'),
    cipher.final(),
  ]);
  const record: EncryptedVaultRecord = {
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
  writeFileSync(VAULT_FILE, JSON.stringify(record, null, 2), { mode: 0o600 });
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/);
  if (match?.[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{25,}$/.test(trimmed)) return trimmed;
  return null;
}

export function getGoogleSheetsConfigSummary(): GoogleSheetsConfigSummary {
  const state = readVaultState();
  return {
    hasServiceAccount: Boolean(state.serviceAccount?.client_email && state.serviceAccount?.private_key),
    clientEmail: state.serviceAccount?.client_email ?? null,
    projectId: state.serviceAccount?.project_id ?? null,
    sources: state.sources ?? [],
    updatedAt: state.updatedAt ?? null,
  };
}

export function saveGoogleServiceAccountJson(rawJson: string): GoogleSheetsConfigSummary {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new Error('Invalid JSON format. Please paste the full Google Service Account JSON key file.');
  }
  if (parsed.type !== 'service_account') {
    throw new Error('JSON must have "type": "service_account".');
  }
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.replace(/\\n/g, '\n').trim() : '';
  const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const tokenUri = typeof parsed.token_uri === 'string' && parsed.token_uri.trim()
    ? parsed.token_uri.trim()
    : 'https://oauth2.googleapis.com/token';

  if (!clientEmail || !clientEmail.includes('@')) {
    throw new Error('Service Account JSON is missing a valid "client_email".');
  }
  if (!privateKey.includes('BEGIN PRIVATE KEY') && !privateKey.includes('BEGIN RSA PRIVATE KEY')) {
    throw new Error('Service Account JSON is missing a valid PEM "private_key".');
  }

  const state = readVaultState();
  state.serviceAccount = {
    type: 'service_account',
    project_id: projectId || 'google-sheets-project',
    private_key_id: typeof parsed.private_key_id === 'string' ? parsed.private_key_id : undefined,
    private_key: privateKey,
    client_email: clientEmail,
    client_id: typeof parsed.client_id === 'string' ? parsed.client_id : undefined,
    token_uri: tokenUri,
  };
  state.updatedAt = new Date().toISOString();
  writeVaultState(state);
  return getGoogleSheetsConfigSummary();
}

export function clearGoogleServiceAccount(): GoogleSheetsConfigSummary {
  const state = readVaultState();
  state.serviceAccount = null;
  state.updatedAt = new Date().toISOString();
  writeVaultState(state);
  return getGoogleSheetsConfigSummary();
}

export function upsertSheetSourceConfig(input: {
  templateCode: BusinessTemplateCode;
  name?: string;
  spreadsheetUrl: string;
  syncIntervalMinutes?: number;
  minDateCutoff?: string | null;
  organizationId?: string | null;
  enabled?: boolean;
}): GoogleSheetsConfigSummary {
  const spreadsheetId = extractSpreadsheetId(input.spreadsheetUrl);
  if (!spreadsheetId) {
    throw new Error('Invalid Google Sheets URL. Paste a URL like https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit');
  }
  const state = readVaultState();
  const existing = state.sources.find((s) => s.templateCode === input.templateCode);
  const next: StoredSheetSourceConfig = {
    templateCode: input.templateCode,
    name: input.name?.trim() || DEFAULT_TEMPLATE_NAMES[input.templateCode],
    spreadsheetUrl: input.spreadsheetUrl.trim(),
    spreadsheetId,
    syncIntervalMinutes: Math.max(1, Math.min(60, input.syncIntervalMinutes ?? existing?.syncIntervalMinutes ?? 5)),
    minDateCutoff: input.minDateCutoff !== undefined ? input.minDateCutoff : (existing?.minDateCutoff ?? null),
    organizationId: input.organizationId ?? existing?.organizationId ?? null,
    enabled: input.enabled ?? true,
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    lastStatus: existing?.lastStatus ?? 'idle',
    lastMessage: existing?.lastMessage ?? null,
  };
  state.sources = [
    ...state.sources.filter((s) => s.templateCode !== input.templateCode),
    next,
  ];
  state.updatedAt = new Date().toISOString();
  writeVaultState(state);
  return getGoogleSheetsConfigSummary();
}

export function updateSheetSourceSyncStatus(
  templateCode: BusinessTemplateCode,
  status: 'ok' | 'error',
  message: string,
): void {
  const state = readVaultState();
  const target = state.sources.find((s) => s.templateCode === templateCode);
  if (!target) return;
  target.lastSyncedAt = new Date().toISOString();
  target.lastStatus = status;
  target.lastMessage = message.slice(0, 300);
  state.updatedAt = new Date().toISOString();
  writeVaultState(state);
}

function base64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Mint a short-lived read-only Google OAuth2 access token from the encrypted Service Account JSON (zero external packages). */
export async function mintGoogleSheetsAccessToken(): Promise<string> {
  const state = readVaultState();
  const sa = state.serviceAccount;
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error('Google Service Account JSON is not configured yet. Paste your Service Account JSON in Data Sources first.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3500,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64Url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const resp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
    cache: 'no-store',
  });
  const body = (await resp.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string };
  if (!resp.ok || !body.access_token) {
    throw new Error(body.error_description || body.error || `Google OAuth token exchange failed (HTTP ${resp.status}).`);
  }
  return body.access_token;
}

const DEFAULT_TEMPLATE_NAMES: Record<BusinessTemplateCode, string> = {
  EDURA_MARKETING_V1: 'EDURA Marketing Kaiwa (BC MKT TT)',
  EDURA_SALE_V1: 'EDURA Sale Kaiwa (BÁO CÁO SALE - MKT)',
  EDURA_JLPT_MARKETING_V1: 'EDURA Marketing JLPT (BC MKT JLPT 2021)',
  EDURA_JLPT_SALE_V1: 'EDURA Sale JLPT (Sales_MKT_HỌP 2026)',
};

const TEMPLATE_RANGES: Record<BusinessTemplateCode, string[]> = {
  EDURA_MARKETING_V1: [
    "'C3 K'!A1:Z",
    "'C2B'!A1:O",
    "'L8'!A1:S",
    "'L8_JLPT'!A1:AB",
    "'Data dưới 3 tháng'!A1:AA",
    "'Tên ads'!A1:B",
  ],
  EDURA_SALE_V1: [
    "'Total'!A1:AH",
    "'C3'!A1:B",
    "'Tên sale'!A1:B",
    "'L4'!A1:C",
    "'L8new'!A1:E",
  ],
  EDURA_JLPT_MARKETING_V1: [
    "'C3 J'!A1:AE",
    "'C2B'!A1:N",
    "'L8'!A1:AB",
    "'L6'!A1:W",
  ],
  EDURA_JLPT_SALE_V1: [
    "'Tổng JLPT'!A1:AC",
    "'JLPT.TamTTT'!B1:C",
    "'JLPT.AnhNM'!B1:C",
    "'JLPT.Phuongnt'!B1:C",
    "'JLPT.TrinhNH'!B1:C",
    "'JLPT.DuyenLT'!B1:C",
    "'JLPT.Thompt'!B1:C",
    "'JLPT.QuânNV'!B1:C",
    "'JLPT.TrangNL'!B1:C",
    "'JLPT.KhanhKT2'!B1:C",
  ],
};

/** Fetches metadata + batched raw sheet values via Google Sheets API v4 with 429 retry/backoff. */
export async function fetchLiveGoogleSheetTemplate(
  templateCode: BusinessTemplateCode,
  spreadsheetUrlOrId?: string,
): Promise<{
  spreadsheetId: string;
  spreadsheetTitle: string;
  detectedSheets: string[];
  sheetsData: Record<string, string[][]>;
}> {
  const state = readVaultState();
  const src = state.sources.find((s) => s.templateCode === templateCode);
  const spreadsheetId = spreadsheetUrlOrId
    ? extractSpreadsheetId(spreadsheetUrlOrId)
    : src?.spreadsheetId ?? null;
  if (!spreadsheetId) {
    throw new Error(`No Google Sheets URL configured for ${templateCode}.`);
  }

  const token = await mintGoogleSheetsAccessToken();

  // 1. Fetch spreadsheet metadata to discover existing sheet titles
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties.title`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
  );
  const metaJson = (await metaRes.json().catch(() => ({}))) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
    error?: { message?: string };
  };
  if (!metaRes.ok) {
    throw new Error(
      metaJson.error?.message ||
        `Cannot read spreadsheet (HTTP ${metaRes.status}). Make sure you shared it as Viewer with ${state.serviceAccount?.client_email ?? 'the Service Account'}.`,
    );
  }
  const detectedSheets = (metaJson.sheets ?? [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));
  const detectedSet = new Set(detectedSheets);

  const wantedRanges = TEMPLATE_RANGES[templateCode].filter((rng) => {
    const titleMatch = rng.match(/^'([^']+)'!/);
    return titleMatch?.[1] ? detectedSet.has(titleMatch[1]) : true;
  });

  const sheetsData: Record<string, string[][]> = {};
  for (const rng of wantedRanges) {
    const sheetName = rng.match(/^'([^']+)'!/)?.[1] ?? rng;
    let attempt = 0;
    while (attempt < 4) {
      attempt += 1;
      const valUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(rng)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`;
      const valRes = await fetch(valUrl, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (valRes.status === 429 || valRes.status === 503) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
        continue;
      }
      if (!valRes.ok) break;
      const valJson = (await valRes.json().catch(() => ({}))) as { values?: unknown[][] };
      sheetsData[sheetName] = (valJson.values ?? []).map((row) =>
        row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))),
      );
      break;
    }
  }

  return {
    spreadsheetId,
    spreadsheetTitle: metaJson.properties?.title ?? templateCode,
    detectedSheets,
    sheetsData,
  };
}
