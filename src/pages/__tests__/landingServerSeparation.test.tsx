import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Landing from '../Landing';

const auth = vi.hoisted(() => ({ status: 'unauthenticated', signIn: vi.fn() }));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => auth,
}));

function renderLanding() {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/']}>
      <Landing />
    </MemoryRouter>,
  );
}

describe('Landing demo and server-build CTA separation', () => {
  beforeEach(() => {
    auth.status = 'unauthenticated';
    auth.signIn.mockClear();
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    vi.stubEnv('VITE_PUBLIC_DEMO_URL', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the read-only demo entry in the explicit demo build', () => {
    const html = renderLanding();
    expect(html).toContain('href="/dashboard?mode=demo"');
    expect(html).toContain('Try Interactive Preview');
  });

  it('sends unauthenticated server-build visitors to sign-in instead of a dead demo route', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    const html = renderLanding();
    expect(html).not.toContain('/dashboard?mode=demo');
    expect(html).toContain('href="/signin"');
    expect(html).toContain('Sign in to Workspace');
    expect(html).toContain('separately configured deployment');
  });

  it('opens the authenticated workspace from a server build when signed in', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    auth.status = 'authenticated';
    const html = renderLanding();
    expect(html).not.toContain('/dashboard?mode=demo');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('Open Workspace');
  });

  it('uses an explicit external demo deployment when configured for a server build', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    vi.stubEnv('VITE_PUBLIC_DEMO_URL', 'https://demo.example.test/dashboard?mode=demo');
    const html = renderLanding();
    expect(html).toContain('href="https://demo.example.test/dashboard?mode=demo"');
    expect(html).not.toContain('href="/dashboard?mode=demo"');
    expect(html).toContain('Try Interactive Preview');
  });

  it('ignores an unsafe configured demo URL and falls back to sign-in', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server');
    vi.stubEnv('VITE_PUBLIC_DEMO_URL', 'javascript:alert(1)');
    const html = renderLanding();
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="/signin"');
  });
});
