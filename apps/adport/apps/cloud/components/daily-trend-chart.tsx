import type { MarcomDailyTrendPoint } from '@/lib/marcom-analytics';

function compactMoney(value: number, currency: string): string {
  if (currency === 'VND') {
    if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B ₫`;
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M ₫`;
    if (value >= 1_000) return `${Math.round(value / 1_000)}k ₫`;
    return `${Math.round(value)} ₫`;
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export function DailyTrendChart({
  points,
  currency,
  height = 200,
}: {
  points: MarcomDailyTrendPoint[];
  currency: string;
  height?: number;
}) {
  if (!points.length) {
    return <p className="empty">No daily advertiser metrics recorded for this date window.</p>;
  }

  const width = 880;
  const padLeft = 64;
  const padRight = 50;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxSpend = Math.max(...points.map(p => p.spend ?? 0), 1);
  const maxConv = Math.max(...points.map(p => p.platform_conversions ?? 0), 1);

  const step = plotW / Math.max(points.length, 1);
  const barW = Math.max(4, Math.min(26, step * 0.62));

  const convPolyline = points
    .map((p, i) => {
      if (p.platform_conversions == null) return null;
      const x = padLeft + i * step + step / 2;
      const y = padTop + plotH - (p.platform_conversions / maxConv) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '0.4rem', fontSize: '0.78rem', color: 'var(--muted)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#ea580c', display: 'inline-block' }} />
          Daily Spend ({currency})
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
          <span style={{ width: 10, height: 3, borderRadius: 2, background: '#0f766e', display: 'inline-block' }} />
          Platform Conversions
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '0.75rem' }}>
          {points.length} day(s) with real synced metrics
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Daily advertising spend and platform conversions chart"
        style={{ width: '100%', minWidth: 520, height: 'auto', display: 'block' }}
      >
        {[0, 0.5, 1].map(frac => {
          const y = padTop + plotH - frac * plotH;
          return (
            <g key={frac}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="#e5e7eb" strokeWidth="1" />
              <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#6b7280">
                {compactMoney(maxSpend * frac, currency)}
              </text>
              <text x={width - padRight + 8} y={y + 4} textAnchor="start" fontSize="10" fill="#0f766e">
                {Math.round(maxConv * frac)}
              </text>
            </g>
          );
        })}

        {points.map((p, i) => {
          const cx = padLeft + i * step + step / 2;
          const spend = p.spend ?? 0;
          const barH = (spend / maxSpend) * plotH;
          const y = padTop + plotH - barH;
          return (
            <g key={p.date}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={Math.max(1, barH)}
                rx="2.5"
                fill="#ea580c"
                fillOpacity="0.82"
              >
                <title>
                  {`${p.date} · Spend: ${compactMoney(spend, currency)} · Conv: ${p.platform_conversions ?? 'Unknown'} · Clicks: ${p.clicks ?? 'Unknown'}`}
                </title>
              </rect>
              {i % labelEvery === 0 || i === points.length - 1 ? (
                <text x={cx} y={height - 8} textAnchor="middle" fontSize="10" fill="#6b7280">
                  {p.date.slice(5)}
                </text>
              ) : null}
            </g>
          );
        })}

        {convPolyline ? (
          <polyline
            fill="none"
            stroke="#0f766e"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={convPolyline}
          />
        ) : null}

        {points.map((p, i) => {
          if (p.platform_conversions == null) return null;
          const cx = padLeft + i * step + step / 2;
          const cy = padTop + plotH - (p.platform_conversions / maxConv) * plotH;
          return (
            <circle key={`c-${p.date}`} cx={cx} cy={cy} r="3" fill="#0f766e">
              <title>{`${p.date} · Conversions: ${p.platform_conversions}`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}
