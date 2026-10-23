import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { WorkspaceSourceMetadata, nextWorkspaceReviewStatus } from '../ScientificAnalysisWorkspace';

const sha = 'a'.repeat(64);
describe('Scientific source metadata authority', () => {
  it.each([
    ['local', 'Local parser'], ['local_fallback', 'Local parser after backend failure'], ['backend', 'Backend parser'],
  ] as const)('shows recorded %s parsing without claiming backend validation or durable saving', (origin, label) => {
    const html = renderToStaticMarkup(<dl><WorkspaceSourceMetadata source={{ filename: 'supplied.xy', datasetSha256: sha,
      parserExecution: { origin, message: 'Parsing only' }, validationStatus: 'not_run' }} /></dl>);
    expect(html).toContain('supplied.xy'); expect(html).toContain(label);
    expect(html).toContain(`sha256:${sha}`); expect(html).toContain('Not run');
    expect(html).not.toContain('verified backend'); expect(html).not.toContain('immutable source');
  });
  it.each([undefined, null, '', 'not-a-hash'])('does not invent identity for missing/invalid hash %s', digest => {
    const html = renderToStaticMarkup(<dl><WorkspaceSourceMetadata source={{ filename: 'unknown.xy', datasetSha256: digest }} /></dl>);
    expect(html).toContain('Not recorded'); expect(html).not.toContain('sha256:');
    expect(html).not.toContain('Accepted'); expect(html).not.toContain('Validated');
  });
  it('manual status cycling never promotes an unvalidated upload to Validated', () => {
    let status: Parameters<typeof nextWorkspaceReviewStatus>[0] = 'Processed';
    for (let i = 0; i < 10; i++) {
      status = nextWorkspaceReviewStatus(status);
      expect(status).not.toBe('Validated');
      const html = renderToStaticMarkup(<dl><WorkspaceSourceMetadata source={{ filename: 'unvalidated.xy', validationStatus: 'not_run' }} /></dl>);
      expect(html).toContain('Not run'); expect(html).not.toContain('Validated');
    }
  });
  it('displays recorded validation without deriving it from a presentation status', () => {
    const html = renderToStaticMarkup(<dl><WorkspaceSourceMetadata source={{ filename: 'saved.xy', datasetSha256: sha,
      validationStatus: 'REVIEW_REQUIRED' }} /></dl>);
    expect(html).toContain('REVIEW_REQUIRED');
    expect(html).not.toContain('verified backend');
  });
});
