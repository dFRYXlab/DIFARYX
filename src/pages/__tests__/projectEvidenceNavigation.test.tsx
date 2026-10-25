import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectEvidenceRegistry } from '../AnalysisWorkspace';
import { QuickExperimentSetup } from '../../components/dashboard/QuickExperimentSetup';
import { setRecordScope } from '../../utils/recordNamespace';
import { ANALYSIS_SESSION_STORAGE_KEY, seedAnalysisSessions } from '../../data/analysisSessions';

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
});
