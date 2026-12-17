'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  PiArrowCounterClockwise,
  PiArrowsOutSimple,
  PiArrowsInSimple,
  PiBookOpenText,
  PiCheck,
  PiCopy,
  PiPaperPlaneTilt,
  PiPlus,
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

interface CopilotStructuredVisual {
  id: string;
  kind: 'kpi_strip' | 'comparison_table' | 'bar_chart';
  title: string;
  subtitle?: string;
  sourceTool: string;
  columns?: Array<{ key: string; label: string; format?: 'currency' | 'percent' | 'number' | 'text' }>;
  rows?: Array<Record<string, string | number | null>>;
  kpis?: Array<{ label: string; value: string; status?: 'good' | 'watch' | 'bad' | 'neutral' }>;
}

interface CopilotStructuredPayload {
  summary: string;
  findings: Array<{
    id: string;
    title: string;
    severity: 'info' | 'warning' | 'critical' | 'positive';
    metric?: string;
    value?: string;
    entityName?: string;
  }>;
  visuals: CopilotStructuredVisual[];
  executionMeta?: {
    toolCount: number;
    failedToolCount: number;
    truncatedToolCount: number;
    dataGrounded: boolean;
  };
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
  followUpPrompts?: string[];
  structured?: CopilotStructuredPayload | null;
  fallbackReason?: string | null;
}

interface HubProfileLite {
  id: string;
  displayName: string;
  provider: string;
  modelId: string;
  enabled: boolean;
}

const SESSION_STORAGE_KEY = 'marcom_ai_agent_turns_v84';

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

const TOOL_LABELS_VI: Record<string, string> = {
  query_business_performance: 'Báo cáo kinh doanh',
  diagnose_kpi_anomaly: 'Chẩn đoán biến động KPI',
  query_ads_performance: 'Hiệu suất Quảng cáo',
  compare_entities: 'So sánh Chiến dịch/Ads',
  query_marketing_funnel: 'Phễu Marketing',
  query_sale_funnel: 'Phễu Sale',
  query_contact_quality: 'Chất lượng Contact',
  query_cohort_performance: 'Phân tích Cohort',
  query_revenue: 'Doanh thu thực thu',
  query_kpi_targets: 'Ngưỡng KPI & Quy tắc',
  check_data_quality: 'Chất lượng Google Sheets',
  query_tracking_coverage: 'Độ phủ Tracking',
  evaluate_rule: 'Chạy thử Quy tắc',
  create_recommendation: 'Tạo Đề xuất tối ưu',
  query_optimization_diagnosis: 'Chẩn đoán Tối ưu đa lớp',
  query_budget_plan: 'Kế hoạch Ngân sách',
  ui_set_filters: 'Cập nhật Bộ lọc',
  ui_set_columns: 'Cập nhật Cột chỉ số',
  ui_navigate: 'Điều hướng trang',
  ui_draft_rule: 'Soạn Quy tắc nháp',
  ui_preview_action: 'Xem trước Hành động',
};

const ANALYTICAL_PLAYBOOKS: Array<{ title: string; subtitle: string; prompt: string; mode?: 'fastCopilot' | 'deepAnalysis' }> = [
  {
    title: 'Chẩn đoán biến động KPI',
    subtitle: 'So sánh kỳ này vs kỳ trước, chỉ rõ nguyên nhân tăng/giảm Giá C3 & PL',
    prompt: 'Chẩn đoán nguyên nhân biến động Giá C3, PL và Doanh thu thực thu kỳ hiện tại so với kỳ liền trước theo Marketer và Kênh.',
    mode: 'deepAnalysis',
  },
  {
    title: 'Tìm Ads đốt tiền',
    subtitle: 'Lọc chiến dịch chi tiêu cao nhưng ít C3 hoặc vượt ngưỡng KPI',
    prompt: 'Tìm các chiến dịch và quảng cáo đang chi tiêu cao nhưng Giá C3 vượt ngưỡng hoặc chưa tạo C3/L8, đề xuất bước xử lý an toàn.',
  },
  {
    title: 'Xếp hạng Marketer & Page',
    subtitle: 'Đánh giá nhóm đạt KPI tốt nhất và nhóm cần rà soát ngay',
    prompt: 'So sánh PL, Giá C3, L4 và học phí thực thu theo từng nhân sự Marketing và Page trong kỳ đang chọn.',
  },
  {
    title: 'Hiệu suất chuyển đổi Sale',
    subtitle: 'Phân tích L1 → L4 → L6/L4 → L8 và chênh lệch nguồn contact',
    prompt: 'Đánh giá hiệu quả chăm sóc Sale theo L1, L4, L6/L4, L8 và so sánh chất lượng contact từ Marketing với nguồn ngoài.',
  },
  {
    title: 'Kiểm tra Tracking & Dữ liệu',
    subtitle: 'Đo độ phủ phân bổ Ads và cảnh báo lệch số liệu Google Sheets',
    prompt: 'Kiểm tra tỷ lệ Tracking Coverage theo nền tảng, sản phẩm và giải thích phần doanh thu chưa gán Ads.',
  },
  {
    title: 'Soạn quy tắc cảnh báo',
    subtitle: 'Tạo bản nháp quy tắc tự động cảnh báo khi Giá C3 vượt ngưỡng',
    prompt: 'Soạn giúp tôi một quy tắc tự động ở chế độ đề xuất: cảnh báo khi Giá C3 vượt 180.000 ₫ và chi tiêu trên 500.000 ₫ trong 7 ngày.',
  },
];

const CONTEXT_PROMPTS: Record<string, string[]> = {
  overview: [
    'Tóm tắt hiệu quả Meta & TikTok Ads và doanh thu thực thu trong kỳ.',
    'Tại sao Giá C3 thay đổi và chiến dịch nào cần xem xét ưu tiên?',
  ],
  marketing: [
    'So sánh PL và Giá C3 theo từng nhân sự Marketing và Page.',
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
    'Hiển thị các cột C3, Giá C3, L2/C3, L4/C3, L8 và Business ROAS.',
  ],
  optimization_center: [
    'Đề xuất kịch bản phân bổ ngân sách dựa trên hiệu quả thực thu.',
    'Liệt kê 3 quyết định tối ưu quan trọng nhất cần xử lý hôm nay.',
  ],
  data_sources: [
    'Phân tích độ phủ Tracking và phần doanh thu chưa phân bổ vào Ads.',
    'Tổng hợp các cảnh báo chất lượng dữ liệu từ Google Sheets.',
  ],
};

const EDURA_GLOSSARY: Array<{ code: string; meaning: string }> = [
  { code: 'C1 (Reach)', meaning: 'Số người tiếp cận quảng cáo từ Meta / TikTok.' },
  { code: 'C2 (Click)', meaning: 'Lượt nhấp quảng cáo theo chỉ số nghiệp vụ đã chốt.' },
  { code: 'C2B', meaning: 'Lượt nhắn tin thực tế từ Google Sheets Marketing.' },
  { code: 'C3', meaning: 'Contact Marketing hợp lệ đã lọc trùng.' },
  { code: 'L1 → L3', meaning: 'L1: Sale nhận chăm · L2: Đúng đối tượng · L3: Quan tâm.' },
  { code: 'L4 → L6', meaning: 'L4: Hẹn test · L5: Đã test · L6: Đã tư vấn lộ trình.' },
  { code: 'L7 vs L8', meaning: 'L7: Đóng 1 phần học phí · L8: Đóng đủ 100% học phí.' },
  { code: 'Paid-any', meaning: 'Tổng khách đã phát sinh thanh toán (L7 + L8), khác L8.' },
  { code: 'PL (%)', meaning: 'Tỷ lệ Chi phí quảng cáo / Doanh thu (càng thấp càng tốt).' },
  { code: 'ARPU & ROAS', meaning: 'ARPU: Doanh thu / L8 · ROAS thực thu: Thực thu / Chi phí.' },
];

/** Reusable embedded contextual AI button that opens Global AI Agent with pre-populated context & prompt. */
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

/** Persistent global topbar: Undo, EDURA Metric Glossary (for new staff), VI/EN switcher & AI Agent toggle (Ctrl+K). */
export function GlobalCopilotBar() {
  const { copilotOpen, setCopilotOpen, canUndo, undoLastPatch, lastPatchLabel } = useGlobalAnalysis();
  const { locale, setLocale, t } = useLocale();
  const [glossaryOpen, setGlossaryOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCopilotOpen(!copilotOpen);
      } else if (e.key === 'Escape' && glossaryOpen) {
        setGlossaryOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [copilotOpen, setCopilotOpen, glossaryOpen]);

  return (
    <div className="v7-global-bar">
      {canUndo && (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={undoLastPatch}
          title={lastPatchLabel ?? 'Hoàn tác thay đổi AI Agent'}
        >
          <PiArrowCounterClockwise aria-hidden="true" />
          <span>{t('common.undo')}</span>
        </button>
      )}
      <div className="v8-glossary-anchor">
        <button
          type="button"
          className="v8-glossary-trigger"
          aria-expanded={glossaryOpen}
          onClick={() => setGlossaryOpen((v) => !v)}
          title="Tra cứu nhanh ý nghĩa chỉ số C1–L8, PL, ARPU và hướng dẫn cho nhân sự mới"
        >
          <PiBookOpenText aria-hidden="true" />
          <span>Từ điển chỉ số</span>
        </button>
        {glossaryOpen && (
          <div className="v8-glossary-popover" role="dialog" aria-label="Từ điển chỉ số EDURA">
            <div className="v8-glossary-head">
              <div>
                <strong style={{ fontSize: '0.88rem', color: '#0f172a' }}>Từ điển chỉ số chuẩn EDURA</strong>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                  Áp dụng thống nhất trên toàn bộ báo cáo, bảng Ads &amp; AI Agent
                </div>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng từ điển" onClick={() => setGlossaryOpen(false)}>
                <PiX aria-hidden="true" />
              </button>
            </div>
            <div className="v8-glossary-grid">
              {EDURA_GLOSSARY.map((item) => (
                <div key={item.code} className="v8-glossary-item">
                  <strong>{item.code}</strong>
                  <span>{item.meaning}</span>
                </div>
              ))}
            </div>
            <div className="v8-glossary-steps">
              <strong>Luồng làm việc nhanh cho nhân sự mới:</strong>
              <br />
              1. Xem <strong>Tổng quan</strong> để nắm Doanh thu, Chi phí, PL và điểm nóng cần chú ý.
              <br />
              2. Vào <strong>Hiệu quả Marketing / Sale</strong> để lọc theo nhân sự, Page, sản phẩm và tách thêm tầng nếu cần.
              <br />
              3. Mở <strong>MarCom AI Agent (Ctrl+K)</strong> để chẩn đoán nguyên nhân tăng/giảm KPI hoặc kiểm tra Ads chi tiêu kém.
            </div>
          </div>
        )}
      </div>
      {/* Owner Decision 4 (V9.0): Hide incomplete EN toggle; keep LocaleProvider/lib/i18n architecture intact for future English parity. */}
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
  const [thinkingStep, setThinkingStep] = useState(0);
  const [analysisMode, setAnalysisMode] = useState<'fastCopilot' | 'deepAnalysis'>('fastCopilot');
  const [expanded, setExpanded] = useState(false);
  const [profiles, setProfiles] = useState<HubProfileLite[]>([]);
  const [hubConfigured, setHubConfigured] = useState<boolean | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Restore recent conversation session from localStorage
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as CopilotTurn[];
        if (Array.isArray(parsed) && parsed.length > 0) setTurns(parsed.slice(-16));
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      if (turns.length === 0) {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      } else {
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(turns.slice(-16)));
      }
    } catch {
      // Ignore storage errors
    }
  }, [turns]);

  // Animate thinking status steps while waiting for live tool-calling LLM
  useEffect(() => {
    if (!busy) {
      setThinkingStep(0);
      return;
    }
    const timer = window.setInterval(() => {
      setThinkingStep((s) => (s + 1) % 3);
    }, 2400);
    return () => window.clearInterval(timer);
  }, [busy]);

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
    async (text: string, overrideSlot?: 'fastCopilot' | 'deepAnalysis') => {
      const q = text.trim();
      if (!q || busy) return;
      const slot = overrideSlot ?? analysisMode;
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
            taskSlot: slot,
            taskTier: slot === 'deepAnalysis' ? 'reasoning' : 'fast',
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
        if (!res.ok) throw new Error(data.error ?? `Lỗi AI Agent (HTTP ${res.status})`);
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
          followUpPrompts: Array.isArray(data.followUpPrompts) ? (data.followUpPrompts as string[]) : [],
          structured: (data.structured as CopilotStructuredPayload | undefined) ?? null,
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
    [busy, turns, state, selectedProfileId, analysisMode],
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
  const thinkingMessages = [
    'Đang truy vấn dữ liệu thực Meta Ads, TikTok Ads & Google Sheets…',
    'Đang đối chiếu KPI, tỷ lệ chuyển đổi và độ phủ Tracking…',
    'Đang tổng hợp nguyên nhân cốt lõi và đề xuất hành động ưu tiên…',
  ];

  return (
    <aside
      id="marcom-global-copilot"
      className="v7-copilot-panel"
      data-expanded={expanded}
      aria-label="MarCom AI Agent"
    >
      <div className="v7-copilot-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.94rem' }}>
            <PiSparkle aria-hidden="true" style={{ color: 'var(--signal)' }} />
            <span>{t('copilot.title')}</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 2 }}>
            Trợ lý phân tích dữ liệu thật · Đã ẩn PII khách hàng
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {turns.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              title="Bắt đầu cuộc trò chuyện mới"
              onClick={() => {
                setTurns([]);
                setActionToast(null);
              }}
            >
              <PiPlus aria-hidden="true" />
              <span>Phiên mới</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label={expanded ? 'Thu gọn khung AI Agent' : 'Mở rộng khung AI Agent'}
            title={expanded ? 'Thu gọn về thanh bên' : 'Mở rộng khung phân tích'}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <PiArrowsInSimple aria-hidden="true" /> : <PiArrowsOutSimple aria-hidden="true" />}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" aria-label="Đóng AI Agent" onClick={() => setCopilotOpen(false)}>
            <PiX aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Active Context Chips, Mode Switcher & Owner AI Profile Selector */}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', marginTop: 4, flexWrap: 'wrap' }}>
          <div className="v8-ai-mode-bar" role="group" aria-label="Chế độ phân tích AI">
            <button
              type="button"
              className={`v8-ai-mode-btn ${analysisMode === 'fastCopilot' ? 'is-active' : ''}`}
              onClick={() => setAnalysisMode('fastCopilot')}
              title="Trả lời nhanh, kiểm tra số liệu trực tiếp"
            >
              Nhanh
            </button>
            <button
              type="button"
              className={`v8-ai-mode-btn ${analysisMode === 'deepAnalysis' ? 'is-active' : ''}`}
              onClick={() => setAnalysisMode('deepAnalysis')}
              title="Phân tích chuyên sâu đa bước & so sánh kỳ trước"
            >
              Chuyên sâu
            </button>
          </div>
          <select
            aria-label="Chọn hồ sơ AI"
            value={selectedProfileId}
            onChange={(e) => setSelectedProfileId(e.target.value)}
            style={{ marginLeft: 'auto', fontSize: '0.72rem', padding: '3px 26px 3px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', maxWidth: 210 }}
          >
            <option value="">{profiles.length > 0 ? 'Tự động theo phân bổ' : 'Chưa cấu hình AI'}</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName} ({p.modelId})
              </option>
            ))}
          </select>
        </div>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 6 }}>
                Kịch bản phân tích 1 chạm
              </div>
              <div className="v8-playbook-grid">
                {ANALYTICAL_PLAYBOOKS.map((pb) => (
                  <button
                    key={pb.title}
                    type="button"
                    className="v8-playbook-card"
                    onClick={() => void sendMessage(pb.prompt, pb.mode)}
                  >
                    <strong>{pb.title}</strong>
                    <span>{pb.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                Gợi ý theo trang {reportLabel}
              </div>
              {suggestions.map((prompt) => (
                <button key={prompt} type="button" className="v7-prompt-chip" onClick={() => void sendMessage(prompt)}>
                  <PiSparkle aria-hidden="true" style={{ flex: 'none', color: 'var(--signal)', marginTop: 2 }} />
                  <span>{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((turn, idx) => {
          const isLastAssistant = turn.role === 'assistant' && idx === turns.length - 1;
          return (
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
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ marginLeft: 'auto', padding: '1px 6px', fontSize: '0.68rem', minHeight: 22 }}
                    title="Sao chép nội dung phân tích"
                    onClick={() => {
                      void navigator.clipboard?.writeText(turn.content);
                      setCopiedTurnId(turn.id);
                      window.setTimeout(() => setCopiedTurnId((cur) => (cur === turn.id ? null : cur)), 1800);
                    }}
                  >
                    {copiedTurnId === turn.id ? <PiCheck aria-hidden="true" /> : <PiCopy aria-hidden="true" />}
                    <span>{copiedTurnId === turn.id ? 'Đã chép' : 'Chép'}</span>
                  </button>
                </div>
              )}

              {turn.role === 'assistant' && turn.structured && turn.structured.visuals.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
                  {turn.structured.visuals.map((vis) => {
                    if (vis.kind === 'kpi_strip' && vis.kpis && vis.kpis.length > 0) {
                      return (
                        <div
                          key={vis.id}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                            gap: 6,
                            padding: 8,
                            borderRadius: 8,
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                          }}
                        >
                          {vis.kpis.map((k) => {
                            const accent =
                              k.status === 'good'
                                ? '#047857'
                                : k.status === 'watch'
                                  ? '#b45309'
                                  : k.status === 'bad'
                                    ? '#b91c1c'
                                    : '#0f172a';
                            return (
                              <div key={k.label} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '6px 8px' }}>
                                <div style={{ fontSize: '0.68rem', color: '#64748b' }}>{k.label}</div>
                                <div style={{ fontSize: '0.86rem', fontWeight: 700, color: accent, fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    }
                    if (vis.kind === 'comparison_table' && vis.columns && vis.rows && vis.rows.length > 0) {
                      return (
                        <div
                          key={vis.id}
                          style={{
                            borderRadius: 8,
                            border: '1px solid #e2e8f0',
                            background: '#fff',
                            overflow: 'hidden',
                          }}
                        >
                          <div style={{ padding: '6px 8px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '0.72rem', fontWeight: 700, color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
                            <span>{vis.title}</span>
                            {vis.subtitle && <span style={{ fontWeight: 500, color: '#64748b' }}>{vis.subtitle}</span>}
                          </div>
                          <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                                  {vis.columns.map((c) => (
                                    <th key={c.key} style={{ padding: '5px 6px', textAlign: c.format === 'text' ? 'left' : 'right', color: '#475569', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                      {c.label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {vis.rows.map((r, rIdx) => (
                                  <tr key={rIdx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    {vis.columns!.map((c) => {
                                      const raw = r[c.key];
                                      let display = '—';
                                      if (raw !== null && raw !== undefined && raw !== '') {
                                        if (c.format === 'currency') {
                                          const num = Number(raw);
                                          display = Number.isFinite(num) ? `${Math.round(num).toLocaleString('vi-VN')} ₫` : String(raw);
                                        } else if (c.format === 'percent') {
                                          const num = Number(raw);
                                          display = Number.isFinite(num) ? `${(Math.abs(num) <= 2 ? num * 100 : num).toFixed(1)}%` : String(raw);
                                        } else if (c.format === 'number') {
                                          const num = Number(raw);
                                          display = Number.isFinite(num) ? num.toLocaleString('vi-VN') : String(raw);
                                        } else {
                                          display = String(raw);
                                        }
                                      }
                                      return (
                                        <td
                                          key={c.key}
                                          style={{
                                            padding: '5px 6px',
                                            textAlign: c.format === 'text' ? 'left' : 'right',
                                            fontVariantNumeric: 'tabular-nums',
                                            color: '#0f172a',
                                            maxWidth: c.format === 'text' ? 150 : undefined,
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                          }}
                                          title={display}
                                        >
                                          {display}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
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

              {turn.toolCalls && turn.toolCalls.length > 0 && (
                <details className="v7-tool-trace" style={{ marginTop: 6 }}>
                  <summary style={{ fontSize: '0.72rem', color: '#64748b', cursor: 'pointer' }}>
                    Nguồn dữ liệu đã đối chiếu ({turn.toolCalls.length} truy vấn)
                  </summary>
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div className="v8-tool-pills">
                      {turn.toolCalls.map((tc, i) => (
                        <span
                          key={`${tc.toolName}_${i}`}
                          className={`v8-tool-pill ${tc.ok ? 'is-ok' : 'is-err'}`}
                          title={`${tc.toolName} (${tc.durationMs}ms): ${tc.summary}`}
                        >
                          {TOOL_LABELS_VI[tc.toolName] ?? tc.toolName} · {tc.durationMs}ms
                        </span>
                      ))}
                    </div>
                    {turn.toolCalls.map((tc, i) => (
                      <div key={`${tc.toolName}_detail_${i}`} style={{ fontSize: '0.7rem', color: '#475569' }}>
                        <code>{tc.toolName}</code> ({tc.durationMs}ms) — {tc.summary}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {isLastAssistant && turn.followUpPrompts && turn.followUpPrompts.length > 0 && !busy && (
                <div className="v8-followups">
                  <span className="v8-followup-label">Đào sâu tiếp theo</span>
                  {turn.followUpPrompts.map((fp) => (
                    <button key={fp} type="button" className="v8-followup-chip" onClick={() => void sendMessage(fp)}>
                      → {fp}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {busy && (
          <div className="v8-ai-thinking" role="status">
            <span className="v8-ai-pulse" aria-hidden="true" />
            <span>{thinkingMessages[thinkingStep]}</span>
          </div>
        )}
      </div>

      {/* Multiline Input Composer */}
      <form
        className="v7-copilot-form"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage(input);
            }
          }}
          placeholder="Hỏi về Giá C3, PL, Ads hoặc gõ yêu cầu… (Enter gửi)"
          disabled={busy}
        />
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !input.trim()} aria-label={t('copilot.send')}>
          <PiPaperPlaneTilt aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}
