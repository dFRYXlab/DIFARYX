import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

describe('NRH-R1: Report Safety & Export Integrity', () => {
  it('ensures synthetic upstream pipeline functions are not invoked in ReportBuilder', async () => {
    const source = await readFile(
      resolve(process.cwd(), 'src/pages/ReportBuilder.tsx'),
      'utf8',
    );
    expect(source).not.toContain('createProcessingResultFromXrdDemo');
    expect(source).not.toContain('refineDiscussionFromProcessing');
    expect(source).not.toContain('createNotebookEntryFromRefinement');
    expect(source).not.toContain('getLatestProcessingResult');
    expect(source).not.toContain('getLatestAgentDiscussionRefinement');
  });

  it('ensures direct raw uploaded-run bypass (localStorage difaryx.uploadedSignalRuns.v1) is removed', async () => {
    const source = await readFile(
      resolve(process.cwd(), 'src/pages/ReportBuilder.tsx'),
      'utf8',
    );
    expect(source).not.toContain('difaryx.uploadedSignalRuns.v1');
  });

  it('ensures fabricated AI simulated draft and Cobalt Ferrite confirmed narrative are removed', async () => {
    const source = await readFile(
      resolve(process.cwd(), 'src/pages/ReportBuilder.tsx'),
      'utf8',
    );
    expect(source).not.toContain('generateSimulatedAiDraft');
    expect(source).not.toContain('Cobalt Ferrite spinel structure is confirmed');
  });

  it('ensures reportVersion and reportStatus are neutral Draft without fixture readiness gating', async () => {
    const source = await readFile(
      resolve(process.cwd(), 'src/pages/ReportBuilder.tsx'),
      'utf8',
    );
    expect(source).toContain("const reportStatus = 'Draft';");
    expect(source).toContain("const reportVersion = 'Draft';");
    expect(source).not.toContain('reportReadiness / 20');
    expect(source).not.toContain('reportReadiness < 80');
  });

  it('ensures handleDraftWithAI gates strictly on committed workflowNotebookEntry', async () => {
    const source = await readFile(
      resolve(process.cwd(), 'src/pages/ReportBuilder.tsx'),
      'utf8',
    );
    expect(source).toContain('if (!workflowNotebookEntry)');
    expect(source).toContain('AI-assisted report drafting requires a committed upstream Notebook record');
  });

  it('ensures routes /reports and /report are registered in App.tsx', async () => {
    const appSource = await readFile(
      resolve(process.cwd(), 'src/App.tsx'),
      'utf8',
    );
    expect(appSource).toContain('path="/reports"');
    expect(appSource).toContain('path="/report"');
  });
});
