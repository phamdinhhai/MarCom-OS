'use client';

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { businessMetricUnit, businessMetricValue } from '@/lib/cloud/business-report';

type Slice = { name: string; value: unknown; color?: string };
const COLORS = ['#2563eb', '#ea580c', '#059669', '#7c3aed', '#db2777', '#0891b2'];
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

function compactTotal(metric: string, total: number, currency: string): string {
  const unit = businessMetricUnit(metric);
  if (unit.startsWith('VND')) {
    if (Math.abs(total) >= 1_000_000_000) return `${(total / 1_000_000_000).toFixed(2).replace('.', ',')} tỷ`;
    if (Math.abs(total) >= 1_000_000) return `${(total / 1_000_000).toFixed(1).replace('.', ',')} tr`;
    if (Math.abs(total) >= 1_000) return `${Math.round(total / 1_000)}k`;
  }
  return businessMetricValue(metric, total, currency);
}

export function BusinessShareChart({ title, metric, slices, currency = 'VND' }: {
  title: string;
  metric: string;
  slices: Slice[];
  currency?: string;
}) {
  const invalid = slices.some(({ value }) => typeof value !== 'number' || !Number.isFinite(value) || value < 0);
  const data = slices
    .map(({ name, value, color }, index) => ({
      name,
      value: typeof value === 'number' ? value : 0,
      color: color ?? COLORS[index % COLORS.length],
    }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value);
  const total = data.reduce((sum, slice) => sum + slice.value, 0);

  return (
    <figure className="business-chart business-share-chart" aria-label={title}>
      <figcaption className="business-share-head">
        <strong>{title}</strong>
        {!invalid && total > 0 && (
          <span className="business-share-total-pill">{businessMetricValue(metric, total, currency)}</span>
        )}
      </figcaption>
      {invalid || total <= 0 ? (
        <p className="empty">Chưa đủ dữ liệu phù hợp để tính tỷ trọng.</p>
      ) : (
        <div className="business-share-body">
          <div className="business-share-plot">
            <ResponsiveContainer width="100%" height={184} initialDimension={{ width: 184, height: 184 }}>
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={54}
                  outerRadius={80}
                  paddingAngle={data.length > 1 ? 2 : 0}
                  stroke="#ffffff"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {data.map((slice, index) => (
                    <Cell key={index} fill={slice.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: unknown, name: unknown) => {
                    const numVal = typeof value === 'number' ? value : Number(value ?? 0);
                    return [
                      `${businessMetricValue(metric, numVal, currency)} (${percent.format(total > 0 ? numVal / total : 0)})`,
                      String(name ?? ''),
                    ];
                  }}
                  contentStyle={{
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.12)',
                    fontSize: '0.78rem',
                    padding: '6px 10px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="business-share-center" aria-hidden="true">
              <span>Tổng</span>
              <strong>{compactTotal(metric, total, currency)}</strong>
            </div>
          </div>
          <ul className="business-share-legend">
            {data.map((slice, index) => (
              <li key={index}>
                <i style={{ backgroundColor: slice.color }} aria-hidden="true" />
                <span className="business-share-name" title={slice.name}>{slice.name}</span>
                <strong className="business-share-val">{businessMetricValue(metric, slice.value, currency)}</strong>
                <span className="business-share-pct">{percent.format(slice.value / total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
