import React from 'react';
import { Link } from 'react-router-dom';
import type { AgentLinkedNotebookEntry } from '../../data/agentInvestigationHandoffs';
import { getCanonicalAgentInvestigation, resolveAgentProjectLabel } from '../../data/agentInvestigationRepository';
import { AuthoredDraftSave, AuthoredRecordDiscovery } from './AuthoredRecordControls';

/**
 * Derives canonical workspace URL for a given technique, or returns null if unsupported.
 * URL query parameters are strictly encoded via URLSearchParams.
 */
export function getCanonicalWorkspaceDestination(
  technique: string | undefined,
  canonicalResult: { projectId?: string; datasetId?: string; runId?: string }
): string | null {
  if (!technique) return null;
  const normalized = technique.trim().toLowerCase();

  let basePath: string;
  if (normalized === 'xrd') basePath = '/workspace/xrd';
  else if (normalized === 'xps') basePath = '/workspace/xps';
  else if (normalized === 'ftir') basePath = '/workspace/ftir';
  else if (normalized === 'raman') basePath = '/workspace/raman';
  else if (normalized === 'multi') basePath = '/workspace/multi';
  else return null;

  const params = new URLSearchParams();
  if (canonicalResult.projectId) params.set('project', canonicalResult.projectId);
  params.set('source', 'user_uploaded');
  if (canonicalResult.datasetId) params.set('upload', canonicalResult.datasetId);
  if (canonicalResult.runId) params.set('canonicalRun', canonicalResult.runId);

  const queryString = params.toString();
  return queryString ? `${basePath}?${queryString}` : basePath;
}

/** Displays an evidence-based read-only view of a loaded archived investigation record. */
export function ArchivedInvestigationView({
  entry,
  destination,
}: {
  entry: AgentLinkedNotebookEntry;
  destination: 'Notebook' | 'Report';
}) {
  const record = getCanonicalAgentInvestigation(entry.agentInvestigationId);
  const sampleName = record?.binding.session.evidence.find(
    (e: any) => e.evidenceType === 'raw_spectrum'
  )?.data.sampleName;

  // Resolve scientific technique across persisted record, canonicalResult, and entry sections
  const resolvedTechnique =
    record?.technique ??
    (entry.canonicalResult as any)?.technique ??
    record?.binding?.submitted?.technique ??
    record?.binding?.source?.technique ??
    entry.sections
      .find((s) => s.heading === 'Source')
      ?.lines.find((l) => l.toLowerCase().startsWith('technique:'))
      ?.split(':')[1]
      ?.trim();

  const destinationLink = entry.canonicalResult
    ? getCanonicalWorkspaceDestination(resolvedTechnique, entry.canonicalResult)
    : null;

  const sections = entry.sections.map((section) =>
    section.heading === 'Source' && record
      ? {
          ...section,
          lines: section.lines.map((line) =>
            line.startsWith('Project context:')
              ? `Project context: ${resolveAgentProjectLabel(record.projectId, record.projectLabel)}`
              : line
          ),
        }
      : section
  );

  return (
    <main
      className="min-h-0 flex-1 overflow-y-auto bg-white p-6"
      aria-label={`Archived investigation ${destination.toLowerCase()}`}
    >
      <div className="mx-auto max-w-4xl">
        <div className="flex items-center gap-2">
          <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
            BOUNDED · ARCHIVED RECORD
          </span>
          <p className="text-sm text-slate-600">
            {destination} · Historical investigation record
          </p>
        </div>
        <h1 className="my-3 text-xl font-semibold text-slate-900">{entry.title}</h1>

        {destination === 'Report' && (
          <AuthoredDraftSave
            kind="report"
            reference={entry.canonicalResult}
            linkedClientRecordId={entry.id}
            payload={{
              id: `report-${entry.id}`,
              title: entry.title,
              sections: entry.sections,
              notebookEntryId: entry.id,
              agentInvestigationId: entry.agentInvestigationId,
            }}
          />
        )}

        <AuthoredRecordDiscovery
          kind={destination === 'Report' ? 'report' : 'notebook'}
          projectId={entry.projectId}
        />

        <p className="break-all text-sm text-slate-500 mt-2">
          Investigation ID: {entry.agentInvestigationId}
        </p>

        {entry.canonicalResult && (
          <p className="break-all text-sm text-slate-600 mt-1">
            Canonical scientific source: {entry.canonicalResult.resultId}; run{' '}
            {entry.canonicalResult.runId}; {entry.canonicalResult.featureCount} complete features.
            {destinationLink ? (
              <>
                {' '}
                <Link className="text-blue-700 underline" to={destinationLink}>
                  Open exact source result
                </Link>
              </>
            ) : null}
          </p>
        )}

        {typeof sampleName === 'string' && (
          <p className="text-sm text-slate-600 mt-1">Sample display name: {sampleName}</p>
        )}

        <div className="my-4">
          <span className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Read-only historical investigation view
          </span>
        </div>

        {sections.map((section) => (
          <section key={section.heading} className="border-t border-slate-200 py-4">
            <h2 className="mb-2 font-semibold text-slate-800">{section.heading}</h2>
            {section.lines.map((line, index) => (
              <p className="mb-2 break-words text-sm leading-6 text-slate-700" key={index}>
                {line}
              </p>
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}
