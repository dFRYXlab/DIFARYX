import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const session = (user = 'internal-a', org = 'organization-a') => ({ csrfToken: 'csrf-test',
  user: { name: 'Scientist', email: 'scientist@example.test', provider: 'server', userId: user },
  memberships: [{ userId: user, organizationId: org }] });
const reply = (data: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status,
  json: async () => data, headers: new Headers({ 'Content-Type': 'application/json' }) }) as Response;
describe('DIFARYX Web session boundary (mocked transport)', () => {
  beforeEach(() => {
    vi.resetModules(); localStorage.clear(); sessionStorage.clear();
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); vi.stubEnv('VITE_AUTH_PROVIDER', 'firebase');
    vi.stubEnv('VITE_API_BASE_URL', 'https://web.example.test');
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('window', { ...window, dispatchEvent: vi.fn(), addEventListener: vi.fn() });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('ignores and removes legacy demo/Google/Firebase credential storage', async () => {
    localStorage.setItem('demoAuth', 'true');
    localStorage.setItem('difaryx_google_demo_user', JSON.stringify({ provider: 'google' }));
    localStorage.setItem('difaryx_google_user_token', 'obsolete-test-token');
    sessionStorage.setItem('difaryx-firebase-session:v1', 'obsolete-test-token');
    vi.mocked(fetch).mockResolvedValue(reply({}, 401));
    const auth = await import('../api/webSession');
    expect(await auth.restoreWebSession()).toBeNull();
    expect(auth.getServerAuthProfile()).toBeNull();
    expect(localStorage.getItem('demoAuth')).toBeNull();
    expect(localStorage.getItem('difaryx_google_user_token')).toBeNull();
    expect(sessionStorage.getItem('difaryx-firebase-session:v1')).toBeNull();
  });
  it('uses backend login and never persists provider credentials', async () => {
    vi.mocked(fetch).mockResolvedValue(reply(session()));
    const auth = await import('../api/webSession');
    await auth.signInServerEmail('scientist@example.test', 'synthetic-test-password');
    expect(fetch).toHaveBeenCalledWith('https://web.example.test/api/v1/auth/login', expect.objectContaining({
      method: 'POST', credentials: 'include',
    }));
    expect(auth.getServerAuthProfile()?.userId).toBe('internal-a');
    expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0);
  });
  it('restores only through the backend HttpOnly session', async () => {
    vi.mocked(fetch).mockResolvedValue(reply(session()));
    const auth = await import('../api/webSession');
    await auth.restoreWebSession();
    expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({ credentials: 'include', method: 'GET' });
    expect(auth.getServerAuthProfile()?.provider).toBe('server');
  });
  it('rejects incomplete or rejected session output without inventing an identity', async () => {
    const auth = await import('../api/webSession');
    for (const response of [reply({ detail: 'Rejected' }, 401), reply({ csrfToken: 'partial' })]) {
      vi.mocked(fetch).mockResolvedValueOnce(response);
      await expect(auth.signInServerEmail('scientist@example.test', 'synthetic-test-password')).rejects.toThrow();
      expect(auth.getServerAuthProfile()).toBeNull();
    }
  });
  it('attaches cookies, CSRF and organization, but no provider bearer', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session())).mockResolvedValueOnce(reply({ ok: true }));
    const auth = await import('../api/webSession'); await auth.restoreWebSession();
    const { makeRequest } = await import('../api/client');
    await makeRequest('/api/v1/projects', { method: 'POST', organizationId: 'organization-a', body: { title: 'Owned project' } });
    const options = vi.mocked(fetch).mock.calls[1][1];
    expect(options).toMatchObject({ credentials: 'include', headers: {
      'X-CSRF-Token': 'csrf-test', 'Active-Organization': 'organization-a',
    } });
    expect(options?.headers).not.toHaveProperty('Authorization');
  });
  it('invalidates local state when the application session expires', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session())).mockResolvedValueOnce(reply({}, 401));
    const auth = await import('../api/webSession'); await auth.restoreWebSession();
    const { makeRequest } = await import('../api/client');
    await expect(makeRequest('/api/v1/projects')).rejects.toBeDefined();
    expect(auth.getServerAuthProfile()).toBeNull();
  });
  it('invalidates the backend before successful logout and retains state on failed logout', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session())).mockResolvedValueOnce(reply({}, 503))
      .mockResolvedValueOnce(reply({ loggedOut: true }));
    const auth = await import('../api/webSession'); await auth.restoreWebSession();
    await expect(auth.signOutWebSession()).rejects.toThrow('logout failed');
    expect(auth.getServerAuthProfile()).not.toBeNull();
    await auth.signOutWebSession();
    expect(vi.mocked(fetch).mock.calls[2][1]).toMatchObject({ method: 'DELETE', credentials: 'include',
      headers: { 'X-CSRF-Token': 'csrf-test' } });
    expect(auth.getServerAuthProfile()).toBeNull();
  });
  it('serializes logout behind in-flight login so a late cookie cannot resurrect the session', async () => {
    let settle!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }))
      .mockResolvedValueOnce(reply({ loggedOut: true }));
    const auth = await import('../api/webSession');
    const login = auth.signInServerEmail('scientist@example.test', 'synthetic-test-password');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const logout = auth.signOutWebSession();
    settle(reply(session())); await login; await logout;
    expect(auth.getServerAuthProfile()).toBeNull();
    expect(vi.mocked(fetch).mock.calls[1][1]?.method).toBe('DELETE');
  });
  it('does not accept an old restoration response after invalidation', async () => {
    let settle!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
    const auth = await import('../api/webSession'); const restoration = auth.restoreWebSession();
    auth.invalidateWebSession(); settle(reply(session()));
    await expect(restoration).rejects.toThrow('cancelled');
    expect(auth.getServerAuthProfile()).toBeNull();
  });
  it('keeps demo entry separate even if a profile uses a Google label', async () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    const auth = await import('../api/webSession');
    expect(auth.usesServerAuthentication()).toBe(false);
    await expect(auth.signInServerEmail('scientist@example.test', 'synthetic-test-password')).rejects.toThrow('server mode');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('discards application responses after account invalidation', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session()));
    const auth = await import('../api/webSession'); await auth.restoreWebSession();
    let settle!: (value: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
    const { makeRequest } = await import('../api/client');
    const request = makeRequest('/api/v1/projects');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    auth.invalidateWebSession(); settle(reply({ projects: [{ id: 'old-account-record' }] }));
    await expect(request).rejects.toMatchObject({ errorCode: 'AUTH_CONTEXT_CHANGED' });
  });
  it('discards a response when logout happens while its body is being parsed', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session()));
    const auth = await import('../api/webSession'); await auth.restoreWebSession();
    let settle!: (value: unknown) => void;
    const json = vi.fn(() => new Promise(resolve => { settle = resolve; }));
    vi.mocked(fetch).mockResolvedValueOnce({ ...reply({}), json } as Response);
    const { makeRequest } = await import('../api/client');
    const request = makeRequest('/api/v1/projects');
    await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(1));
    auth.invalidateWebSession(); settle({ projects: [{ id: 'old-account-record' }] });
    await expect(request).rejects.toMatchObject({ errorCode: 'AUTH_CONTEXT_CHANGED' });
  });
  it('adapts the actual backend organization membership contract', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(reply(session())).mockResolvedValueOnce(reply({ organizations: [
      { organizationId: 'organization-a', organizationName: 'Workspace', userId: 'internal-a', role: 'owner' },
    ] }));
    const { getOrganizations } = await import('../api/organizations');
    expect(await getOrganizations()).toEqual([{ id: 'organization-a', displayName: 'Workspace' }]);
  });
});
