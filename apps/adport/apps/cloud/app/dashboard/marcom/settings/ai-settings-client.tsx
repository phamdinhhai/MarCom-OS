'use client';

import { useState } from 'react';
import { useLocale } from '@/lib/i18n/vi';
import type {
  AiCapabilityCheck,
  AiProviderKind,
  AiTaskRouting,
  PublicAiProfileSummary,
} from '@/lib/cloud/ai-provider-hub';

interface EnvCandidate {
  provider: AiProviderKind;
  envVarName: string;
  available: boolean;
  alreadyActivated: boolean;
}

interface ProviderCatalogItem {
  label: string;
  defaultBaseUrl: string;
  suggestedModels: Array<{ id: string; label: string; inputPer1MUsd: number; outputPer1MUsd: number }>;
  requiresApiKey: boolean;
  notes: string;
}

export interface AiHubClientData {
  configured: boolean;
  enabledProfileCount: number;
  profiles: PublicAiProfileSummary[];
  routing: AiTaskRouting;
  dailyBriefingEnabled: boolean;
  dailyBriefingHourUtc: number;
  defaultLocale: 'vi' | 'en';
  envCandidates: EnvCandidate[];
  providerCatalog: Record<AiProviderKind, ProviderCatalogItem>;
  updatedAt: string;
}

const PROVIDER_ORDER: AiProviderKind[] = ['openai', 'anthropic', 'gemini', 'openrouter', 'openai_compatible'];

export function AiSettingsClient({ initialHub }: { initialHub: AiHubClientData }) {
  const { setLocale } = useLocale();
  const [hub, setHub] = useState<AiHubClientData>(initialHub);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // New / Edit Profile form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [provider, setProvider] = useState<AiProviderKind>('openai');
  const [displayName, setDisplayName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(initialHub.providerCatalog.openai.defaultBaseUrl);
  const [modelId, setModelId] = useState(initialHub.providerCatalog.openai.suggestedModels[0]?.id ?? 'gpt-4o-mini');
  const [timeoutMs, setTimeoutMs] = useState(45000);
  const [maxOutputTokens, setMaxOutputTokens] = useState(1600);
  const [showAddForm, setShowAddForm] = useState(false);

  // Per-profile transient state
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});

  // Task routing state
  const [routing, setRouting] = useState<AiTaskRouting>(initialHub.routing);
  const [dailyBriefingEnabled, setDailyBriefingEnabled] = useState(initialHub.dailyBriefingEnabled);
  const [defaultLocale, setDefaultLocale] = useState<'vi' | 'en'>(initialHub.defaultLocale);

  const cat = hub.providerCatalog[provider];

  const onSelectProvider = (next: AiProviderKind) => {
    setProvider(next);
    const nextCat = hub.providerCatalog[next];
    setBaseUrl(nextCat.defaultBaseUrl);
    setModelId(nextCat.suggestedModels[0]?.id ?? '');
  };

  const startEdit = (p: PublicAiProfileSummary) => {
    setEditingId(p.id);
    setProvider(p.provider);
    setDisplayName(p.displayName);
    setApiKey('');
    setBaseUrl(p.baseUrl);
    setModelId(p.modelId);
    setTimeoutMs(p.timeoutMs);
    setMaxOutputTokens(p.maxOutputTokens);
    setShowAddForm(true);
    setErrMsg(null);
    setStatusMsg(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setProvider('openai');
    setDisplayName('');
    setApiKey('');
    setBaseUrl(hub.providerCatalog.openai.defaultBaseUrl);
    setModelId(hub.providerCatalog.openai.suggestedModels[0]?.id ?? 'gpt-4o-mini');
    setTimeoutMs(45000);
    setMaxOutputTokens(1600);
  };

  const saveProfile = async () => {
    setBusy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ai_profile_upsert',
          profile: {
            id: editingId,
            displayName: displayName.trim() || `${cat.label} (${modelId})`,
            provider,
            authSource: 'owner_vault',
            apiKey: apiKey.trim() || null,
            baseUrl: baseUrl.trim(),
            modelId: modelId.trim(),
            timeoutMs,
            maxOutputTokens,
            enabled: true,
          },
        }),
      });
      const body = (await res.json()) as { ok?: boolean; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub) throw new Error(body.error || 'Không thể lưu hồ sơ AI.');
      setHub(body.hub);
      setRouting(body.hub.routing);
      setStatusMsg('Đã mã hóa API Key (AES-256-GCM) và lưu hồ sơ AI. Hãy bấm "Kiểm tra kết nối" để xác minh năng lực gọi công cụ.');
      resetForm();
      setShowAddForm(false);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi lưu hồ sơ AI.');
    } finally {
      setBusy(false);
    }
  };

  const activateEnvProfile = async (cand: EnvCandidate) => {
    setBusy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const c = hub.providerCatalog[cand.provider];
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ai_profile_upsert',
          profile: {
            displayName: `${c.label} (Khóa môi trường ${cand.envVarName})`,
            provider: cand.provider,
            authSource: 'env_activated',
            envVarName: cand.envVarName,
            baseUrl: c.defaultBaseUrl,
            modelId: c.suggestedModels[0]?.id ?? 'gpt-4o-mini',
            enabled: true,
          },
        }),
      });
      const body = (await res.json()) as { ok?: boolean; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub) throw new Error(body.error || 'Không thể kích hoạt khóa môi trường.');
      setHub(body.hub);
      setRouting(body.hub.routing);
      setStatusMsg(`Đã kích hoạt chủ động hồ sơ ${c.label} từ ${cand.envVarName}.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi kích hoạt khóa môi trường.');
    } finally {
      setBusy(false);
    }
  };

  const toggleProfileEnabled = async (p: PublicAiProfileSummary) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ai_profile_upsert',
          profile: {
            id: p.id,
            displayName: p.displayName,
            provider: p.provider,
            authSource: p.authSource,
            envVarName: p.envVarName,
            baseUrl: p.baseUrl,
            modelId: p.modelId,
            enabled: !p.enabled,
          },
        }),
      });
      const body = (await res.json()) as { ok?: boolean; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub) throw new Error(body.error || 'Không thể đổi trạng thái.');
      setHub(body.hub);
      setRouting(body.hub.routing);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi cập nhật.');
    } finally {
      setBusy(false);
    }
  };

  const removeProfile = async (id: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'ai_profile_delete', profileId: id }),
      });
      const body = (await res.json()) as { ok?: boolean; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub) throw new Error(body.error || 'Không thể xóa hồ sơ.');
      setHub(body.hub);
      setRouting(body.hub.routing);
      setStatusMsg('Đã ngắt kết nối và xóa hồ sơ AI khỏi vault.');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi xóa hồ sơ.');
    } finally {
      setBusy(false);
    }
  };

  const verifyProfile = async (id: string) => {
    setVerifyingId(id);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'ai_profile_verify', profileId: id }),
      });
      const body = (await res.json()) as { ok?: boolean; check?: AiCapabilityCheck; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub || !body.check) throw new Error(body.error || 'Kiểm tra kết nối thất bại.');
      setHub(body.hub);
      if (body.check.agentCapable) {
        setStatusMsg(`Xác minh thành công (${body.check.latencyMs}ms): Đạt Xác thực + Sinh văn bản + Gọi công cụ (Sẵn sàng cho MarCom AI Agent).`);
      } else {
        setErrMsg(`Kiểm tra chưa đạt đủ năng lực Agent: ${body.check.errorMessage || 'Không rõ lỗi'}${body.check.remediation ? ` — ${body.check.remediation}` : ''}`);
      }
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi kiểm tra kết nối.');
    } finally {
      setVerifyingId(null);
    }
  };

  const discoverModels = async (id: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'ai_profile_models', profileId: id }),
      });
      const body = (await res.json()) as { models?: string[]; source?: string; note?: string; error?: string };
      if (!res.ok) throw new Error(body.error || 'Không tải được danh sách model.');
      setDiscoveredModels((prev) => ({ ...prev, [id]: body.models ?? [] }));
      setStatusMsg(body.note || `Đã tải ${body.models?.length ?? 0} model khả dụng từ nhà cung cấp.`);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi tải danh sách model.');
    } finally {
      setBusy(false);
    }
  };

  const saveRouting = async () => {
    setBusy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ai_routing_save',
          routing,
          dailyBriefingEnabled,
          defaultLocale,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; hub?: AiHubClientData; error?: string };
      if (!res.ok || !body.hub) throw new Error(body.error || 'Không thể lưu định tuyến AI.');
      setHub(body.hub);
      setLocale(defaultLocale);
      setStatusMsg('Đã lưu phân bổ mô hình AI theo tác vụ & ngôn ngữ giao diện.');
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Lỗi lưu định tuyến.');
    } finally {
      setBusy(false);
    }
  };

  const enabledProfiles = hub.profiles.filter((p) => p.enabled);
  const availableEnvUnactivated = hub.envCandidates.filter((c) => c.available && !c.alreadyActivated);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header & Provider Status */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Trung tâm Nhà cung cấp AI (Do Chủ sở hữu kiểm soát)</h2>
              <span
                style={{
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: hub.configured ? '#ecfdf5' : '#fef3c7',
                  color: hub.configured ? '#047857' : '#b45309',
                  border: `1px solid ${hub.configured ? '#a7f3d0' : '#fde68a'}`,
                }}
              >
                {hub.configured ? `Đang bật ${hub.enabledProfileCount} hồ sơ AI` : 'Chưa kích hoạt AI'}
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#64748b' }}>
              Hỗ trợ OpenAI, Anthropic (Claude), Google Gemini, OpenRouter và Local AI. API Key được mã hóa AES-256-GCM phía máy chủ, không bao giờ gửi về trình duyệt hay tự kích hoạt khóa môi trường khi chưa có sự đồng ý.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              resetForm();
              setShowAddForm((v) => !v);
            }}
          >
            {showAddForm ? 'Đóng biểu mẫu' : '+ Thêm nhà cung cấp AI'}
          </button>
        </div>

        {statusMsg && (
          <div style={{ marginTop: 12, padding: '8px 12px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: '0.82rem' }}>
            {statusMsg}
          </div>
        )}
        {errMsg && (
          <div style={{ marginTop: 12, padding: '8px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.82rem' }}>
            {errMsg}
          </div>
        )}

        {/* Environment credential disclosure (never auto-activated!) */}
        {availableEnvUnactivated.length > 0 && (
          <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#f8fafc', border: '1px dashed #cbd5e1', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              Phát hiện khóa môi trường trên máy chủ (đang TẮT mặc định — không tự dùng cho tới khi bạn kích hoạt):
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {availableEnvUnactivated.map((c) => (
                <button
                  key={c.envVarName}
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={busy}
                  onClick={() => void activateEnvProfile(c)}
                >
                  Kích hoạt {hub.providerCatalog[c.provider].label} ({c.envVarName})
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Add / Edit Profile Form */}
        {showAddForm && (
          <div style={{ marginTop: 14, padding: 14, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 10 }}>
              {editingId ? 'Cập nhật hồ sơ AI' : 'Kết nối nhà cung cấp AI mới'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                Nhà cung cấp
                <select className="v5-select" value={provider} onChange={(e) => onSelectProvider(e.target.value as AiProviderKind)}>
                  {PROVIDER_ORDER.map((k) => (
                    <option key={k} value={k}>{hub.providerCatalog[k].label}</option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                Tên hiển thị hồ sơ
                <input
                  className="v5-input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={`Ví dụ: ${cat.label} chính`}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                API Key {editingId ? '(để trống nếu giữ khóa cũ)' : cat.requiresApiKey ? '(bắt buộc)' : '(tùy chọn cho Local AI)'}
                <input
                  className="v5-input"
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-..."
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                Model ID (chọn gợi ý hoặc nhập tay)
                <input
                  className="v5-input"
                  list={`ai-models-${provider}`}
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  placeholder="gpt-4o-mini / claude-3-5-haiku-latest / gemini-2.5-flash"
                />
                <datalist id={`ai-models-${provider}`}>
                  {cat.suggestedModels.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </datalist>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                Base URL
                <input
                  className="v5-input"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
                Giới hạn token phản hồi
                <input
                  className="v5-input"
                  type="number"
                  min={256}
                  max={8192}
                  value={maxOutputTokens}
                  onChange={(e) => setMaxOutputTokens(Number(e.target.value || 1600))}
                />
              </label>
            </div>
            <p style={{ margin: '8px 0 10px', fontSize: '0.76rem', color: '#64748b' }}>{cat.notes}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void saveProfile()}>
                {busy ? 'Đang lưu...' : editingId ? 'Lưu cập nhật' : 'Lưu vào kho mã hóa'}
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { resetForm(); setShowAddForm(false); }}>
                Hủy
              </button>
            </div>
          </div>
        )}

        {/* Saved Profiles List */}
        <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {hub.profiles.length === 0 ? (
            <div style={{ padding: '14px 16px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', fontSize: '0.82rem', color: '#92400e' }}>
              Chưa có hồ sơ AI nào được lưu. Bấm <strong>+ Thêm nhà cung cấp AI</strong> (hoặc kích hoạt khóa môi trường phía trên) để mở khóa MarCom AI Agent.
            </div>
          ) : (
            hub.profiles.map((p) => {
              const v = p.lastVerification;
              const models = discoveredModels[p.id];
              return (
                <div key={p.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: p.enabled ? '#fff' : '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{p.displayName}</strong>
                        <span className="v5-pill">{hub.providerCatalog[p.provider]?.label ?? p.provider}</span>
                        <code style={{ fontSize: '0.76rem', background: '#f1f5f9', padding: '1px 6px', borderRadius: 4 }}>{p.modelId}</code>
                        <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          {p.apiKeyHint ? `Khóa: ${p.apiKeyHint}` : 'Không yêu cầu khóa'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>
                        Endpoint: {p.baseUrl}
                        {v && (
                          <>
                            {' · '}
                            <strong style={{ color: v.agentCapable ? '#047857' : '#b45309' }}>
                              {v.agentCapable ? `Đạt Agent (${v.latencyMs}ms)` : v.completionOk ? 'Chỉ sinh văn bản (Thiếu Tool Calling)' : 'Lỗi kết nối'}
                            </strong>
                            {' · '}Xác thực: {v.authOk ? 'Đạt' : 'Lỗi'} · Completion: {v.completionOk ? 'Đạt' : 'Lỗi'} · Tool Calling: {v.toolCallingOk ? 'Đạt' : 'Chưa đạt'}
                          </>
                        )}
                      </div>
                      {v?.errorMessage && (
                        <div style={{ marginTop: 4, fontSize: '0.75rem', color: '#b91c1c' }}>
                          {v.errorMessage} {v.remediation ? `(${v.remediation})` : ''}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={verifyingId === p.id || busy}
                        onClick={() => void verifyProfile(p.id)}
                      >
                        {verifyingId === p.id ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void discoverModels(p.id)}>
                        Tải model
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => startEdit(p)}>
                        Sửa
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void toggleProfileEnabled(p)}>
                        {p.enabled ? 'Tạm tắt' : 'Bật lại'}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" style={{ color: '#b91c1c' }} disabled={busy} onClick={() => void removeProfile(p.id)}>
                        Xóa
                      </button>
                    </div>
                  </div>
                  {models && models.length > 0 && (
                    <div style={{ marginTop: 8, fontSize: '0.75rem', color: '#475569' }}>
                      Model khả dụng ({models.length}): {models.slice(0, 12).join(', ')}{models.length > 12 ? '…' : ''}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Task Routing & Workspace Preferences */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 18 }}>
        <h2 style={{ margin: '0 0 4px', fontSize: '1.02rem', fontWeight: 700 }}>Phân bổ Mô hình theo Tác vụ & Tùy chọn Không gian làm việc</h2>
        <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#64748b' }}>
          Hệ thống chỉ sử dụng đúng hồ sơ bạn gán; tuyệt đối không tự chuyển nhà cung cấp âm thầm nếu bạn không chọn hồ sơ dự phòng.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {(
            [
              ['fastCopilot', 'AI Agent phản hồi nhanh'],
              ['deepAnalysis', 'Phân tích chuyên sâu'],
              ['optimization', 'Đề xuất tối ưu quảng cáo'],
              ['creativeAnalysis', 'Phân tích nội dung Creative'],
              ['dailyBriefing', 'Bản tin Marketing hàng ngày'],
              ['approvedFallbackProfileId', 'Hồ sơ dự phòng (tùy chọn)'],
            ] as const
          ).map(([slot, label]) => (
            <label key={slot} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
              {label}
              <select
                className="v5-select"
                value={routing[slot] ?? ''}
                onChange={(e) => setRouting((prev) => ({ ...prev, [slot]: e.target.value || null }))}
              >
                <option value="">{slot === 'approvedFallbackProfileId' ? 'Tắt (Không tự chuyển)' : 'Mặc định theo hồ sơ đang bật'}</option>
                {enabledProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} · {p.modelId}
                  </option>
                ))}
              </select>
            </label>
          ))}

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', fontWeight: 600 }}>
            Ngôn ngữ giao diện mặc định
            <select
              className="v5-select"
              value={defaultLocale}
              onChange={(e) => setDefaultLocale(e.target.value === 'en' ? 'en' : 'vi')}
            >
              <option value="vi">Tiếng Việt (Mặc định)</option>
              <option value="en">English (Phụ)</option>
            </select>
          </label>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: '0.82rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={dailyBriefingEnabled}
            onChange={(e) => setDailyBriefingEnabled(e.target.checked)}
          />
          Bật Bản tin Marketing chủ động hàng ngày trong bộ lập lịch (tính tất định, không gọi LLM mỗi vòng)
        </label>

        <div style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void saveRouting()}>
            {busy ? 'Đang lưu...' : 'Lưu phân bổ AI & Tùy chọn'}
          </button>
        </div>
      </section>
    </div>
  );
}
