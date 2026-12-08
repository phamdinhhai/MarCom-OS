'use client';

import { useState } from 'react';
import type { AiWorkspaceSettings } from '@/lib/cloud/ai-settings-store';
import { useLocale } from '@/lib/i18n/vi';

interface ModelOption {
  readonly id: string;
  readonly label: string;
  readonly tier: string;
  readonly inputPer1MUsd: number;
  readonly outputPer1MUsd: number;
}

export function AiSettingsClient({
  initialSettings,
  providers,
}: {
  initialSettings: AiWorkspaceSettings;
  providers: { openaiConfigured: boolean; anthropicConfigured: boolean; models: readonly ModelOption[] };
}) {
  const { locale, setLocale } = useLocale();
  const [fastModel, setFastModel] = useState(initialSettings.fastModel);
  const [reasoningModel, setReasoningModel] = useState(initialSettings.reasoningModel);
  const [dailyBriefing, setDailyBriefing] = useState(initialSettings.dailyBriefingEnabled);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch('/api/marcom/v6/optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'ai_settings_save',
          settings: {
            fastModel,
            reasoningModel,
            dailyBriefingEnabled: dailyBriefing,
            defaultLocale: locale,
          },
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Không thể lưu cấu hình AI.');
      setNotice('Đã lưu cấu hình mô hình AI, ngôn ngữ mặc định và lịch bản tin chủ động.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu thất bại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: '1rem' }}>Cấu hình Mô hình AI, Chi phí &amp; Ngôn ngữ (V7.0)</h2>
        <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
          Tách biệt mô hình tóm tắt nhanh và phân tích chuyên sâu; toàn bộ tính toán số liệu chạy tất định bên ngoài LLM.
        </p>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: '0.8rem' }}>
        <span>OpenAI API: <strong style={{ color: providers.openaiConfigured ? '#047857' : '#b45309' }}>{providers.openaiConfigured ? 'Đã kết nối sẵn sàng' : 'Chưa cấu hình khóa'}</strong></span>
        <span>Anthropic API: <strong style={{ color: providers.anthropicConfigured ? '#047857' : '#64748b' }}>{providers.anthropicConfigured ? 'Có khóa môi trường' : 'Chưa cấu hình'}</strong></span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <label style={{ fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
          Mô hình tóm tắt &amp; trả lời nhanh
          <select value={fastModel} onChange={(e) => setFastModel(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
            {providers.models.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </label>
        <label style={{ fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
          Mô hình phân tích chuyên sâu
          <select value={reasoningModel} onChange={(e) => setReasoningModel(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
            {providers.models.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </label>
        <label style={{ fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
          Ngôn ngữ giao diện mặc định
          <select value={locale} onChange={(e) => setLocale(e.target.value as 'vi' | 'en')} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
            <option value="vi">Tiếng Việt (Mặc định)</option>
            <option value="en">English (Phụ)</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={dailyBriefing} onChange={(e) => setDailyBriefing(e.target.checked)} />
        <span>Bật Bản tin Marketing chủ động hàng ngày trong bộ lập lịch (chạy tất định, tối đa 1 lần/ngày, không gọi LLM mỗi vòng tick)</span>
      </label>
      {notice && <div style={{ fontSize: '0.8rem', color: '#047857' }}>{notice}</div>}
      {error && <div style={{ fontSize: '0.8rem', color: '#b91c1c' }}>{error}</div>}
      <div>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Đang lưu...' : 'Lưu cấu hình AI & Ngôn ngữ'}
        </button>
      </div>
    </section>
  );
}
