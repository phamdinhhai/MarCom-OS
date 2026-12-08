import { sessionPrincipal } from '@/lib/cloud/auth';
import { getAiWorkspaceSettings, getProviderAvailability, saveAiWorkspaceSettings } from '@/lib/cloud/ai-settings-store';
import { runLiveV6AiAgent } from '@/lib/cloud/v6-ai-agent';
import { HttpError, apiError, noStoreJson } from '@/lib/http';
import { resolveV5EngineConfig } from '@/lib/marcom-v5';
import {
  evaluateV6Rules,
  evaluateV7Actions,
  manageV6Entity,
  previewV6Action,
  queryV6MappingCoverage,
  queryV6Optimization,
  queryV7Briefing,
  queryV7BudgetPlan,
  queryV7Diagnosis,
  runV6Backtest,
} from '@/lib/marcom-v6';

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Cần đăng nhập tài khoản được cấp quyền.' }, 403);
    }
    const body = (await request.json()) as Record<string, unknown>;
    const mode = String(body.mode ?? 'alerts');

    if (mode === 'ai_settings_get') {
      return noStoreJson({ settings: getAiWorkspaceSettings(), providers: getProviderAvailability() }, 200);
    }
    if (mode === 'ai_settings_save') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên.' }, 403);
      }
      const saved = saveAiWorkspaceSettings((body.settings as Record<string, unknown>) ?? {});
      return noStoreJson({ ok: true, settings: saved, providers: getProviderAvailability() }, 200);
    }

    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('host'));
    if (!config) return noStoreJson({ error: 'Chưa cấu hình MarCom Data Engine.' }, 503);

    if (mode === 'manage') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên.' }, 403);
      }
      return noStoreJson(await manageV6Entity(config, body), 200);
    }
    if (mode === 'evaluate_rules') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên.' }, 403);
      }
      return noStoreJson(await evaluateV6Rules(config, body), 200);
    }
    if (mode === 'action_preview') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên.' }, 403);
      }
      return noStoreJson(await previewV6Action(config, body), 200);
    }
    if (mode === 'mapping_coverage') {
      return noStoreJson(await queryV6MappingCoverage(config, body), 200);
    }
    if (mode === 'diagnosis') {
      return noStoreJson(await queryV7Diagnosis(config, body), 200);
    }
    if (mode === 'budget_plan' || mode === 'budget_save') {
      if (mode === 'budget_save' && !['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu để lưu kế hoạch ngân sách.' }, 403);
      }
      return noStoreJson(await queryV7BudgetPlan(config, { ...body, action: mode === 'budget_save' ? 'save' : 'plan' }), 200);
    }
    if (mode === 'briefing' || mode === 'briefings_list') {
      return noStoreJson(await queryV7Briefing(config, { ...body, action: mode === 'briefings_list' ? 'list' : 'generate' }), 200);
    }
    if (mode === 'evaluate_actions') {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên.' }, 403);
      }
      return noStoreJson(await evaluateV7Actions(config, body), 200);
    }
    if (mode === 'backtest') {
      return noStoreJson(await runV6Backtest(config, body), 200);
    }
    if (mode === 'agent') {
      const result = await runLiveV6AiAgent(config, {
        question: typeof body.question === 'string' ? body.question : undefined,
        dateFrom: typeof body.dateFrom === 'string' ? body.dateFrom : undefined,
        dateTo: typeof body.dateTo === 'string' ? body.dateTo : undefined,
        preferredProvider: body.preferredProvider === 'anthropic' ? 'anthropic' : 'openai',
        taskTier: body.taskTier === 'reasoning' ? 'reasoning' : 'fast',
        context: (body.context as Record<string, unknown> | undefined) ?? undefined,
        conversationHistory: Array.isArray(body.conversationHistory)
          ? (body.conversationHistory as Array<{ role: 'user' | 'assistant'; content: string }>)
          : undefined,
      });
      return noStoreJson(result, 200);
    }
    return noStoreJson(await queryV6Optimization(config, body), 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Yêu cầu tối ưu thất bại.' }, 502);
  }
}
