import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type AiProviderKind =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'openai_compatible';

export type AiTaskSlot =
  | 'fastCopilot'
  | 'deepAnalysis'
  | 'optimization'
  | 'creativeAnalysis'
  | 'dailyBriefing';

export interface AiCapabilityCheck {
  checkedAt: string;
  authOk: boolean;
  completionOk: boolean;
  toolCallingOk: boolean;
  streamingSupported: boolean;
  structuredOutputSupported: boolean;
  multimodalSupported: boolean;
  agentCapable: boolean;
  latencyMs: number;
  errorCategory?: string | null;
  errorMessage?: string | null;
  remediation?: string | null;
}

export interface StoredAiProfile {
  id: string;
  displayName: string;
  provider: AiProviderKind;
  authSource: 'owner_vault' | 'env_activated';
  envVarName?: string | null;
  apiKey?: string | null;
  baseUrl: string;
  modelId: string;
  timeoutMs: number;
  maxOutputTokens: number;
  enabled: boolean;
  lastVerification?: AiCapabilityCheck | null;
  updatedAt: string;
}

export interface PublicAiProfileSummary {
  id: string;
  displayName: string;
  provider: AiProviderKind;
  authSource: 'owner_vault' | 'env_activated';
  envVarName: string | null;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  baseUrl: string;
  modelId: string;
  timeoutMs: number;
  maxOutputTokens: number;
  enabled: boolean;
  lastVerification: AiCapabilityCheck | null;
  updatedAt: string;
}

export interface AiTaskRouting {
  fastCopilot: string | null;
  deepAnalysis: string | null;
  optimization: string | null;
  creativeAnalysis: string | null;
  dailyBriefing: string | null;
  approvedFallbackProfileId: string | null;
}

interface AiProviderVaultState {
  version: 1;
  profiles: StoredAiProfile[];
  routing: AiTaskRouting;
  dailyBriefingEnabled: boolean;
  dailyBriefingHourUtc: number;
  defaultLocale: 'vi' | 'en';
  updatedAt: string;
}

interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

const VAULT_DIR = join(process.cwd(), '.marcom-vault');
const VAULT_FILE = join(VAULT_DIR, 'ai-providers.enc.json');

export const AI_PROVIDER_DEFAULTS: Record<AiProviderKind, {
  label: string;
  defaultBaseUrl: string;
  suggestedModels: Array<{ id: string; label: string; inputPer1MUsd: number; outputPer1MUsd: number; multimodal?: boolean }>;
  requiresApiKey: boolean;
  notes: string;
}> = {
  openai: {
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    suggestedModels: [
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini (Nhanh · Chi phí thấp)', inputPer1MUsd: 0.15, outputPer1MUsd: 0.60, multimodal: true },
      { id: 'gpt-4o', label: 'GPT-4o (Phân tích chuyên sâu)', inputPer1MUsd: 2.50, outputPer1MUsd: 10.00, multimodal: true },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Cân bằng)', inputPer1MUsd: 0.40, outputPer1MUsd: 1.60, multimodal: true },
      { id: 'gpt-4.1', label: 'GPT-4.1 (Lập luận phức tạp)', inputPer1MUsd: 2.00, outputPer1MUsd: 8.00, multimodal: true },
    ],
    requiresApiKey: true,
    notes: 'Hỗ trợ đầy đủ Function Calling, Structured Output và phân tích ảnh/creative.',
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    suggestedModels: [
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku (Nhanh)', inputPer1MUsd: 0.80, outputPer1MUsd: 4.00, multimodal: true },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet (Phân tích sâu)', inputPer1MUsd: 3.00, outputPer1MUsd: 15.00, multimodal: true },
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', inputPer1MUsd: 3.00, outputPer1MUsd: 15.00, multimodal: true },
    ],
    requiresApiKey: true,
    notes: 'Sử dụng Anthropic Messages API gốc với native tool_use.',
  },
  gemini: {
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    suggestedModels: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Nhanh · Đa phương thức)', inputPer1MUsd: 0.15, outputPer1MUsd: 0.60, multimodal: true },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Lập luận sâu)', inputPer1MUsd: 1.25, outputPer1MUsd: 10.00, multimodal: true },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', inputPer1MUsd: 0.10, outputPer1MUsd: 0.40, multimodal: true },
    ],
    requiresApiKey: true,
    notes: 'Sử dụng Google Generative Language API gốc với native functionDeclarations.',
  },
  openrouter: {
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    suggestedModels: [
      { id: 'openai/gpt-4o-mini', label: 'OpenAI GPT-4o Mini (qua OpenRouter)', inputPer1MUsd: 0.15, outputPer1MUsd: 0.60, multimodal: true },
      { id: 'anthropic/claude-3.7-sonnet', label: 'Claude 3.7 Sonnet (qua OpenRouter)', inputPer1MUsd: 3.00, outputPer1MUsd: 15.00, multimodal: true },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (qua OpenRouter)', inputPer1MUsd: 0.15, outputPer1MUsd: 0.60, multimodal: true },
    ],
    requiresApiKey: true,
    notes: 'Truy cập nhiều model qua một khóa OpenRouter (tương thích OpenAI Chat Completions).',
  },
  openai_compatible: {
    label: 'OpenAI-Compatible / Local AI (Ollama, vLLM, LiteLLM)',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    suggestedModels: [
      { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B (Local Ollama)', inputPer1MUsd: 0, outputPer1MUsd: 0, multimodal: false },
      { id: 'llama3.1:8b', label: 'Llama 3.1 8B (Local Ollama)', inputPer1MUsd: 0, outputPer1MUsd: 0, multimodal: false },
    ],
    requiresApiKey: false,
    notes: 'Dùng cho endpoint tương thích OpenAI hoặc mô hình chạy cục bộ (localhost/127.0.0.1).',
  },
};

function deriveKey(): Buffer {
  const seed =
    process.env.MARCOM_VAULT_SECRET?.trim() ||
    process.env.MARCOM_REPORTING_TOKEN?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    'marcom-os-local-internal-ai-vault-key';
  return scryptSync(seed, 'marcom-os-ai-provider-hub-v8', 32);
}

function emptyState(): AiProviderVaultState {
  return {
    version: 1,
    profiles: [],
    routing: {
      fastCopilot: null,
      deepAnalysis: null,
      optimization: null,
      creativeAnalysis: null,
      dailyBriefing: null,
      approvedFallbackProfileId: null,
    },
    dailyBriefingEnabled: true,
    dailyBriefingHourUtc: 1,
    defaultLocale: 'vi',
    updatedAt: new Date().toISOString(),
  };
}

function readVault(): AiProviderVaultState {
  if (!existsSync(VAULT_FILE)) return emptyState();
  try {
    const raw = JSON.parse(readFileSync(VAULT_FILE, 'utf8')) as EncryptedEnvelope;
    if (!raw?.iv || !raw?.tag || !raw?.ciphertext) return emptyState();
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(raw.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(raw.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(raw.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(plain) as Partial<AiProviderVaultState>;
    const base = emptyState();
    return {
      ...base,
      ...parsed,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      routing: { ...base.routing, ...(parsed.routing ?? {}) },
    };
  } catch {
    return emptyState();
  }
}

function writeVault(state: AiProviderVaultState): void {
  if (!existsSync(VAULT_DIR)) mkdirSync(VAULT_DIR, { recursive: true });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()]);
  const env: EncryptedEnvelope = {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
  writeFileSync(VAULT_FILE, JSON.stringify(env, null, 2), 'utf8');
}

export function validateAiBaseUrl(provider: AiProviderKind, rawUrl: string): string {
  const trimmed = (rawUrl || AI_PROVIDER_DEFAULTS[provider].defaultBaseUrl).trim().replace(/\/+$/, '');
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    throw new Error('Base URL không hợp lệ. Vui lòng nhập URL đầy đủ (https://... hoặc http://127.0.0.1:...).');
  }
  const host = u.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  // Block cloud metadata / SSRF link-local targets
  if (host === '169.254.169.254' || host.startsWith('169.254.') || host === '0.0.0.0') {
    throw new Error('Base URL bị chặn vì thuộc dải địa chỉ nội bộ nhạy cảm (link-local/metadata).');
  }
  if (u.protocol !== 'https:' && !(provider === 'openai_compatible' && u.protocol === 'http:' && isLoopback)) {
    throw new Error('Chỉ cho phép HTTPS cho nhà cung cấp đám mây (hoặc HTTP localhost/127.0.0.1 cho Local AI).');
  }
  // Prevent credential forwarding to wrong domains on fixed native providers
  if (provider === 'openai' && host !== 'api.openai.com') {
    throw new Error('Provider OpenAI gốc chỉ cho phép host api.openai.com. Dùng "OpenAI-Compatible" cho endpoint tùy chỉnh.');
  }
  if (provider === 'anthropic' && host !== 'api.anthropic.com') {
    throw new Error('Provider Anthropic gốc chỉ cho phép host api.anthropic.com.');
  }
  if (provider === 'gemini' && host !== 'generativelanguage.googleapis.com') {
    throw new Error('Provider Google Gemini gốc chỉ cho phép host generativelanguage.googleapis.com.');
  }
  if (provider === 'openrouter' && host !== 'openrouter.ai') {
    throw new Error('Provider OpenRouter chỉ cho phép host openrouter.ai.');
  }
  return trimmed;
}

function maskKeyHint(key: string | null | undefined): string | null {
  if (!key) return null;
  const s = key.trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function toPublicSummary(p: StoredAiProfile): PublicAiProfileSummary {
  const effectiveKey = p.authSource === 'env_activated' && p.envVarName
    ? process.env[p.envVarName]?.trim() || null
    : p.apiKey ?? null;
  return {
    id: p.id,
    displayName: p.displayName,
    provider: p.provider,
    authSource: p.authSource,
    envVarName: p.envVarName ?? null,
    hasApiKey: Boolean(effectiveKey),
    apiKeyHint: p.authSource === 'env_activated' ? `ENV:${p.envVarName}` : maskKeyHint(p.apiKey),
    baseUrl: p.baseUrl,
    modelId: p.modelId,
    timeoutMs: p.timeoutMs,
    maxOutputTokens: p.maxOutputTokens,
    enabled: p.enabled,
    lastVerification: p.lastVerification ?? null,
    updatedAt: p.updatedAt,
  };
}

export function listEnvCredentialCandidates(): Array<{
  provider: AiProviderKind;
  envVarName: string;
  available: boolean;
  alreadyActivated: boolean;
}> {
  const state = readVault();
  const candidates: Array<{ provider: AiProviderKind; envVarName: string }> = [
    { provider: 'openai', envVarName: 'OPENAI_API_KEY' },
    { provider: 'anthropic', envVarName: 'ANTHROPIC_API_KEY' },
    { provider: 'gemini', envVarName: 'GEMINI_API_KEY' },
    { provider: 'openrouter', envVarName: 'OPENROUTER_API_KEY' },
  ];
  return candidates.map((c) => ({
    ...c,
    available: Boolean(process.env[c.envVarName]?.trim()),
    alreadyActivated: state.profiles.some(
      (p) => p.authSource === 'env_activated' && p.envVarName === c.envVarName && p.enabled,
    ),
  }));
}

export function getAiHubSummary() {
  const state = readVault();
  const profiles = state.profiles.map(toPublicSummary);
  const enabledCount = profiles.filter((p) => p.enabled && (p.hasApiKey || p.provider === 'openai_compatible')).length;
  return {
    configured: enabledCount > 0,
    enabledProfileCount: enabledCount,
    profiles,
    routing: state.routing,
    dailyBriefingEnabled: state.dailyBriefingEnabled,
    dailyBriefingHourUtc: state.dailyBriefingHourUtc,
    defaultLocale: state.defaultLocale,
    envCandidates: listEnvCredentialCandidates(),
    providerCatalog: AI_PROVIDER_DEFAULTS,
    updatedAt: state.updatedAt,
  };
}

export function upsertAiProfile(input: {
  id?: string | null;
  displayName: string;
  provider: AiProviderKind;
  authSource?: 'owner_vault' | 'env_activated';
  envVarName?: string | null;
  apiKey?: string | null;
  baseUrl?: string | null;
  modelId: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
  enabled?: boolean;
}) {
  if (!(input.provider in AI_PROVIDER_DEFAULTS)) {
    throw new Error(`Nhà cung cấp AI không hỗ trợ: ${input.provider}`);
  }
  const state = readVault();
  const existing = input.id ? state.profiles.find((p) => p.id === input.id) : undefined;
  const authSource = input.authSource ?? existing?.authSource ?? 'owner_vault';
  const baseUrl = validateAiBaseUrl(input.provider, input.baseUrl || existing?.baseUrl || AI_PROVIDER_DEFAULTS[input.provider].defaultBaseUrl);
  const modelId = (input.modelId || '').trim();
  if (!modelId) throw new Error('Vui lòng nhập hoặc chọn Model ID.');

  let apiKey: string | null = existing?.apiKey ?? null;
  let envVarName: string | null = existing?.envVarName ?? null;
  if (authSource === 'env_activated') {
    const allowedEnv = new Set(['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY']);
    const chosen = (input.envVarName || '').trim();
    if (!allowedEnv.has(chosen) || !process.env[chosen]?.trim()) {
      throw new Error('Biến môi trường được chọn không tồn tại hoặc chưa có khóa trên máy chủ.');
    }
    envVarName = chosen;
    apiKey = null;
  } else {
    envVarName = null;
    if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
      apiKey = input.apiKey.trim();
    }
    if (AI_PROVIDER_DEFAULTS[input.provider].requiresApiKey && !apiKey) {
      throw new Error(`Vui lòng nhập API Key cho ${AI_PROVIDER_DEFAULTS[input.provider].label}.`);
    }
  }

  const profile: StoredAiProfile = {
    id: existing?.id ?? randomUUID(),
    displayName: (input.displayName || '').trim() || `${AI_PROVIDER_DEFAULTS[input.provider].label} (${modelId})`,
    provider: input.provider,
    authSource,
    envVarName,
    apiKey,
    baseUrl,
    modelId,
    timeoutMs: Math.max(5000, Math.min(180000, Number(input.timeoutMs ?? existing?.timeoutMs ?? 60000))),
    maxOutputTokens: Math.max(256, Math.min(16384, Number(input.maxOutputTokens ?? existing?.maxOutputTokens ?? 4096))),
    enabled: input.enabled ?? existing?.enabled ?? true,
    lastVerification: existing?.lastVerification ?? null,
    updatedAt: new Date().toISOString(),
  };

  state.profiles = [...state.profiles.filter((p) => p.id !== profile.id), profile];

  // Auto-assign newly added enabled profile to empty task slots if owner has no active route yet
  if (profile.enabled) {
    if (!state.routing.fastCopilot) state.routing.fastCopilot = profile.id;
    if (!state.routing.deepAnalysis) state.routing.deepAnalysis = profile.id;
    if (!state.routing.optimization) state.routing.optimization = profile.id;
    if (!state.routing.creativeAnalysis) state.routing.creativeAnalysis = profile.id;
  }
  state.updatedAt = new Date().toISOString();
  writeVault(state);
  return { profile: toPublicSummary(profile), hub: getAiHubSummary() };
}

export function deleteAiProfile(profileId: string) {
  const state = readVault();
  state.profiles = state.profiles.filter((p) => p.id !== profileId);
  for (const k of ['fastCopilot', 'deepAnalysis', 'optimization', 'creativeAnalysis', 'dailyBriefing', 'approvedFallbackProfileId'] as const) {
    if (state.routing[k] === profileId) {
      state.routing[k] = null;
    }
  }
  state.updatedAt = new Date().toISOString();
  writeVault(state);
  return getAiHubSummary();
}

export function updateAiRoutingAndPreferences(input: {
  routing?: Partial<AiTaskRouting>;
  dailyBriefingEnabled?: boolean;
  dailyBriefingHourUtc?: number;
  defaultLocale?: 'vi' | 'en';
}) {
  const state = readVault();
  const validIds = new Set(state.profiles.map((p) => p.id));
  if (input.routing) {
    for (const k of ['fastCopilot', 'deepAnalysis', 'optimization', 'creativeAnalysis', 'dailyBriefing', 'approvedFallbackProfileId'] as const) {
      if (k in input.routing) {
        const val = input.routing[k];
        state.routing[k] = val && validIds.has(val) ? val : null;
      }
    }
  }
  if (typeof input.dailyBriefingEnabled === 'boolean') state.dailyBriefingEnabled = input.dailyBriefingEnabled;
  if (typeof input.dailyBriefingHourUtc === 'number') state.dailyBriefingHourUtc = Math.max(0, Math.min(23, input.dailyBriefingHourUtc));
  if (input.defaultLocale === 'vi' || input.defaultLocale === 'en') state.defaultLocale = input.defaultLocale;
  state.updatedAt = new Date().toISOString();
  writeVault(state);
  return getAiHubSummary();
}

export interface ResolvedAiRuntimeProfile {
  id: string;
  displayName: string;
  provider: AiProviderKind;
  apiKey: string | null;
  baseUrl: string;
  modelId: string;
  timeoutMs: number;
  maxOutputTokens: number;
}

export function resolveAiRuntimeForTask(
  task: AiTaskSlot,
  overrideProfileId?: string | null,
): {
  primary: ResolvedAiRuntimeProfile | null;
  fallback: ResolvedAiRuntimeProfile | null;
} {
  const state = readVault();
  const hydrate = (profileId: string | null | undefined): ResolvedAiRuntimeProfile | null => {
    if (!profileId) return null;
    const p = state.profiles.find((x) => x.id === profileId && x.enabled);
    if (!p) return null;
    const apiKey = p.authSource === 'env_activated' && p.envVarName
      ? process.env[p.envVarName]?.trim() || null
      : p.apiKey?.trim() || null;
    if (AI_PROVIDER_DEFAULTS[p.provider].requiresApiKey && !apiKey) return null;
    return {
      id: p.id,
      displayName: p.displayName,
      provider: p.provider,
      apiKey,
      baseUrl: p.baseUrl,
      modelId: p.modelId,
      timeoutMs: p.timeoutMs,
      maxOutputTokens: p.maxOutputTokens,
    };
  };

  let primary = hydrate(overrideProfileId) ?? hydrate(state.routing[task]);
  if (!primary) {
    // Only fall back to another OWNER-ENABLED profile in vault — NEVER implicitly read process.env!
    const firstEnabled = state.profiles.find((p) => p.enabled);
    primary = hydrate(firstEnabled?.id);
  }
  const fallback = state.routing.approvedFallbackProfileId && state.routing.approvedFallbackProfileId !== primary?.id
    ? hydrate(state.routing.approvedFallbackProfileId)
    : null;
  return { primary, fallback };
}

export function estimateProviderCostUsd(provider: AiProviderKind, modelId: string, promptTokens: number, completionTokens: number): number | null {
  const list = AI_PROVIDER_DEFAULTS[provider]?.suggestedModels ?? [];
  const exact = list.find((m) => m.id === modelId) ?? list.find((m) => modelId.includes(m.id));
  if (!exact) return null;
  const usd = (promptTokens / 1_000_000) * exact.inputPer1MUsd + (completionTokens / 1_000_000) * exact.outputPer1MUsd;
  return Number(usd.toFixed(6));
}

export interface UnifiedChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; argumentsJson: string }>;
}

export interface UnifiedToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface UnifiedLlmTurnResult {
  text: string;
  toolCalls: Array<{ id: string; name: string; argumentsJson: string }>;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  stopReason?: string | null;
}

function stripReasoningTags(raw: string): string {
  // Remove leaked <think>...</think> or <thinking>...</thinking> blocks from reasoning models
  return raw
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '')
    .replace(/^\s*<(?:think|thinking|reasoning)>[\s\S]*$/gi, '')
    .trim();
}

/** Unified native adapter call across OpenAI, Anthropic, Google Gemini, OpenRouter, and OpenAI-Compatible endpoints. */
export async function invokeUnifiedProviderChat(
  profile: ResolvedAiRuntimeProfile,
  messages: UnifiedChatMessage[],
  tools: UnifiedToolDef[],
  options?: { minOutputTokens?: number },
): Promise<UnifiedLlmTurnResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(profile.timeoutMs, 60000));
  const effectiveMaxTokens = Math.min(
    16384,
    Math.max(profile.maxOutputTokens, options?.minOutputTokens ?? 0),
  );

  try {
    if (profile.provider === 'anthropic') {
      const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const anthMessages: Array<Record<string, unknown>> = [];
      for (const m of messages) {
        if (m.role === 'system') continue;
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          const blocks: Array<Record<string, unknown>> = [];
          if (m.content && m.content.trim()) blocks.push({ type: 'text', text: m.content });
          for (const tc of m.toolCalls) {
            let parsedArgs: Record<string, unknown> = {};
            try { parsedArgs = JSON.parse(tc.argumentsJson || '{}'); } catch {}
            blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: parsedArgs });
          }
          anthMessages.push({ role: 'assistant', content: blocks });
        } else if (m.role === 'tool') {
          const toolResultBlock = {
            type: 'tool_result',
            tool_use_id: m.toolCallId,
            content: m.content,
          };
          const prev = anthMessages[anthMessages.length - 1];
          // Anthropic Messages API strictly requires all tool_result blocks from a parallel tool turn
          // to be batched inside ONE user message (never consecutive user messages).
          if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
            (prev.content as Array<Record<string, unknown>>).push(toolResultBlock);
          } else {
            anthMessages.push({ role: 'user', content: [toolResultBlock] });
          }
        } else {
          const prev = anthMessages[anthMessages.length - 1];
          if (prev && prev.role === m.role && Array.isArray(prev.content)) {
            (prev.content as Array<Record<string, unknown>>).push({ type: 'text', text: m.content });
          } else if (prev && prev.role === m.role && typeof prev.content === 'string') {
            prev.content = `${prev.content}\n\n${m.content}`;
          } else {
            anthMessages.push({ role: m.role, content: m.content });
          }
        }
      }
      const res = await fetch(`${profile.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': profile.apiKey ?? '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: profile.modelId,
          max_tokens: effectiveMaxTokens,
          system: systemText || undefined,
          messages: anthMessages,
          tools: tools.length > 0
            ? tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
            : undefined,
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
        stop_reason?: string | null;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string; type?: string };
      };
      if (!res.ok) {
        throw new Error(`Anthropic HTTP ${res.status}: ${body.error?.message || res.statusText}`);
      }
      const texts: string[] = [];
      const tcalls: Array<{ id: string; name: string; argumentsJson: string }> = [];
      for (const blk of body.content ?? []) {
        // Strictly ignore 'thinking' / 'redacted_thinking' blocks — only extract final 'text' and 'tool_use'.
        if (blk.type === 'text' && blk.text) texts.push(blk.text);
        if (blk.type === 'tool_use' && blk.id && blk.name) {
          tcalls.push({ id: blk.id, name: blk.name, argumentsJson: JSON.stringify(blk.input ?? {}) });
        }
      }
      const pt = body.usage?.input_tokens ?? 0;
      const ct = body.usage?.output_tokens ?? 0;
      return {
        text: stripReasoningTags(texts.join('\n')),
        toolCalls: tcalls,
        promptTokens: pt,
        completionTokens: ct,
        totalTokens: pt + ct,
        stopReason: body.stop_reason ?? null,
      };
    }

    if (profile.provider === 'gemini') {
      const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const contents: Array<Record<string, unknown>> = [];
      for (const m of messages) {
        if (m.role === 'system') continue;
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          const parts: Array<Record<string, unknown>> = [];
          if (m.content && m.content.trim()) parts.push({ text: m.content });
          for (const tc of m.toolCalls) {
            let parsedArgs: Record<string, unknown> = {};
            try { parsedArgs = JSON.parse(tc.argumentsJson || '{}'); } catch {}
            parts.push({ functionCall: { name: tc.name, args: parsedArgs } });
          }
          contents.push({ role: 'model', parts });
        } else if (m.role === 'tool') {
          let parsedResp: unknown = { result: m.content };
          try { parsedResp = JSON.parse(m.content); } catch {}
          const fnRespPart = { functionResponse: { name: m.toolName || 'tool', response: { content: parsedResp } } };
          const prev = contents[contents.length - 1];
          if (prev && prev.role === 'user' && Array.isArray(prev.parts)) {
            (prev.parts as Array<Record<string, unknown>>).push(fnRespPart);
          } else {
            contents.push({ role: 'user', parts: [fnRespPart] });
          }
        } else {
          const role = m.role === 'assistant' ? 'model' : 'user';
          const prev = contents[contents.length - 1];
          if (prev && prev.role === role && Array.isArray(prev.parts)) {
            (prev.parts as Array<Record<string, unknown>>).push({ text: m.content });
          } else {
            contents.push({ role, parts: [{ text: m.content }] });
          }
        }
      }
      const url = `${profile.baseUrl}/models/${encodeURIComponent(profile.modelId)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': profile.apiKey ?? '',
        },
        body: JSON.stringify({
          systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
          contents,
          tools: tools.length > 0
            ? [{
                functionDeclarations: tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  parameters: t.parameters,
                })),
              }]
            : undefined,
          generationConfig: {
            maxOutputTokens: effectiveMaxTokens,
            temperature: 0.2,
          },
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        candidates?: Array<{
          finishReason?: string | null;
          content?: { parts?: Array<{ text?: string; thought?: boolean; functionCall?: { name: string; args?: unknown } }> };
        }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
        error?: { message?: string; status?: string };
      };
      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}: ${body.error?.message || res.statusText}`);
      }
      const parts = body.candidates?.[0]?.content?.parts ?? [];
      const texts: string[] = [];
      const tcalls: Array<{ id: string; name: string; argumentsJson: string }> = [];
      parts.forEach((p, idx) => {
        // Strictly exclude Gemini 2.5 internal thinking parts (thought: true)
        if (p.text && !p.thought) texts.push(p.text);
        if (p.functionCall?.name) {
          tcalls.push({
            id: `gem_tc_${Date.now()}_${idx}`,
            name: p.functionCall.name,
            argumentsJson: JSON.stringify(p.functionCall.args ?? {}),
          });
        }
      });
      const pt = body.usageMetadata?.promptTokenCount ?? 0;
      const ct = body.usageMetadata?.candidatesTokenCount ?? 0;
      return {
        text: stripReasoningTags(texts.join('\n')),
        toolCalls: tcalls,
        promptTokens: pt,
        completionTokens: ct,
        totalTokens: body.usageMetadata?.totalTokenCount ?? pt + ct,
        stopReason: body.candidates?.[0]?.finishReason ?? null,
      };
    }

    // OpenAI, OpenRouter, and OpenAI-Compatible endpoints
    const oaiMessages = messages.map((m) => {
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.argumentsJson },
          })),
        };
      }
      if (m.role === 'tool') {
        return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
      }
      return { role: m.role, content: m.content };
    });

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (profile.apiKey) headers.Authorization = `Bearer ${profile.apiKey}`;
    if (profile.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'http://localhost:3110';
      headers['X-Title'] = 'MarCom OS';
    }

    const res = await fetch(`${profile.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: profile.modelId,
        temperature: 0.2,
        max_tokens: effectiveMaxTokens,
        messages: oaiMessages,
        ...(tools.length > 0
          ? {
              tools: tools.map((t) => ({
                type: 'function',
                function: { name: t.name, description: t.description, parameters: t.parameters },
              })),
              tool_choice: 'auto',
            }
          : {}),
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(`${AI_PROVIDER_DEFAULTS[profile.provider].label} HTTP ${res.status}: ${body.error?.message || res.statusText}`);
    }
    const msg = body.choices?.[0]?.message;
    const tcalls = (msg?.tool_calls ?? []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      argumentsJson: tc.function.arguments || '{}',
    }));
    const pt = body.usage?.prompt_tokens ?? 0;
    const ct = body.usage?.completion_tokens ?? 0;
    return {
      text: stripReasoningTags(msg?.content ?? ''),
      toolCalls: tcalls,
      promptTokens: pt,
      completionTokens: ct,
      totalTokens: body.usage?.total_tokens ?? pt + ct,
      stopReason: body.choices?.[0]?.finish_reason ?? null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Real multi-step capability verification: Auth + Basic Completion + Tool Calling. */
export async function verifyAiProfile(profileId: string): Promise<AiCapabilityCheck> {
  const state = readVault();
  const stored = state.profiles.find((p) => p.id === profileId);
  if (!stored) throw new Error('Không tìm thấy hồ sơ AI để kiểm tra.');

  const apiKey = stored.authSource === 'env_activated' && stored.envVarName
    ? process.env[stored.envVarName]?.trim() || null
    : stored.apiKey?.trim() || null;
  if (AI_PROVIDER_DEFAULTS[stored.provider].requiresApiKey && !apiKey) {
    throw new Error('Hồ sơ chưa có API Key hợp lệ.');
  }

  const runtime: ResolvedAiRuntimeProfile = {
    id: stored.id,
    displayName: stored.displayName,
    provider: stored.provider,
    apiKey,
    baseUrl: stored.baseUrl,
    modelId: stored.modelId,
    timeoutMs: Math.min(stored.timeoutMs, 25000),
    maxOutputTokens: 128,
  };

  const t0 = Date.now();
  let authOk = false;
  let completionOk = false;
  let toolCallingOk = false;
  let errorCategory: string | null = null;
  let errorMessage: string | null = null;
  let remediation: string | null = null;

  try {
    // 1. Auth + basic completion check
    const basic = await invokeUnifiedProviderChat(
      runtime,
      [{ role: 'user', content: 'Trả lời duy nhất chữ OK.' }],
      [],
    );
    authOk = true;
    completionOk = basic.text.length > 0;

    // 2. Real tool-calling capability check
    const pingTool: UnifiedToolDef = {
      name: 'marcom_capability_ping',
      description: 'Công cụ kiểm tra năng lực gọi tool của nhà cung cấp AI.',
      parameters: {
        type: 'object',
        properties: { status: { type: 'string', description: 'Đặt giá trị là ok' } },
        required: ['status'],
      },
    };
    const tcTurn = await invokeUnifiedProviderChat(
      runtime,
      [
        { role: 'system', content: 'Bạn bắt buộc phải gọi công cụ marcom_capability_ping với status="ok".' },
        { role: 'user', content: 'Hãy kiểm tra gọi công cụ ngay.' },
      ],
      [pingTool],
    );
    toolCallingOk = tcTurn.toolCalls.some((c) => c.name === 'marcom_capability_ping');
    if (!toolCallingOk) {
      errorCategory = 'tool_calling_unsupported';
      errorMessage = 'Model phản hồi văn bản nhưng không kích hoạt được Function Calling / Tool Use.';
      remediation = 'Chọn model hỗ trợ Tool Calling (ví dụ gpt-4o-mini, claude-3-5-haiku, gemini-2.5-flash) để dùng đầy đủ MarCom Copilot.';
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    errorMessage = raw.slice(0, 260);
    if (raw.includes('401') || raw.includes('403') || raw.toLowerCase().includes('invalid') || raw.toLowerCase().includes('api key')) {
      errorCategory = 'auth_failed';
      remediation = 'Kiểm tra lại API Key, quyền truy cập project/billing hoặc thay khóa mới.';
    } else if (raw.includes('404') || raw.toLowerCase().includes('model')) {
      errorCategory = 'model_not_found';
      remediation = 'Model ID không tồn tại hoặc tài khoản chưa được cấp quyền dùng model này.';
    } else if (raw.includes('429') || raw.toLowerCase().includes('quota') || raw.toLowerCase().includes('rate')) {
      errorCategory = 'rate_or_quota';
      remediation = 'Hết hạn mức/quota hoặc chạm giới hạn tốc độ gọi API của nhà cung cấp.';
    } else {
      errorCategory = 'network_or_endpoint';
      remediation = 'Kiểm tra lại Base URL, kết nối mạng hoặc dịch vụ Local AI đang chạy.';
    }
  }

  const check: AiCapabilityCheck = {
    checkedAt: new Date().toISOString(),
    authOk,
    completionOk,
    toolCallingOk,
    streamingSupported: stored.provider !== 'openai_compatible' || completionOk,
    structuredOutputSupported: completionOk && toolCallingOk,
    multimodalSupported: Boolean(
      AI_PROVIDER_DEFAULTS[stored.provider].suggestedModels.find((m) => stored.modelId.includes(m.id))?.multimodal,
    ),
    agentCapable: authOk && completionOk && toolCallingOk,
    latencyMs: Date.now() - t0,
    errorCategory,
    errorMessage,
    remediation,
  };

  stored.lastVerification = check;
  stored.updatedAt = new Date().toISOString();
  state.updatedAt = stored.updatedAt;
  writeVault(state);
  return check;
}

/** Discovers available model IDs from provider API where supported; returns suggested defaults on fallback. */
export async function discoverModelsForProfile(profileId: string): Promise<{ models: string[]; source: 'live_api' | 'catalog_fallback'; note?: string }> {
  const state = readVault();
  const stored = state.profiles.find((p) => p.id === profileId);
  if (!stored) throw new Error('Không tìm thấy hồ sơ AI.');
  const apiKey = stored.authSource === 'env_activated' && stored.envVarName
    ? process.env[stored.envVarName]?.trim() || null
    : stored.apiKey?.trim() || null;

  try {
    if (stored.provider === 'gemini') {
      const res = await fetch(`${stored.baseUrl}/models?pageSize=50`, {
        headers: apiKey ? { 'x-goog-api-key': apiKey } : {},
        cache: 'no-store',
      });
      if (res.ok) {
        const body = (await res.json()) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
        const ids = (body.models ?? [])
          .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
          .map((m) => String(m.name || '').replace(/^models\//, ''))
          .filter(Boolean)
          .slice(0, 40);
        if (ids.length > 0) return { models: ids, source: 'live_api' };
      }
    } else if (stored.provider === 'anthropic') {
      const res = await fetch(`${stored.baseUrl}/models`, {
        headers: { 'x-api-key': apiKey ?? '', 'anthropic-version': '2023-06-01' },
        cache: 'no-store',
      });
      if (res.ok) {
        const body = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (body.data ?? []).map((m) => m.id).filter((x): x is string => Boolean(x)).slice(0, 40);
        if (ids.length > 0) return { models: ids, source: 'live_api' };
      }
    } else {
      const headers: Record<string, string> = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(`${stored.baseUrl}/models`, { headers, cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (body.data ?? [])
          .map((m) => m.id)
          .filter((x): x is string => Boolean(x))
          .filter((id) => stored.provider !== 'openai' || /^(gpt-|o[134])/.test(id))
          .slice(0, 40);
        if (ids.length > 0) return { models: ids, source: 'live_api' };
      }
    }
  } catch {
    // Graceful fallback to provider catalog
  }
  return {
    models: AI_PROVIDER_DEFAULTS[stored.provider].suggestedModels.map((m) => m.id),
    source: 'catalog_fallback',
    note: 'Không thể tải danh sách model trực tiếp từ API; bạn vẫn có thể nhập thủ công bất kỳ Model ID nào.',
  };
}
