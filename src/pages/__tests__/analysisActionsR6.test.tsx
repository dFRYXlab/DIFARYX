import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisSessionPage } from '../AnalysisWorkspace';
import { ANALYSIS_SESSION_STORAGE_KEY, seedAnalysisSessions } from '../../data/analysisSessions';
import { scopedRecordKey, setRecordScope } from '../../utils/recordNamespace';
const context = vi.hoisted(() => ({ org: 'org-a', user: 'a', memberUser: null as string | null }));
vi.mock('../../services/api/webSession', async importOriginal => ({ ...await importOriginal<typeof import('../../services/api/webSession')>(), userIdForOrganization: (org: string) => org === context.org ? context.memberUser ?? context.user : null }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { userId: context.user } }) }));
vi.mock('../../contexts/ProjectContext', () => ({ useProjectContext: () => ({ organization: { activeOrganizationId: context.org }, projects: [] }) }));
vi.mock('../../components/layout/DashboardLayout', () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
let records: Map<string, string>;
const page = (path: string) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes><Route path="/analysis/session/:analysisId/:action" element={<AnalysisSessionPage />} /></Routes></MemoryRouter>);
beforeEach(() => {
  context.org = 'org-a'; context.user = 'a'; context.memberUser = null; records = new Map();
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => records.get(key) ?? null } });
  vi.stubEnv('VITE_WORKSPACE_DATA_MODE', 'server'); setRecordScope({ userId: 'a', organizationId: 'org-a' });
  const fixture = { ...structuredClone(seedAnalysisSessions[0]), analysisId: 'local-r6', source: 'user_uploaded', uploadedRunId: 'dataset-a', projectId: 'project-a', versions: [] };
  records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), JSON.stringify([fixture]));
});
afterEach(() => { setRecordScope(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe('mounted existing nested actions (SSR, no runtime effects)', () => {
  it.each(['save', 'attach', 'export', 'versions'])('retains the %s direct-entry intent and honest local scope', action => {
    const html = page('/analysis/session/local-r6/' + action);
    expect(html).toContain('— ' + action); expect(html).toContain('do not save, overwrite or delete canonical Dataset/Run/Result');
  });
  it.each(['save', 'attach', 'export', 'versions'])('shows a missing local target for %s rather than false success', action => {
    expect(page('/analysis/session/missing/' + action)).toContain('Local session unavailable');
  });
  it('keeps selected Run and source Project in navigation/export rather than silently choosing latest', () => {
    const html = page('/analysis/session/local-r6/export?canonicalRun=old-run');
    expect(html).toContain('selected Run old-run'); expect(html).toContain('/versions?canonicalRun=old-run');
    expect(html).toContain('project=project-a&amp;canonicalRun=old-run');
  });
  it('surfaces corrupt catalog read with Retry instead of a missing-session empty state', () => {
    records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), '{bad'); const html = page('/analysis/session/local-r6/save');
    expect(html).toContain('role="alert"'); expect(html).toContain('Retry local catalog'); expect(html).not.toContain('Local session unavailable');
  });
  it('does not show a previous account/organization presentation during context transition', () => {
    context.org = 'org-b'; const org = page('/analysis/session/local-r6/save');
    expect(org).toContain('ownership is not ready'); expect(org).not.toContain('Save current session');
    context.org = 'org-a'; context.user = 'b'; expect(page('/analysis/session/local-r6/export')).not.toContain('raw CSV');
  });
  it('accepts the verified organization membership identity when it differs from the primary profile', () => {
    const raw = records.get(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY))!;
    context.org = 'org-b'; context.memberUser = 'member-b';
    setRecordScope({ userId: 'member-b', organizationId: 'org-b' });
    records.set(scopedRecordKey(ANALYSIS_SESSION_STORAGE_KEY), raw);
    const html = page('/analysis/session/local-r6/versions');
    expect(html).toContain('Local presentation versions');
    expect(html).not.toContain('ownership is not ready');
  });
});
