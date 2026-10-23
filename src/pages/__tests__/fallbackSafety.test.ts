import { describe, expect, it } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';

describe('Fallback Safety & Workflow Integrity', () => {
  it('ensures zero occurrences of createProcessingResultFromXrdDemo across all files in src/pages (excluding tests)', async () => {
    const pagesDir = resolve(process.cwd(), 'src/pages');
    const entries = await readdir(pagesDir, { withFileTypes: true });
    
    for (const entry of entries) {
      if (entry.isFile() && (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts'))) {
        const filePath = join(pagesDir, entry.name);
        const source = await readFile(filePath, 'utf8');
        expect(
          source,
          `File ${entry.name} should not contain createProcessingResultFromXrdDemo`
        ).not.toContain('createProcessingResultFromXrdDemo');
      }
    }
  });

  it('ensures NotebookLab does not contain silent demo fallback logic and renders EmptyStateCard for missing workflow', async () => {
    const notebookLabPath = resolve(process.cwd(), 'src/pages/NotebookLab.tsx');
    const source = await readFile(notebookLabPath, 'utf8');

    expect(source).not.toContain('createProcessingResultFromXrdDemo');
    expect(source).toContain('EmptyStateCard');
    expect(source).toContain('No linked notebook entry');
    expect(source).toContain('isUnknownProject');
  });

  it('ensures AgentDemo does not invoke createProcessingResultFromXrdDemo and renders EmptyStateCard for unknown projects', async () => {
    const agentDemoPath = resolve(process.cwd(), 'src/pages/AgentDemo.tsx');
    const source = await readFile(agentDemoPath, 'utf8');

    expect(source).not.toContain('createProcessingResultFromXrdDemo');
    expect(source).toContain('EmptyStateCard');
    expect(source).toContain('No Committed Scientific Workflow');
    expect(source).toContain('isUnknownProject');
    // Ensure automatic silent redirect/fallback to cu-fe2o4-spinel is removed
    expect(source).not.toContain('Project fallback activated: cu-fe2o4-spinel');
  });
});
