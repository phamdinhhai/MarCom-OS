import { sessionPrincipal } from '@/lib/cloud/auth';
import {
  approveV10Action,
  executeV10Action,
  getV10CapabilityMatrix,
  getV10ExecutionPolicy,
  listV10ActionLedger,
  previewV10Action,
  previewV10BulkActions,
  updateV10ExecutionPolicy,
  type V10ActionType,
  type V10EntityRef,
  type V10ExecutionMode,
} from '@/lib/cloud/v10-action-executor';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

export async function GET() {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Cần đăng nhập tài khoản được cấp quyền.' }, 403);
    }
    const [capabilities, policy, ledger] = await Promise.all([
      getV10CapabilityMatrix(principal.organizationId),
      Promise.resolve(getV10ExecutionPolicy()),
      Promise.resolve(listV10ActionLedger(principal.organizationId)),
    ]);
    return noStoreJson({ capabilities, policy, ledger }, 200);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Không tải được trạng thái thực thi V10.' }, 502);
  }
}

export async function POST(request: Request) {
  try {
    const principal = await sessionPrincipal();
    if (!['owner', 'admin'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Cần quyền Chủ sở hữu hoặc Quản trị viên cho thao tác thực thi quảng cáo.' }, 403);
    }
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? 'capabilities');

    if (action === 'capabilities') {
      const capabilities = await getV10CapabilityMatrix(principal.organizationId, { forceRefresh: Boolean(body.forceRefresh) });
      return noStoreJson({ capabilities, policy: getV10ExecutionPolicy(), ledger: listV10ActionLedger(principal.organizationId) }, 200);
    }

    if (action === 'update_policy') {
      const policy = updateV10ExecutionPolicy({
        mode: body.mode as V10ExecutionMode | undefined,
        killSwitchActive: typeof body.killSwitchActive === 'boolean' ? body.killSwitchActive : undefined,
        killSwitchReason: typeof body.killSwitchReason === 'string' ? body.killSwitchReason : body.killSwitchReason === null ? null : undefined,
        maxBudgetDeltaPct: typeof body.maxBudgetDeltaPct === 'number' ? body.maxBudgetDeltaPct : undefined,
        maxDailyBudgetAbsoluteVnd: typeof body.maxDailyBudgetAbsoluteVnd === 'number' ? body.maxDailyBudgetAbsoluteVnd : undefined,
        maxDailyActions: typeof body.maxDailyActions === 'number' ? body.maxDailyActions : undefined,
        cooldownMinutes: typeof body.cooldownMinutes === 'number' ? body.cooldownMinutes : undefined,
      });
      return noStoreJson({ ok: true, policy }, 200);
    }

    if (action === 'preview') {
      const entityRef = body.entityRef as V10EntityRef | undefined;
      const actionType = String(body.actionType ?? '') as V10ActionType;
      if (!entityRef?.provider || !entityRef?.entityId || !entityRef?.entityLevel) {
        return noStoreJson({ error: 'Thiếu định danh thực thể (entityRef) hợp lệ.' }, 400);
      }
      if (!['pause', 'resume', 'adjust_budget'].includes(actionType)) {
        return noStoreJson({ error: 'Loại thao tác không hỗ trợ (chỉ hỗ trợ pause, resume, adjust_budget).' }, 400);
      }
      const draft = await previewV10Action(principal.organizationId, {
        entityRef,
        actionType,
        budgetDeltaPct: typeof body.budgetDeltaPct === 'number' ? body.budgetDeltaPct : null,
        targetDailyBudget: typeof body.targetDailyBudget === 'number' ? body.targetDailyBudget : null,
        recommendationId: typeof body.recommendationId === 'string' ? body.recommendationId : null,
        currency: typeof body.currency === 'string' ? body.currency : 'VND',
      });
      return noStoreJson({ ok: true, draft, policy: getV10ExecutionPolicy() }, 200);
    }

    if (action === 'bulk_preview') {
      const targets = Array.isArray(body.targets) ? (body.targets as V10EntityRef[]) : [];
      const actionType = String(body.actionType ?? '') as V10ActionType;
      if (targets.length === 0) {
        return noStoreJson({ error: 'Vui lòng chọn ít nhất một thực thể cụ thể.' }, 400);
      }
      const result = await previewV10BulkActions(principal.organizationId, {
        targets,
        actionType,
        budgetDeltaPct: typeof body.budgetDeltaPct === 'number' ? body.budgetDeltaPct : null,
        currency: typeof body.currency === 'string' ? body.currency : 'VND',
      });
      return noStoreJson({ ok: true, ...result, policy: getV10ExecutionPolicy() }, 200);
    }

    if (action === 'approve') {
      const draft = approveV10Action(principal.organizationId, {
        draftId: String(body.draftId ?? ''),
        payloadHash: String(body.payloadHash ?? ''),
        actorEmail: principal.userId || 'owner',
      });
      return noStoreJson({ ok: true, draft }, 200);
    }

    if (action === 'execute') {
      const receipt = await executeV10Action(principal.organizationId, {
        draftId: String(body.draftId ?? ''),
        payloadHash: String(body.payloadHash ?? ''),
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
      });
      return noStoreJson({ ok: true, receipt, ledger: listV10ActionLedger(principal.organizationId) }, 200);
    }

    return noStoreJson({ error: `Không hỗ trợ action '${action}'.` }, 400);
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: error instanceof Error ? error.message : 'Thao tác thực thi thất bại.' }, 400);
  }
}
