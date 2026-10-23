import { resolveRuntimeConfig } from '../../config/runtimeConfig';
import { setRecordScope } from '../../utils/recordNamespace';

export interface ServerAuthProfile {
  name: string; email: string; provider: 'server'; userId: string;
}
interface WebSession {
  csrfToken: string;
  user: ServerAuthProfile;
  memberships: Array<{ organizationId: string; userId: string }>;
}
let current: WebSession | null = null;
let generation = 0;
let pending: Promise<ServerAuthProfile | null> | null = null;
const listeners = new Set<() => void>();
let mutations: Promise<unknown> = Promise.resolve();
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = mutations.then(operation, operation);
  mutations = result.catch(() => undefined);
  return result;
}
export function usesServerAuthentication(): boolean {
  return import.meta.env.VITE_WORKSPACE_DATA_MODE === 'server';
}
function baseUrl(): string {
  const { config, error } = resolveRuntimeConfig();
  if (error || !config?.apiBaseUrl) throw new Error(error || 'Server authentication is not configured');
  return config.apiBaseUrl === '/' ? '' : config.apiBaseUrl;
}
export function clearLegacyAuth(): void {
  for (const key of ['demoAuth', 'demoProfile', 'difaryx_google_demo_user', 'difaryx_google_user_token']) {
    localStorage.removeItem(key);
  }
  sessionStorage.removeItem('difaryx-firebase-session:v1');
  sessionStorage.removeItem('difaryx-server-oauth-state');
  sessionStorage.removeItem('auth_redirect_to');
  window.dispatchEvent(new Event('difaryx-connected-accounts-clear'));
}
function reset(): void {
  const changed = current !== null;
  generation++; current = null; pending = null; setRecordScope(null);
  if (changed) listeners.forEach(listener => listener());
}
function commit(data: unknown, expected: number): ServerAuthProfile {
  if (generation !== expected) throw new Error('Authentication was cancelled');
  const result = data as WebSession;
  if (!result?.csrfToken || !result.user?.userId || !result.user.email || !result.user.name ||
      result.user.provider !== 'server' || !Array.isArray(result.memberships) ||
      !result.memberships.length || result.memberships.some(m => !m.organizationId || !m.userId)) {
    throw new Error('Incomplete DIFARYX session response');
  }
  current = result;
  const first = result.memberships[0];
  setRecordScope({ userId: first.userId, organizationId: first.organizationId });
  listeners.forEach(listener => listener());
  return result.user;
}
async function request(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl()}/api/v1/auth${path}`, {
    method, credentials: 'include', headers: {
      'Content-Type': 'application/json', ...(current ? { 'X-CSRF-Token': current.csrfToken } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25_000),
  });
}
export function getServerAuthProfile(): ServerAuthProfile | null { return current?.user ?? null; }
export function getSessionCsrf(): string | null { return current?.csrfToken ?? null; }
export function getSessionGeneration(): number { return generation; }
export function userIdForOrganization(id: string): string | null {
  return current?.memberships.find(m => m.organizationId === id)?.userId ?? null;
}
export function subscribeWebSession(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
export async function restoreWebSession(): Promise<ServerAuthProfile | null> {
  if (current) return current.user;
  if (pending) return pending;
  const expected = generation;
  clearLegacyAuth();
  const operation = (async () => {
    const response = await request('GET', '/session');
    if (generation !== expected) throw new Error('Authentication was cancelled');
    if (response.status === 401) { reset(); return null; }
    if (!response.ok) throw new Error('DIFARYX session could not be restored');
    return commit(await response.json(), expected);
  })();
  pending = operation;
  try { return await operation; } finally { if (pending === operation) pending = null; }
}
export async function signInServerEmail(email: string, password: string): Promise<void> {
  return serialize(async () => {
  if (!usesServerAuthentication()) throw new Error('Customer sign-in requires server mode');
  // Finish restoration before login so late restoration cannot overwrite this account.
  if (pending) await pending;
  reset(); clearLegacyAuth();
  const expected = generation;
  const response = await request('POST', '/login', { email, password });
  if (!response.ok) {
    // Only backend-controlled detail strings; provider responses are not exposed.
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === 'string' ? data.detail : 'Sign-in could not be verified');
  }
  commit(await response.json(), expected);
  });
}
export async function startGoogleLogin(): Promise<void> {
  if (!usesServerAuthentication()) throw new Error('Demo entry does not create a customer identity');
  const response = await request('POST', '/google/start');
  if (!response.ok) throw new Error('Google login is not configured for this deployment');
  const data = await response.json();
  const url = new URL(data.authorizationUrl);
  if (url.origin !== 'https://accounts.google.com') throw new Error('Invalid login redirect');
  window.location.assign(url.href);
}
export async function signOutWebSession(): Promise<void> {
  return serialize(async () => {
  // Logout must invalidate the server cookie even when this tab has not restored it yet.
  if (!current) await restoreWebSession();
  if (current) {
    const response = await request('DELETE', '/session');
    if (!response.ok && response.status !== 401) throw new Error('Server logout failed; retry before leaving this device');
  }
  reset(); clearLegacyAuth();
  });
}
export function invalidateWebSession(): void { reset(); clearLegacyAuth(); }
