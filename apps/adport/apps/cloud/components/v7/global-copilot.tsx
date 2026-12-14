'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  PiArrowCounterClockwise,
  PiArrowsOutSimple,
  PiArrowsInSimple,
  PiPaperPlaneTilt,
  PiSparkle,
  PiX,
} from 'react-icons/pi';
import { MarkdownView } from '@/components/v7/markdown-view';
import { useGlobalAnalysis, type GlobalAnalysisState, type UiPatchPayload } from '@/lib/cloud/analysis-context';
import { formatViDate, useLocale } from '@/lib/i18n/vi';

interface CopilotUiAction {
  id: string;
  kind: 'set_filters' | 'set_columns' | 'navigate' | 'draft_rule' | 'preview_action';
  label: string;
  description: string;
  payload: Record<string, unknown>;
}

interface CopilotToolTrace {
  toolName: string;
  ok: boolean;
  durationMs: number;
  summary: string;
}

interface CopilotTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  llmMode?: string;
  provider?: string;
  providerLabel?: string;
  profileName?: string | null;
  model?: string;
  latencyMs?: number;
  fallbackUsed?: boolean;
  tokensUsed?: { totalTokens: number; estimatedCostUsd?: number | null } | null;
  toolCalls?: CopilotToolTrace[];
  uiActions?: CopilotUiAction[];
  fallbackReason?: string | null;
}

interface HubProfileLite {
  id: string;
  displayName: string;
  provider: string;
  modelId: string;
  enabled: boolean;
}

const REPORT_LABELS_VI: Record<string, string> = {
  overview: 'Tổng quan',
  marketing: 'Hiệu quả Marketing',
  sale: 'Hiệu quả Sale',
  cohort: 'Cohort & chuyển đổi',
  revenue: 'Báo cáo Doanh thu',
  saved_reports: 'Báo cáo của tôi',
  ads_explorer: 'Quản lý quảng cáo',
  creatives: 'Nội dung quảng cáo',
  bi_hub: 'Hiệu quả Marketing',
  optimization_center: 'Trung tâm tối ưu',
  data_sources: 'Dữ liệu & Kết nối',
  settings: 'Cài đặt',
};

const CONTEXT_PROMPTS: Record<string, string[]> = {
  overview: [
    'Tóm tắt hiệu quả Meta & TikTok Ads và doanh thu thực thu trong kỳ.',
    'Tại sao Giá C3 thay đổi và chiến dịch nào cần xem xét ưu tiên?',
    'Kiểm tra độ sẵn sàng dữ liệu và tỷ lệ đối soát Tracking hiện tại.',
  ],
  marketing: [
    'So sánh PL và Giá C3 theo từng nhân sự Marketing và Page.',
    'Tìm các nhóm Marketer / Page có KPI vượt ngưỡng cần rà soát Ads.',
    'Đối chiếu sự khác biệt giữa Doanh thu gán kênh Ads và Tổng học phí toàn kỳ.',
  ],
  sale: [
    'Đánh giá hiệu quả chăm sóc Sale theo L1, L4, L6/L4 và L8.',
    'So sánh chất lượng contact từ Marketing so với nguồn ngoài Marketing.',
  ],
  cohort: [
    'Phân tích tốc độ chuyển đổi D7/D14/D30 giữa các tuần cohort gần nhất.',
    'So sánh tỷ lệ khách đã trả tiền (Paid-any) và khách đóng đủ (L8).',
  ],
  revenue: [
    'Đối soát 3 góc nhìn doanh thu: Ngày thanh toán, Cohort C3 và Ads xác thực.',
    'Phân tích phần doanh thu chưa gán Ads và nguyên nhân thiếu liên kết.',
  ],
  ads_explorer: [
    'Phân tích các chiến dịch có Business ROAS và L2/C3 tốt nhất.',
    'Tìm quảng cáo chi tiêu cao nhưng chưa mang về C3 hoặc chất lượng thấp.',
    'Hiển thị các cột C3, Giá C3, L2/C3, L4/C3, L8 và Business ROAS.',
  ],
  bi_hub: [
    'So sánh học phí thực thu Kaiwa và JLPT theo Marketer.',
    'Đánh giá hiệu quả chăm sóc Sale theo L1, L4, L5/L4 và L8.',
  ],
  optimization_center: [
    'Đề xuất kịch bản phân bổ ngân sách dựa trên hiệu quả thực thu.',
    'Soạn quy tắc cảnh báo khi Giá C3 vượt 180.000 ₫ và chi tiêu > 500.000 ₫.',
    'Liệt kê 3 quyết định tối ưu quan trọng nhất cần xử lý hôm nay.',
  ],
  data_sources: [
    'Phân tích độ phủ Tracking và phần doanh thu chưa phân bổ vào Ads.',
    'Tổng hợp các cảnh báo chất lượng dữ liệu từ Google Sheets.',
  ],
};

/** Reusable embedded contextual AI button that opens Global Copilot with pre-populated context & prompt. */
export function AskAiButton({
  prompt,
  label,
  contextPatch,
  size = 'sm',
}: {
  prompt: string;
  label?: string;
  contextPatch?: Partial<GlobalAnalysisState>;
  size?: 'xs' | 'sm';
}) {
  const { askCopilot } = useGlobalAnalysis();
  const { t } = useLocale();
  return (
    <button
      type="button"
      className="v7-ai-inline-btn"
      data-size={size}
      onClick={(e) => {
        e.stopPropagation();
        askCopilot(prompt, contextPatch);
      }}
      title={prompt}
    >
      <PiSparkle aria-hidden="true" />
      <span>{label ?? t('common.askAi')}</span>
    </button>
  );
}

/** Persistent global Copilot toggle & Vietnamese/English switcher bar for the dashboard shell. */
export function GlobalCopilotBar() {
  const { copilotOpen, setCopilotOpen, canUndo, undoLastPatch, lastPatchLabel } = useGlobalAnalysis();
  const { locale, setLocale, t } = useLocale();
  return (
    <div className="v7-global-bar">
      {canUndo && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={undoLastPatch}
          title={lastPatchLabel ?? 'Hoàn tác thay đổi Copilot'}
        >
          <PiArrowCounterClockwise aria-hidden="true" />
          <span>{t('common.undo')}</span>
        </button>
      )}
      <div className="v7-locale-switch" role="group" aria-label="Ngôn ngữ hiển thị">
        <button type="button" className={locale === 'vi' ? 'is-active' : ''} onClick={() => setLocale('vi')}>
          VI
        </button>
        <button type="button" className={locale === 'en' ? 'is-active' : ''} onClick={() => setLocale('en')}>
          EN
        </button>
      </div>
      <button
        type="button"
        className="v7-copilot-trigger"
        aria-expanded={copilotOpen}
        aria-controls="marcom-global-copilot"
        onClick={() => setCopilotOpen(!copilotOpen)}
      >
        <PiSparkle aria-hidden="true" />
        <span>{t('shell.copilot')}</span>
        <kbd>Ctrl+K</kbd>
      </button>
    </div>
  );
}

export function GlobalCopilotPanel() {
  const router = useRouter();
  const { t } = useLocale();
  const {
    state,
    updateState,
    applyUiPatch,
    undoLastPatch,
    canUndo,
    copilotOpen,
    setCopilotOpen,
    pendingPrompt,
    consumePendingPrompt,
  } = useGlobalAnalysis();

  const [turns, setTurns] = useState<CopilotTurn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [profiles, setProfiles] = useState<HubProfileLite[]>([]);
  const [hubConfigured, setHubConfigured] = useState<boolean | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});
  const [actionToast, setActionToast] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load owner-configured AI profiles whenever panel opens
  useEffect(() => {
    if (!copilotOpen) return;
    let active = true;
    fetch('/api/marcom/v6/optimization', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'ai_hub_get' }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { hub?: { configured?: boolean; profiles?: HubProfileLite[] } } | null) => {
        if (!active || !d?.hub) return;
        const enabled = (d.hub.profiles ?? []).filter((p) => p.enabled);
        setProfiles(enabled);
        setHubConfigured(Boolean(d.hub.configured));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [copilotOpen]);

  const sendMessage = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || busy) return;
      const userTurn: CopilotTurn = { id: `u_${Date.now()}`, role: 'user', content: q };
      const historyPayload = turns.slice(-6).map((tr) => ({ role: tr.role, content: tr.content }));
      setTurns((prev) => [...prev, userTurn]);
      setInput('');
      setBusy(true);
      try {
        const res = await fetch('/api/marcom/v6/optimization', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'agent',
            question: q,
            dateFrom: state.dateRange.from,
            dateTo: state.dateRange.to,
            profileId: selectedProfileId || null,
            context: {
              currentPage: state.currentPage,
              activeReport: state.activeReport,
              entityLevel: state.entityLevel,
              dateRange: state.dateRange,
              platforms: state.platforms,
              product: state.product,
              market: state.market,
              marketer: state.marketer,
              sale: state.sale,
              timePerspective: state.timePerspective,
              selectedEntities: state.selectedEntities.slice(0, 8),
              visibleColumns: state.selectedColumns.slice(0, 15),
              dataReadiness: state.dataReadinessLabel,
              attributionMappingRate: state.attributionMappingRate,
              businessReport: state.businessReport,
            },
            conversationHistory: historyPayload,
          }),
        });
        const data = (await res.json()) as Record<string, unknown> & { error?: string };
        if (!res.ok) throw new Error(data.error ?? `Lỗi Copilot (HTTP ${res.status})`);
        const aiTurn: CopilotTurn = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: String(data.answer ?? 'Đã hoàn tất phân tích.'),
          llmMode: String(data.llmMode ?? 'not_configured'),
          provider: String(data.provider ?? 'none'),
          providerLabel: typeof data.providerLabel === 'string' ? data.providerLabel : undefined,
          profileName: typeof data.profileName === 'string' ? data.profileName : null,
          model: String(data.model ?? ''),
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
          fallbackUsed: Boolean(data.fallbackUsed),
          tokensUsed: (data.tokensUsed as CopilotTurn['tokensUsed']) ?? null,
          toolCalls: (data.toolCalls as CopilotToolTrace[]) ?? [],
          uiActions: (data.uiActions as CopilotUiAction[]) ?? [],
          fallbackReason: typeof data.fallbackReason === 'string' ? data.fallbackReason : null,
        };
        setTurns((prev) => [...prev, aiTurn]);
      } catch (err) {
        setTurns((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            llmMode: 'provider_error',
            content: `Không thể hoàn tất yêu cầu AI: ${err instanceof Error ? err.message : 'Lỗi kết nối.'}`,
          },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [busy, turns, state, selectedProfileId],
  );

  useEffect(() => {
    if (copilotOpen && pendingPrompt && !busy) {
      const p = consumePendingPrompt();
      if (p) void sendMessage(p);
    }
  }, [copilotOpen, pendingPrompt, busy, consumePendingPrompt, sendMessage]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, busy]);

  const executeUiAction = async (act: CopilotUiAction) => {
    setActionToast(null);
    if (act.kind === 'set_filters') {
      applyUiPatch(act.payload as UiPatchPayload, act.label);
      setAppliedIds((m) => ({ ...m, [act.id]: true }));
      setActionToast(`Đã áp dụng bộ lọc: ${act.label}`);
      return;
    }
    if (act.kind === 'set_columns') {
      applyUiPatch({ selectedColumns: (act.payload.selectedColumns as string[]) ?? [] }, act.label);
      setAppliedIds((m) => ({ ...m, [act.id]: true }));
      setActionToast(`Đã cập nhật cột chỉ số: ${act.label}`);
      return;
    }
    if (act.kind === 'navigate') {
      const target = String(act.payload.path ?? '/dashboard/marcom/explorer');
      setAppliedIds((m) => ({ ...m, [act.id]: true }));
      router.push(target);
      return;
    }
    if (act.kind === 'draft_rule') {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'manage', kind: 'rule', action: 'upsert', item: act.payload.rule }),
      });
      if (res.ok) {
        setAppliedIds((m) => ({ ...m, [act.id]: true }));
        setActionToast('Đã lưu quy tắc nháp (chế độ đề xuất).');
      } else {
        setActionToast('Không thể lưu quy tắc nháp.');
      }
      return;
    }
    if (act.kind === 'preview_action') {
      setAppliedIds((m) => ({ ...m, [act.id]: true }));
      router.push('/dashboard/marcom/optimization');
      setActionToast('Đã mở Trung tâm tối ưu để kiểm tra xem trước hành động.');
    }
  };

  if (!copilotOpen) return null;

  const suggestions = CONTEXT_PROMPTS[state.activeReport] ?? CONTEXT_PROMPTS.overview!;
  const reportLabel = REPORT_LABELS_VI[state.activeReport] ?? state.activeReport;

  return (
    <aside
      id="marcom-global-copilot"
      className="v7-copilot-panel"
      data-expanded={expanded}
      aria-label="MarCom Copilot"
    >
      <div className="v7-copilot-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.92rem' }}>
            <PiSparkle aria-hidden="true" style={{ color: 'var(--signal)' }} />
            <span>{t('copilot.title')}</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 2 }}>
            Trợ lý AI theo ngữ cảnh trang · Không gửi PII khách hàng
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label={expanded ? 'Thu gọn khung Copilot' : 'Mở rộng khung Copilot'}
            title={expanded ? 'Thu gọn về thanh bên' : 'Mở rộng khung phân tích'}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <PiArrowsInSimple aria-hidden="true" /> : <PiArrowsOutSimple aria-hidden="true" />}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng Copilot" onClick={() => setCopilotOpen(false)}>
            <PiX aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Active Context Chips & Owner AI Profile Selector */}
      <div className="v7-copilot-ctx">
        <span className="v7-ctx-label">{t('copilot.contextLabel')}:</span>
        <span className="v7-ctx-chip">{reportLabel}</span>
        <span className="v7-ctx-chip">
          {formatViDate(state.dateRange.from)} → {formatViDate(state.dateRange.to)}
        </span>
        <span className="v7-ctx-chip">{state.platforms.map((p) => p.toUpperCase()).join(' + ')}</span>
        {state.product !== 'all' && (
          <button type="button" className="v7-ctx-chip is-removable" onClick={() => updateState({ product: 'all' })}>
            SP: {state.product.toUpperCase()} ×
          </button>
        )}
        {state.selectedEntities.length > 0 && (
          <button type="button" className="v7-ctx-chip is-removable" onClick={() => updateState({ selectedEntities: [] })}>
            Đã chọn: {state.selectedEntities.length} mục ×
          </button>
        )}
        <select
          aria-label="Chọn hồ sơ AI"
          value={selectedProfileId}
          onChange={(e) => setSelectedProfileId(e.target.value)}
          style={{ marginLeft: 'auto', fontSize: '0.72rem', padding: '2px 6px', borderRadius: 6, border: '1px solid var(--line)', maxWidth: 185 }}
        >
          <option value="">{profiles.length > 0 ? 'Theo định tuyến mặc định' : 'Chưa cấu hình AI'}</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName} ({p.modelId})
            </option>
          ))}
        </select>
      </div>

      {/* Truthful unconfigured AI banner */}
      {hubConfigured === false && (
        <div style={{ padding: '8px 12px', background: '#fffbeb', borderBottom: '1px solid #fde68a', fontSize: '0.76rem', color: '#92400e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span>Chưa kích hoạt nhà cung cấp AI nào.</span>
          <Link href="/dashboard/marcom/settings" style={{ fontWeight: 700, color: '#b45309', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
            Cấu hình AI →
          </Link>
        </div>
      )}

      {actionToast && (
        <div style={{ padding: '6px 12px', background: '#ecfdf5', borderBottom: '1px solid #a7f3d0', fontSize: '0.75rem', color: '#065f46', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span>{actionToast}</span>
          {canUndo && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={undoLastPatch}>
              {t('common.undo')}
            </button>
          )}
        </div>
      )}

      {/* Conversation Body */}
      <div ref={scrollRef} className="v7-copilot-body">
        {turns.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
              Gợi ý câu hỏi theo trang <strong>{reportLabel}</strong>:
            </div>
            {suggestions.map((prompt) => (
              <button key={prompt} type="button" className="v7-prompt-chip" onClick={() => void sendMessage(prompt)}>
                <PiSparkle aria-hidden="true" style={{ flex: 'none', color: 'var(--signal)' }} />
                <span>{prompt}</span>
              </button>
            ))}
          </div>
        )}

        {turns.map((turn) => (
          <div key={turn.id} className={`v7-turn is-${turn.role}`}>
            {turn.role === 'assistant' && turn.llmMode && (
              <div className="v7-turn-meta">
                <span className={`v7-mode-dot ${turn.llmMode === 'live_llm_tool_calling' ? 'is-live' : ''}`} />
                <strong>
                  {turn.llmMode === 'live_llm_tool_calling'
                    ? `${turn.providerLabel ?? turn.provider} · ${turn.model}`
                    : turn.llmMode === 'not_configured'
                      ? 'Chưa cấu hình AI'
                      : 'Lỗi nhà cung cấp AI'}
                </strong>
                {turn.latencyMs ? <span>· {(turn.latencyMs / 1000).toFixed(1)}s</span> : null}
                {turn.tokensUsed && (
                  <span>
                    · {turn.tokensUsed.totalTokens.toLocaleString('vi-VN')} token
                    {turn.tokensUsed.estimatedCostUsd ? ` (~$${turn.tokensUsed.estimatedCostUsd.toFixed(4)})` : ''}
                  </span>
                )}
                {turn.fallbackUsed && <span style={{ color: '#b45309' }}>· Dự phòng</span>}
              </div>
            )}
            {turn.toolCalls && turn.toolCalls.length > 0 && (
              <details className="v7-tool-trace">
                <summary>Đã gọi {turn.toolCalls.length} công cụ dữ liệu thực</summary>
                <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {turn.toolCalls.map((tc, i) => (
                    <div key={`${tc.toolName}_${i}`} style={{ fontSize: '0.7rem', color: '#475569' }}>
                      <code>{tc.toolName}</code> ({tc.durationMs}ms) — {tc.summary}
                    </div>
                  ))}
                </div>
              </details>
            )}
            <div className="v7-turn-text">
              {turn.role === 'assistant' ? <MarkdownView content={turn.content} compact /> : turn.content}
            </div>
            {turn.uiActions && turn.uiActions.length > 0 && (
              <div className="v7-ui-actions">
                {turn.uiActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    className={`btn btn-sm ${appliedIds[act.id] ? 'btn-ghost' : 'btn-primary'}`}
                    onClick={() => void executeUiAction(act)}
                  >
                    {appliedIds[act.id] ? `✓ ${t('copilot.applied')}` : act.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="v7-turn is-assistant">
            <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{t('copilot.thinking')}</div>
          </div>
        )}
      </div>

      {/* Input Composer */}
      <form
        className="v7-copilot-form"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('copilot.placeholder')}
          disabled={busy}
        />
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !input.trim()} aria-label={t('copilot.send')}>
          <PiPaperPlaneTilt aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}
