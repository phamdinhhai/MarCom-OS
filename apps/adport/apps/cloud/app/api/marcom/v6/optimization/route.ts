import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  deleteAiProfile,
  discoverModelsForProfile,
  getAiHubSummary,
  updateAiRoutingAndPreferences,
  upsertAiProfile,
  verifyAiProfile,
  type AiProviderKind,
  type AiTaskSlot,
} from '@/lib/cloud/ai-provider-hub';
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

    if (mode === 'ai_hub_get' || mode === 'ai_settings_get') {
      return noStoreJson({ hub: getAiHubSummary() }, 200);
    }
    if (
      mode === 'ai_profile_upsert' ||
      mode === 'ai_profile_delete' ||
      mode === 'ai_profile_verify' ||
      mode === 'ai_profile_models' ||
      mode === 'ai_routing_save' ||
      mode === 'ai_settings_save'
    ) {
      if (!['owner', 'admin'].includes(principal.role ?? '')) {
        return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên để thay đổi cấu hình AI.' }, 403);
      }
      if (mode === 'ai_profile_upsert') {
        const p = (body.profile as Record<string, unknown>) ?? {};
        const out = upsertAiProfile({
          id: typeof p.id === 'string' ? p.id : null,
          displayName: String(p.displayName ?? ''),
          provider: String(p.provider ?? 'openai') as AiProviderKind,
          authSource: p.authSource === 'env_activated' ? 'env_activated' : 'owner_vault',
          envVarName: typeof p.envVarName === 'string' ? p.envVarName : null,
          apiKey: typeof p.apiKey === 'string' ? p.apiKey : null,
          baseUrl: typeof p.baseUrl === 'string' ? p.baseUrl : null,
          modelId: String(p.modelId ?? ''),
          timeoutMs: typeof p.timeoutMs === 'number' ? p.timeoutMs : undefined,
          maxOutputTokens: typeof p.maxOutputTokens === 'number' ? p.maxOutputTokens : undefined,
          enabled: typeof p.enabled === 'boolean' ? p.enabled : undefined,
        });
        return noStoreJson({ ok: true, ...out }, 200);
      }
      if (mode === 'ai_profile_delete') {
        const hub = deleteAiProfile(String(body.profileId ?? ''));
        return noStoreJson({ ok: true, hub }, 200);
      }
      if (mode === 'ai_profile_verify') {
        const check = await verifyAiProfile(String(body.profileId ?? ''));
        return noStoreJson({ ok: true, check, hub: getAiHubSummary() }, 200);
      }
      if (mode === 'ai_profile_models') {
        const discovered = await discoverModelsForProfile(String(body.profileId ?? ''));
        return noStoreJson({ ok: true, ...discovered }, 200);
      }
      const patch = (body.routing ? body : (body.settings as Record<string, unknown>)) ?? {};
      const hub = updateAiRoutingAndPreferences({
        routing: (patch.routing as Record<string, string | null> | undefined) ?? undefined,
        dailyBriefingEnabled: typeof patch.dailyBriefingEnabled === 'boolean' ? patch.dailyBriefingEnabled : undefined,
        dailyBriefingHourUtc: typeof patch.dailyBriefingHourUtc === 'number' ? patch.dailyBriefingHourUtc : undefined,
        defaultLocale: patch.defaultLocale === 'en' ? 'en' : patch.defaultLocale === 'vi' ? 'vi' : undefined,
      });
      return noStoreJson({ ok: true, hub }, 200);
    }

    const config = resolveV5EngineConfig(principal.organizationId, request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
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
      const validSlots = new Set<AiTaskSlot>(['fastCopilot', 'deepAnalysis', 'optimization', 'creativeAnalysis', 'dailyBriefing']);
      const rawSlot = typeof body.taskSlot === 'string' && validSlots.has(body.taskSlot as AiTaskSlot)
        ? (body.taskSlot as AiTaskSlot)
        : undefined;
      const result = await runLiveV6AiAgent(config, {
        question: typeof body.question === 'string' ? body.question : undefined,
        dateFrom: typeof body.dateFrom === 'string' ? body.dateFrom : undefined,
        dateTo: typeof body.dateTo === 'string' ? body.dateTo : undefined,
        profileId: typeof body.profileId === 'string' && body.profileId.trim() ? body.profileId.trim() : null,
        taskSlot: rawSlot,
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
