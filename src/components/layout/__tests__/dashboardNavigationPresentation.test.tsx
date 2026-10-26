import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DashboardLayout } from '../DashboardLayout';

vi.mock('../../../contexts/ProjectContext', () => ({ useProjectContext: () => null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({
  status: 'guest', isAuthenticated: false, user: null, signOut: vi.fn(), error: null,
}) }));

describe('Dashboard shared navigation presentation', () => {
  it('keeps existing destinations while showing sentence-case navigation labels', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    try {
      const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/dashboard']}>
        <DashboardLayout><p>Dashboard content</p></DashboardLayout>
      </MemoryRouter>);
      const nav = html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? '';
      expect(nav).toMatch(/href="\/demo\/agent\?project=cu-fe2o4-spinel"[^]*?>Agent workspace<\/span>/);
      expect(nav).toMatch(/href="\/notebook\?project=cu-fe2o4-spinel"[^]*?>Notebook lab<\/span>/);
      expect(html).toContain('Public beta');
      expect(html).not.toContain('Agent Workspace');
      expect(html).not.toContain('Notebook Lab');
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('keeps the Project from the current overview/evidence path in shared navigation', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    try {
      for (const path of ['/project/cufe2o4-sba15', '/project/cufe2o4-sba15/evidence']) {
        const html = renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><DashboardLayout><p>Project</p></DashboardLayout></MemoryRouter>);
        expect(html).toContain('/notebook?project=cufe2o4-sba15');
        expect(html).toContain('/reports?project=cufe2o4-sba15');
        expect(html).not.toContain('project=cu-fe2o4-spinel');
      }
    } finally { vi.unstubAllEnvs(); }
  });
  it('does not turn an unknown Project into enabled default-project destinations', () => {
    vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo');
    try {
      const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/project/not-a-project/evidence']}><DashboardLayout><p>Unavailable</p></DashboardLayout></MemoryRouter>);
      expect(html).toContain('Workspace unavailable for this project');
      expect(html).not.toContain('href="/workspace');
      expect(html).not.toContain('href="/notebook');
      expect(html).not.toContain('cu-fe2o4-spinel');
    } finally { vi.unstubAllEnvs(); }
  });

});
