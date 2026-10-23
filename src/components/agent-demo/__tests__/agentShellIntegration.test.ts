import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

describe('Agent shell integration', () => {
  it('mounts Agent Mode inside the existing DashboardLayout', async () => {
    const source = await readFile(resolve(process.cwd(), 'src/pages/AgentWorkspace.tsx'), 'utf8');
    expect(source).toContain("from '../components/layout/DashboardLayout'");
    expect(source).toContain('<DashboardLayout>');
    expect(source).not.toContain('AgentDemo');
    expect(source).toContain('<AgentInvestigation');
  });

  it('keeps all required DIFARYX destinations registered', async () => {
    const source = await readFile(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    [
      '/dashboard',
      '/project/:projectId',
      '/workspace/xrd',
      '/workspace/xps',
      '/workspace/ftir',
      '/workspace/raman',
      '/notebook',
      '/reports',
      '/history',
      '/settings',
    ].forEach((path) => expect(source).toContain(`path="${path}"`));
  });

  it('uses the shared Workspace upload flow for new Agent data', async () => {
    const source = await readFile(resolve(process.cwd(), 'src/pages/AgentWorkspace.tsx'), 'utf8');
    expect(source).toContain("/workspace?action=upload&source=user_uploaded&next=agent");
  });
});
