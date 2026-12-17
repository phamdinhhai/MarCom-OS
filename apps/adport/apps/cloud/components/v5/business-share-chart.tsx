'use client';

import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { businessMetricValue } from '@/lib/cloud/business-report';

type Slice = { name: string; value: unknown; color?: string };
const COLORS = ['#2563eb', '#d97706', '#059669', '#7c3aed', '#db2777', '#0891b2'];
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

export function BusinessShareChart({ title, metric, slices, currency = 'VND' }: {
  title: string;
  metric: string;
  slices: Slice[];
  currency?: string;
}) {
  const invalid = slices.some(({ value }) => typeof value !== 'number' || !Number.isFinite(value) || value < 0);
  const data = slices
    .map(({ name, value, color }, index) => ({ name, value: typeof value === 'number' ? value : 0, color: color ?? COLORS[index % COLORS.length] }))
    .filter(({ value }) => value > 0);
  const total = data.reduce((sum, slice) => sum + slice.value, 0);

  return (
    <figure className="business-chart business-share-chart" aria-label={title}>
      <figcaption><strong>{title}</strong></figcaption>
      {invalid || total <= 0 ? (
        <p className="empty">Chưa đủ dữ liệu phù hợp để tính tỷ trọng.</p>
      ) : (
        <div className="business-share-body">
          <div className="business-share-plot" aria-hidden="true">
            <ResponsiveContainer width="100%" height={180} initialDimension={{ width: 180, height: 180 }}>
              <PieChart accessibilityLayer={false}>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius={49} outerRadius={78} isAnimationActive={false}>
                  {data.map((slice, index) => <Cell key={index} fill={slice.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul>
            {data.map((slice, index) => (
              <li key={index}>
                <i style={{ backgroundColor: slice.color }} aria-hidden="true" />
                <span>{slice.name}</span>
                <strong>{businessMetricValue(metric, slice.value, currency)} · {percent.format(slice.value / total)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
