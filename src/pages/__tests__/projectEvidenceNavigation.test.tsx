import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectEvidenceRegistry, projectEvidenceSourcePath } from '../AnalysisWorkspace';
import { QuickExperimentSetup } from '../../components/dashboard/QuickExperimentSetup';
import { setRecordScope } from '../../utils/recordNamespace';
import { ANALYSIS_SESSION_STORAGE_KEY, seedAnalysisSessions, getProjectEvidenceEntries } from '../../data/analysisSessions';

vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
const registry = (project: string) => renderToStaticMarkup(
  <MemoryRouter initialEntries={[`/project/${project}/evidence`]}><Routes>
    <Route path="/project/:projectId/evidence" element={<ProjectEvidenceRegistry />} />
  </Routes></MemoryRouter>,
);
beforeEach(() => { vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'demo'); setRecordScope(null); localStorage.clear(); });
afterEach(() => { vi.unstubAllEnvs(); setRecordScope(null); });

describe('DG-01 project navigation and association boundaries', () => {
  it('gives every enabled project section a real destination with the same normalized project', () => {
    const html = registry('cufe2o4');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(nav).toContain('href="/project/cu-fe2o4-spinel"');
    for (const path of ['workspace', 'notebook', 'demo/agent', 'reports']) {
      expect(nav).toContain(`href="/${path}?project=cu-fe2o4-spinel"`);
    }
    expect(nav).toMatch(/<a aria-current="page"[^>]+href="\/project\/cufe2o4\/evidence"/);
    expect(nav).not.toContain('<button');
  });
  it('does not substitute seeded project identity for an unknown project', () => {
    const html = registry('unknown-project');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(html).toContain('Project not found');
    expect(html).toContain('this project has no compatible context');
    expect(nav).toContain('disabled=""');
    expect(nav).not.toContain('cu-fe2o4-spinel');
    expect(html).toContain('No compatible linked source or project context');
    expect(html).not.toContain('href="/demo/agent?project=unknown-project"');
    expect(localStorage.length).toBe(0);
  });
  it('opens the exact linked Analysis for a session-only project and declares incompatible sections unavailable', () => {
    const source = JSON.stringify([{ ...structuredClone(seedAnalysisSessions[0]), analysisId: 'dg01-linked', projectId: 'session-only', projectName: 'Local specimen project' }]);
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, source);
    const html = registry('session-only');
    const nav = html.slice(html.indexOf('<nav aria-label="Project sections"'), html.indexOf('</nav>'));
    expect(html).toContain('Local specimen project');
    expect(nav).toContain('href="/analysis/session/dg01-linked"');
    expect(nav).toContain('Overview · Unavailable');
    expect(nav).not.toContain('cu-fe2o4-spinel');
    expect(localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)).toBe(source);
  });
  it('declares Standalone unavailable before continuation or any record creation', () => {
    const html = renderToStaticMarkup(<QuickExperimentSetup open onClose={() => {}} onContinue={() => { throw new Error('Unexpected continuation'); }} />);
    expect(html).toContain('Standalone experiment records are unavailable');
    expect(html).toMatch(/disabled=""[^>]*>Continue to Research Experiment Setup/);
    expect(localStorage.length).toBe(0);
  });
  it('disables row and linked-session destinations when the source catalog is empty', () => {
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, '[]');
    const html = registry('nife2o4');
    expect(html).toContain('Analysis Session missing or outside this Project');
    expect(html).not.toContain('href="/analysis/session/ANL-2024-000126');
    expect(html).toContain('Open in Analysis Workspace · Unavailable');
    // A genuine bundled source remains reachable independently of the removed session.
    expect(html).toContain('href="/workspace/xrd?project=nife2o4"');
    expect(localStorage.getItem(ANALYSIS_SESSION_STORAGE_KEY)).toBe('[]');
  });
  it.each(['foreign-project', undefined])('rejects a present source owned by %s rather than the displayed Project', projectId => {
    const sessions = seedAnalysisSessions.map(session => session.analysisId === 'ANL-2024-000126' ? { ...session, projectId } : session);
    localStorage.setItem(ANALYSIS_SESSION_STORAGE_KEY, JSON.stringify(sessions));
    expect(registry('nife2o4')).not.toContain('href="/analysis/session/ANL-2024-000126');
  });
  it('resolves exact source identity, Project and technique without redirecting to another source', () => {
    const entry = getProjectEvidenceEntries('nife2o4').find(item => item.sourceAnalysisId === 'ANL-2024-000126')!;
    expect(projectEvidenceSourcePath(entry, 'nife2o4', seedAnalysisSessions)).toBe('/analysis/session/ANL-2024-000126');
    expect(projectEvidenceSourcePath(entry, 'cofe2o4', seedAnalysisSessions)).toBeNull();
    expect(projectEvidenceSourcePath(entry, 'nife2o4', [])).toBeNull();
    expect(projectEvidenceSourcePath({ ...entry, technique: 'xrd' }, 'nife2o4', seedAnalysisSessions)).toBeNull();
    expect(projectEvidenceSourcePath(undefined, 'nife2o4', seedAnalysisSessions)).toBeNull();
  });
});
