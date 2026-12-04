export function marcomAnalyticsUrl(value: string | undefined, adportHost: string | null = null): string | null {
  if (!value || value !== value.trim() || !adportHost) return null;
  try {
    const url = new URL(value);
    // Host-only session cookies are scoped by hostname, including across ports.
    if (new URL(`http://${adportHost}`).hostname === url.hostname) return null;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export type MarcomAnalyticsStatus = {
  state: 'not_configured' | 'unavailable' | 'ready';
  origin: string | null;
  detail: string;
};

export async function getMarcomAnalyticsStatus(origin: string | null): Promise<MarcomAnalyticsStatus> {
  if (!origin) return { state: 'not_configured', origin: null, detail: 'The analytics origin is not configured.' };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(`${origin}/healthz`, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) return { state: 'unavailable', origin, detail: `Analytics returned HTTP ${response.status}.` };
    const payload = await response.json() as { service?: string; contract?: string; status?: string };
    if (payload.service !== 'marcom-analytics' || payload.contract !== 'reporting-v1' || payload.status !== 'ok') {
      return { state: 'unavailable', origin, detail: 'Analytics responded without the expected reporting contract.' };
    }
    return { state: 'ready', origin, detail: 'Reporting contract is reachable. Sign in to MarCom Analytics separately.' };
  } catch {
    return { state: 'unavailable', origin, detail: 'Analytics is unavailable from the Adport server.' };
  } finally {
    clearTimeout(timeout);
  }
}
