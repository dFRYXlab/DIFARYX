import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectDetail from '../ProjectDetail';
import Dashboard from '../Dashboard';
import * as data from '../../data/demoProjects';
import { setRecordScope } from '../../utils/recordNamespace';

vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: any) => <main>{children}</main> }));
vi.mock('../../components/ui/Graph', () => ({ Graph: () => { throw new Error('Default overview must not generate/mount a graph'); } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../contexts/ProjectContext', () => ({ useProjectContext: () => null }));
function overview(id: string) { return renderToStaticMarkup(<MemoryRouter initialEntries={[`/project/${id}`]}><Routes><Route path="/project/:projectId" element={<ProjectDetail />} /></Routes></MemoryRouter>); }
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); setRecordScope(null); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); setRecordScope(null); });

describe('DG-01 discoverable Project overview', () => {
  it('opens each supported Dashboard Project in its own overview', () => {
    const html = renderToStaticMarkup(<MemoryRouter><Dashboard /></MemoryRouter>);
    for (const project of data.demoProjects) expect(html).toContain(`href="/project/${project.id}"`);
    expect(html).not.toContain('href="/workspace/analysis?project=');
    expect(localStorage.length).toBe(0);
  });
  it('shows the literal composite name, objective, next action and visible scientific boundaries', () => {
    const html = overview('cufe2o4-sba15');
    const defaultContent = html.slice(0, html.indexOf('<details'));
    expect(defaultContent).toContain('CuFe₂O₄/SBA-15');
    expect(html).not.toContain('SBA-₁₅');
    expect(defaultContent).toContain('Research objective');
    expect(defaultContent).toContain('Next step');
    expect(defaultContent).toContain('Ferrite loading uniformity');
    expect(defaultContent).toContain('reviewer approval are not established');
    expect(html).not.toContain('55%');
    expect(html).not.toContain('Confidence');
    expect(html).not.toContain('Workflow</span>');
    expect(html.match(/aria-label="Project sections"/g)).toHaveLength(1);
    expect(html).toContain('href="/project/cufe2o4-sba15/evidence"');
    expect(html).toMatch(/href="\/project\/cufe2o4-sba15\/evidence"[^>]*>Inspect evidence/);
    for (const destination of ['workspace', 'notebook', 'reports']) expect(html).toContain(`href="/${destination}?project=cufe2o4-sba15"`);
  });
  it.each(['NiFe2O4', 'SBA-15', 'CuFe₂O₄/SBA-15'])('does not infer formatting for the ordinary name %s', name => {
    vi.spyOn(data, 'getProject').mockReturnValue({ ...data.demoProjects[0], name });
    const html = overview(data.demoProjects[0].id);
    expect(html).toContain(`>${name}</h1>`);
  });
  it('separates the Spinel export checklist from unresolved scientific validation and human approval', () => {
    const project = data.demoProjects.find(item => item.id === 'cu-fe2o4-spinel')!;
    const before = structuredClone(project);
    expect(project.status).toBe('Report Ready');
    expect(project.reportReadiness.exportReady).toBe(true);
    expect(project.validationGaps.length).toBeGreaterThan(0);
    const html = overview(project.id);
    const defaultContent = html.slice(0, html.indexOf('<details'));
    expect(defaultContent).toContain('Demo export checklist: Ready');
    expect(defaultContent).not.toContain('Project status:');
    expect(defaultContent).not.toContain('Report Ready');
    expect(defaultContent).toContain('Validation needed');
    expect(defaultContent).toContain('Surface oxidation state not confirmed');
    expect(defaultContent).toContain('Phase purity claims limited');
    expect(defaultContent).toContain('scientific validation and reviewer approval are not established');
    expect(project).toEqual(before);
    expect(localStorage.length).toBe(0);
  });
  it('uses exportReady rather than a generic Demo status to present readiness', () => {
    const project = structuredClone(data.demoProjects[0]);
    project.status = 'Report Ready';
    project.reportReadiness.exportReady = false;
    vi.spyOn(data, 'getProject').mockReturnValue(project);
    const html = overview(project.id);
    expect(html).toContain('Demo export checklist: Not ready');
    expect(html).not.toContain('Project status:');
    expect(project.status).toBe('Report Ready');
  });
  it('keeps original scientific context in Details and does not mutate decisions or records', () => {
    const project = structuredClone(data.demoProjects[1]);
    project.nextDecisions.reverse();
    const before = structuredClone(project);
    vi.spyOn(data, 'getProject').mockReturnValue(project);
    const html = overview(project.id);
    expect(project).toEqual(before);
    expect(html).toContain(project.objective);
    expect(html).toContain(project.summary);
    for (const source of project.evidenceSources) expect(html).toContain(source.datasetLabel);
    expect(html).toContain('Scientific context and interpretation');
    expect(html).toContain('Example spectra and peak list');
    expect(html).toContain('Notebook and history');
    expect(localStorage.length).toBe(0);
  });
  it('normalizes an existing alias and fails closed for an unknown Project', () => {
    expect(overview('cufe2o4')).toContain('href="/project/cu-fe2o4-spinel/evidence"');
    const html = overview('unknown-dg01-project');
    expect(html).toContain('Project not found');
    expect(html).not.toContain('CuFe');
    expect(html).not.toContain('href="/workspace');
  });
});
