import { describe, expect, it } from 'vitest';
import { marcomAnalyticsUrl } from '@/lib/marcom-analytics';

describe('MarCom Analytics navigation', () => {
  it.each(['http://127.0.0.1:4173', 'https://analytics.example.com'])('accepts the configured origin %s', (origin) => {
    expect(marcomAnalyticsUrl(origin, 'localhost:3100')).toBe(origin);
  });

  it.each([
    undefined,
    'javascript:alert(1)',
    'http://analytics.example.com',
    'https://user:password@analytics.example.com',
    'https://analytics.example.com/report',
    'https://analytics.example.com/?token=example',
    'https://analytics.example.com/#workspace',
  ])('omits invalid configuration %s', (value) => {
    expect(marcomAnalyticsUrl(value, 'localhost:3100')).toBeNull();
  });

  it('omits the link when host-only sessions would share a hostname', () => {
    expect(marcomAnalyticsUrl('http://127.0.0.1:4173', '127.0.0.1:3100')).toBeNull();
    expect(marcomAnalyticsUrl('https://analytics.example.com', null)).toBeNull();
  });
});
