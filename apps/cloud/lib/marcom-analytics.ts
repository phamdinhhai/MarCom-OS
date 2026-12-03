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
