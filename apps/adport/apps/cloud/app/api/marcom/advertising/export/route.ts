import { NextResponse } from 'next/server';
import { sessionPrincipal } from '@/lib/cloud/auth';
import { marcomAnalyticsUrl, marcomTenantIdForOrganization } from '@/lib/marcom-analytics';
import { HttpError, apiError, noStoreJson } from '@/lib/http';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const principal = await sessionPrincipal();
    if (!['owner', 'admin', 'member'].includes(principal.role ?? '')) {
      return noStoreJson({ error: 'Operator or owner access required for report export.' }, 403);
    }

    const origin = marcomAnalyticsUrl(process.env.MARCOM_ANALYTICS_ORIGIN, request.headers.get('host'));
    const token = process.env.MARCOM_REPORTING_TOKEN?.trim();
    const mappedTenantId = marcomTenantIdForOrganization(principal.organizationId, process.env.MARCOM_REPORTING_TENANT_MAP);
    if (!origin || !token || !mappedTenantId) {
      return noStoreJson({ error: 'MarCom Data Engine reporting export is not configured.' }, 503);
    }

    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') ?? from;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      return noStoreJson({ error: 'Valid YYYY-MM-DD from and to dates are required.' }, 400);
    }

    const query = new URLSearchParams({ tenant: mappedTenantId, from, to, download: 'csv' });
    for (const key of ['platform', 'account', 'search', 'source_type'] as const) {
      const val = url.searchParams.get(key)?.trim();
      if (val) query.set(key, val);
    }

    const upstream = await fetch(`${origin}/reporting/advertising?${query}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!upstream.ok) {
      return noStoreJson({ error: `Advertising export failed (HTTP ${upstream.status}).` }, upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502);
    }
    const csvBody = await upstream.text();
    return new NextResponse(csvBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="marcom-advertising-${from}-to-${to}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof HttpError) return apiError(error, error.status);
    return noStoreJson({ error: 'Failed to export advertising report.' }, 502);
  }
}
