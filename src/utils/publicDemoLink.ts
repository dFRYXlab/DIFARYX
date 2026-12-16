const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Optional external URL for a separately configured read-only Demo Showcase.
 * Server builds must never link their Landing CTA to a guest demo route in the
 * same artifact, so only explicit, credential-free http(s) URLs are accepted.
 */
export function resolvePublicDemoUrl(
  raw: string | undefined = import.meta.env.VITE_PUBLIC_DEMO_URL,
): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return url.href;
    return null;
  } catch {
    return null;
  }
}
