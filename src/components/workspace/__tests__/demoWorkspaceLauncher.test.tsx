import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoWorkspaceLauncher } from '../DemoWorkspaceLauncher';
import { demoProjectRegistry } from '../../../data/demoProjectRegistry';
import { setRecordScope } from '../../../utils/recordNamespace';

vi.mock('../../layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => auth }));
const render = (query: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[`/workspace?${query}`]}><DemoWorkspaceLauncher /></MemoryRouter>);
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); auth.user = null; setRecordScope(null); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.unstubAllEnvs(); setRecordScope(null); });

describe('DG-01 Demo workspace operation entry', () => {
  it.each(demoProjectRegistry.map(project => project.id))('routes all operations for %s without inferring evidence availability', id => {
    localStorage.setItem('difaryx-analysis-sessions-v1', '[]');
    const before = localStorage.getItem('difaryx-analysis-sessions-v1');
    const html = render(`project=${id}`);
    for (const technique of ['xrd', 'xps', 'ftir', 'raman']) expect(html).toContain(`href="/workspace/${technique}?project=${id}&amp;mode=demo"`);
    expect(html).toContain(`href="/workspace/multi?project=${id}&amp;mode=demo"`);
    expect(html).toContain(`href="/project/${id}"`);
    expect(html).not.toContain('aria-label="Project sections"');
    expect(html).not.toMatch(/Evidence Available|No Dataset|techniques available|Validated|Reviewed/);
    expect(localStorage.getItem('difaryx-analysis-sessions-v1')).toBe(before);
    expect(localStorage.getItem('difaryx-demo-experiments')).toBeNull();
  });
  it('preserves literal Project names and does not attach the import destination to a Project', () => {
    const html = render('project=cufe2o4-sba15');
    expect(html).toContain('CuFe₂O₄/SBA-15');
    expect(html).not.toContain('SBA-₁₅');
    expect(html).toContain('href="/workspace?action=upload&amp;source=user_uploaded"');
    expect(html).not.toContain('action=upload&amp;source=user_uploaded&amp;project=');
  });
  it('normalizes the existing Project alias', () => {
    expect(render('project=cufe2o4')).toContain('href="/workspace/xrd?project=cu-fe2o4-spinel&amp;mode=demo"');
  });
  it('fails closed for an unknown Project instead of enabling another example', () => {
    const html = render('project=dg01-missing-project');
    expect(html).toContain('Project not found');
    expect(html).toContain('href="/dashboard"');
    expect(html).not.toContain('href="/workspace');
    expect(html).not.toContain('CuFe');
    expect(localStorage.length).toBe(0);
  });
  it('keeps the existing explicit User-mode Demo confirmation boundary', () => {
    auth.user = { id: 'synthetic-user' };
    expect(render('project=cufe2o4-sba15&mode=user')).toContain('Demo project requires Demo Mode');
  });
});
