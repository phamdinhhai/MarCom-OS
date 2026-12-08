import type { V5EngineConfig } from '@/lib/marcom-v5';

async function postEngine<T>(config: V5EngineConfig, path: string, body: Record<string, unknown>, timeoutMs = 60000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.origin}${path}`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...body, tenant: config.tenantId }),
      signal: controller.signal,
    });
    const parsed = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(parsed.error ?? `MarCom V6 engine failed (${res.status})`);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function getEngine<T>(config: V5EngineConfig, path: string, timeoutMs = 20000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${config.origin}${path}${sep}tenant=${encodeURIComponent(config.tenantId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${config.token}` },
      signal: controller.signal,
    });
    const parsed = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(parsed.error ?? `MarCom V6 engine failed (${res.status})`);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export const fetchV6Sources = (config: V5EngineConfig) => getEngine<Record<string, unknown>>(config, '/reporting/v6/sources');
export const syncV6BusinessSheets = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/sync-sheets', body, 180000);
export const queryV6Overview = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/overview', body, 30000);
export const queryV6Bi = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/bi', body, 30000);
export const queryV6Optimization = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/optimization', body, 30000);
export const runV6Backtest = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/backtest', body, 30000);
export const runV6AiAgent = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/agent', body, 30000);
export const manageV6Entity = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/manage', body, 20000);
export const queryV6MappingCoverage = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/mapping-coverage', body, 30000);
export const evaluateV6Rules = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/rules-evaluate', body, 45000);
export const previewV6Action = (config: V5EngineConfig, body: Record<string, unknown>) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v6/action-preview', body, 30000);
export const queryV7Diagnosis = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v7/diagnosis', body, 30000);
export const queryV7BudgetPlan = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v7/budget-plan', body, 30000);
export const queryV7Briefing = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v7/briefing', body, 30000);
export const evaluateV7Actions = (config: V5EngineConfig, body: Record<string, unknown> = {}) =>
  postEngine<Record<string, unknown>>(config, '/reporting/v7/evaluate-actions', body, 30000);

export async function exportV6BiReport(
  config: V5EngineConfig,
  body: Record<string, unknown>,
): Promise<{ buffer: ArrayBuffer; contentType: string; contentDisposition: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const res = await fetch(`${config.origin}/reporting/v6/bi-export`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...body, tenant: config.tenantId }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error ?? `BI export failed (${res.status})`);
    }
    return {
      buffer: await res.arrayBuffer(),
      contentType: res.headers.get('content-type') || 'text/csv; charset=utf-8',
      contentDisposition: res.headers.get('content-disposition') || 'attachment; filename="marcom-bi-export.csv"',
    };
  } finally {
    clearTimeout(timer);
  }
}
