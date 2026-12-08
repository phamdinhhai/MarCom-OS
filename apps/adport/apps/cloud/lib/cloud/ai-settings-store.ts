import 'server-only';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface AiWorkspaceSettings {
  fastModel: string;
  reasoningModel: string;
  dailyBriefingEnabled: boolean;
  dailyBriefingHourUtc: number;
  defaultLocale: 'vi' | 'en';
  updatedAt: string;
}

const VAULT_DIR = join(process.cwd(), '.marcom-vault');
const SETTINGS_FILE = join(VAULT_DIR, 'ai-workspace-settings.json');

export const ALLOWED_OPENAI_MODELS = [
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini (Nhanh · Chi phí thấp)', tier: 'fast', inputPer1MUsd: 0.15, outputPer1MUsd: 0.60 },
  { id: 'gpt-4o', label: 'GPT-4o (Phân tích chuyên sâu)', tier: 'reasoning', inputPer1MUsd: 2.50, outputPer1MUsd: 10.00 },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Cân bằng)', tier: 'fast', inputPer1MUsd: 0.40, outputPer1MUsd: 1.60 },
  { id: 'gpt-4.1', label: 'GPT-4.1 (Lập luận phức tạp)', tier: 'reasoning', inputPer1MUsd: 2.00, outputPer1MUsd: 8.00 },
] as const;

export function getAiWorkspaceSettings(): AiWorkspaceSettings {
  const defaults: AiWorkspaceSettings = {
    fastModel: process.env.MARCOM_LLM_FAST_MODEL?.trim() || 'gpt-4o-mini',
    reasoningModel: process.env.MARCOM_LLM_MODEL?.trim() || 'gpt-4o-mini',
    dailyBriefingEnabled: true,
    dailyBriefingHourUtc: 1, // 08:00 ICT (UTC+7)
    defaultLocale: 'vi',
    updatedAt: new Date().toISOString(),
  };
  if (!existsSync(SETTINGS_FILE)) return defaults;
  try {
    const parsed = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) as Partial<AiWorkspaceSettings>;
    return {
      fastModel: typeof parsed.fastModel === 'string' && parsed.fastModel.trim() ? parsed.fastModel.trim() : defaults.fastModel,
      reasoningModel: typeof parsed.reasoningModel === 'string' && parsed.reasoningModel.trim() ? parsed.reasoningModel.trim() : defaults.reasoningModel,
      dailyBriefingEnabled: typeof parsed.dailyBriefingEnabled === 'boolean' ? parsed.dailyBriefingEnabled : defaults.dailyBriefingEnabled,
      dailyBriefingHourUtc: typeof parsed.dailyBriefingHourUtc === 'number' ? Math.max(0, Math.min(23, parsed.dailyBriefingHourUtc)) : defaults.dailyBriefingHourUtc,
      defaultLocale: parsed.defaultLocale === 'en' ? 'en' : 'vi',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : defaults.updatedAt,
    };
  } catch {
    return defaults;
  }
}

export function saveAiWorkspaceSettings(patch: Partial<AiWorkspaceSettings>): AiWorkspaceSettings {
  const current = getAiWorkspaceSettings();
  const validModelIds = new Set<string>(ALLOWED_OPENAI_MODELS.map((m) => m.id));
  const next: AiWorkspaceSettings = {
    fastModel: patch.fastModel && validModelIds.has(patch.fastModel) ? patch.fastModel : current.fastModel,
    reasoningModel: patch.reasoningModel && validModelIds.has(patch.reasoningModel) ? patch.reasoningModel : current.reasoningModel,
    dailyBriefingEnabled: typeof patch.dailyBriefingEnabled === 'boolean' ? patch.dailyBriefingEnabled : current.dailyBriefingEnabled,
    dailyBriefingHourUtc: typeof patch.dailyBriefingHourUtc === 'number' ? Math.max(0, Math.min(23, patch.dailyBriefingHourUtc)) : current.dailyBriefingHourUtc,
    defaultLocale: patch.defaultLocale === 'en' ? 'en' : patch.defaultLocale === 'vi' ? 'vi' : current.defaultLocale,
    updatedAt: new Date().toISOString(),
  };
  if (!existsSync(VAULT_DIR)) mkdirSync(VAULT_DIR, { recursive: true });
  writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function estimateLlmCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const entry = ALLOWED_OPENAI_MODELS.find((m) => m.id === model) ?? ALLOWED_OPENAI_MODELS[0];
  const usd = (promptTokens / 1_000_000) * entry.inputPer1MUsd + (completionTokens / 1_000_000) * entry.outputPer1MUsd;
  return Number(usd.toFixed(6));
}

export function getProviderAvailability() {
  return {
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    models: ALLOWED_OPENAI_MODELS,
  };
}
