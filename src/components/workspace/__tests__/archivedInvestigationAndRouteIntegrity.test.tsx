import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import {
  ArchivedInvestigationView,
  getCanonicalWorkspaceDestination,
} from '../ArchivedInvestigationView';
import type { AgentLinkedNotebookEntry } from '../../../data/agentInvestigationHandoffs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const mockInvestigationFixture: AgentLinkedNotebookEntry = {
  id: 'notebook-inv-cu-fe2o4-001',
  projectId: 'cu-fe2o4-spinel',
  agentInvestigationId: 'inv-cu-fe2o4-20261106-001',
  title: 'CuFe2O4 Spinel Ferrite Structure Characterization',
  createdAt: '2026-11-06T12:00:00.000Z',
  updatedAt: '2026-11-06T12:05:00.000Z',
  sourceType: 'agent_investigation',
  sections: [
    {
      heading: 'Source',
      lines: [
        'Technique: XRD',
        'Dataset: xrd-cu-fe2o4-spinel',
        'Project context: CuFe2O4 Spinel Nanoparticles',
      ],
    },
    {
      heading: 'Interpretation',
      lines: [
        'Detected peaks at 30.2, 35.5, 43.3, 57.2, and 62.8 deg 2-theta.',
        'Primary phase match: Tetragonal CuFe2O4 (COD: 96-900-5842).',
      ],
    },
    {
      heading: 'Validation',
      lines: [
        'Raman verification identified active A1g vibrational mode at 685 cm-1.',
        'XPS Cu 2p satellite features confirm Cu(II) oxidation state.',
      ],
    },
    {
      heading: 'Decision',
      lines: [
        'Spinel ferrite structure confirmed with secondary phase trace below 2%.',
      ],
    },
  ],
  canonicalResult: {
    resultId: 'res-xrd-cu-fe2o4-001',
    runId: 'run-xrd-20261106-001',
    datasetId: 'xrd-cu-fe2o4-spinel',
    projectId: 'cu-fe2o4-spinel',
    technique: 'XRD',
    featureCount: 5,
  },
};

describe('Historical Data Compatibility & Route Isolation Verification', () => {
  it('renders historical investigation in Notebook view with evidence-based read-only cards', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ArchivedInvestigationView
          entry={mockInvestigationFixture}
          destination="Notebook"
        />
      </MemoryRouter>
    );

    // Verify badges and labels
    expect(html).toContain('BOUNDED');
    expect(html).toContain('ARCHIVED RECORD');
    expect(html).toContain('Read-only historical investigation view');
    expect(html).toContain('Historical investigation record');
    expect(html).toContain('Notebook');

    // Verify title and metadata
    expect(html).toContain('CuFe2O4 Spinel Ferrite Structure Characterization');
    expect(html).toContain('Investigation ID: inv-cu-fe2o4-20261106-001');

    // Verify sections and findings
    expect(html).toContain('Source');
    expect(html).toContain('Interpretation');
    expect(html).toContain('Validation');
    expect(html).toContain('Decision');
    expect(html).toContain('Tetragonal CuFe2O4 (COD: 96-900-5842)');

    // Verify reopening provenance link
    expect(html).toContain('Open exact source result');
    expect(html).toContain('/workspace/xrd?project=cu-fe2o4-spinel');
    expect(html).toContain('upload=xrd-cu-fe2o4-spinel');
    expect(html).toContain('canonicalRun=run-xrd-20261106-001');
  });

  it('renders historical investigation in Report view with draft save integration', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ArchivedInvestigationView
          entry={mockInvestigationFixture}
          destination="Report"
        />
      </MemoryRouter>
    );

    expect(html).toContain('Report · Historical investigation record');
    expect(html).toContain('Read-only historical investigation view');
    expect(html).toContain(mockInvestigationFixture.title);
  });

  it('derives canonical workspace destinations dynamically across XRD, XPS, FTIR, Raman, and MULTI', () => {
    const res = { projectId: 'proj-1', datasetId: 'ds-1', runId: 'run-1' };

    expect(getCanonicalWorkspaceDestination('XRD', res)).toBe(
      '/workspace/xrd?project=proj-1&source=user_uploaded&upload=ds-1&canonicalRun=run-1'
    );
    expect(getCanonicalWorkspaceDestination('XPS', res)).toBe(
      '/workspace/xps?project=proj-1&source=user_uploaded&upload=ds-1&canonicalRun=run-1'
    );
    expect(getCanonicalWorkspaceDestination('FTIR', res)).toBe(
      '/workspace/ftir?project=proj-1&source=user_uploaded&upload=ds-1&canonicalRun=run-1'
    );
    expect(getCanonicalWorkspaceDestination('Raman', res)).toBe(
      '/workspace/raman?project=proj-1&source=user_uploaded&upload=ds-1&canonicalRun=run-1'
    );
    expect(getCanonicalWorkspaceDestination('MULTI', res)).toBe(
      '/workspace/multi?project=proj-1&source=user_uploaded&upload=ds-1&canonicalRun=run-1'
    );
  });

  it('properly encodes special characters in URL query parameters', () => {
    const specialRes = {
      projectId: 'proj space & hash #1',
      datasetId: 'ds+2026/test?value',
      runId: 'run=100 & 200',
    };
    const dest = getCanonicalWorkspaceDestination('XPS', specialRes);
    expect(dest).toBe(
      '/workspace/xps?project=proj+space+%26+hash+%231&source=user_uploaded&upload=ds%2B2026%2Ftest%3Fvalue&canonicalRun=run%3D100+%26+200'
    );
  });

  it('safely fails closed and suppresses links for unsupported or undefined techniques without inventing routes', () => {
    const res = { projectId: 'proj-1', datasetId: 'ds-1', runId: 'run-1' };
    expect(getCanonicalWorkspaceDestination('AFM', res)).toBeNull();
    expect(getCanonicalWorkspaceDestination('NMR', res)).toBeNull();
    expect(getCanonicalWorkspaceDestination(undefined, res)).toBeNull();

    // Verify component rendering when technique is unsupported
    const unsupportedFixture: AgentLinkedNotebookEntry = {
      ...mockInvestigationFixture,
      id: 'notebook-inv-unsupported',
      canonicalResult: {
        ...mockInvestigationFixture.canonicalResult!,
        technique: 'UNKNOWN_TECHNIQUE',
      },
      sections: [
        {
          heading: 'Source',
          lines: ['Technique: UNKNOWN_TECHNIQUE', 'Dataset: ds-unknown'],
        },
      ],
    };

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ArchivedInvestigationView entry={unsupportedFixture} destination="Notebook" />
      </MemoryRouter>
    );

    // Text metadata is preserved
    expect(html).toContain('Canonical scientific source:');
    // But no invalid or invented link is rendered
    expect(html).not.toContain('Open exact source result');
    expect(html).not.toContain('/workspace/UNKNOWN_TECHNIQUE');
  });

  it('confirms complete route decoupling in App.tsx', async () => {
    const appSource = await readFile(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).not.toMatch(/path=["']\/agent["']/);
    expect(appSource).not.toMatch(/path=["']\/demo\/agent["']/);
    expect(appSource).not.toContain('AgentWorkspace');
    expect(appSource).not.toContain('AgentDemo');
  });

  it('confirms navigation decoupling in DashboardLayout.tsx', async () => {
    const layoutSource = await readFile(
      resolve(process.cwd(), 'src/components/layout/DashboardLayout.tsx'),
      'utf8'
    );
    expect(layoutSource).not.toContain('/demo/agent');
    expect(layoutSource).not.toContain('Agent workspace');
  });

  it('confirms landing page and launcher decoupling', async () => {
    const landingSource = await readFile(resolve(process.cwd(), 'src/pages/Landing.tsx'), 'utf8');
    expect(landingSource).not.toContain('AgentDemoSection');

    const navbarSource = await readFile(
      resolve(process.cwd(), 'src/components/landing/Navbar.tsx'),
      'utf8'
    );
    expect(navbarSource).not.toContain('/demo/agent');
    expect(navbarSource).not.toContain('Agent Demo');

    const launcherSource = await readFile(
      resolve(process.cwd(), 'src/components/workspace/DemoWorkspaceLauncher.tsx'),
      'utf8'
    );
    expect(launcherSource).not.toContain('Send to Agent');
  });
});
