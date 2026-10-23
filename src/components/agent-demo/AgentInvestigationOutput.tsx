import { Link } from 'react-router-dom';
import { getAgentInvestigationBacklink, type AgentLinkedNotebookEntry } from '../../data/agentInvestigationHandoffs';
import { getCanonicalAgentInvestigation, resolveAgentProjectLabel } from '../../data/agentInvestigationRepository';
import { AuthoredDraftSave, AuthoredRecordDiscovery } from '../workspace/AuthoredRecordControls';

/** Displays only an actually loaded Agent-linked output; ordinary notebooks/reports keep their own flow. */
export function AgentInvestigationOutput({ entry, destination }: { entry: AgentLinkedNotebookEntry; destination: 'Notebook' | 'Report' }) {
  const record = getCanonicalAgentInvestigation(entry.agentInvestigationId);
  const sampleName = record?.binding.session.evidence.find(e => e.evidenceType === 'raw_spectrum')?.data.sampleName;
  const sections = entry.sections.map(section => section.heading === 'Source' && record
    ? { ...section, lines: section.lines.map(line => line.startsWith('Project context:') ? `Project context: ${resolveAgentProjectLabel(record.projectId, record.projectLabel)}` : line) }
    : section);
  return <main className="min-h-0 flex-1 overflow-y-auto bg-white p-6" aria-label={`Agent investigation ${destination.toLowerCase()}`}>
    <div className="mx-auto max-w-4xl">
      <p className="text-sm text-slate-600">{destination} · Canonical Agent investigation · BOUNDED</p>
      <h1 className="my-3 text-xl font-semibold">{entry.title}</h1>
      {destination==='Report' && <AuthoredDraftSave kind="report" reference={entry.canonicalResult}
        linkedClientRecordId={entry.id} payload={{ id:`report-${entry.id}`, title:entry.title, sections:entry.sections,
          notebookEntryId:entry.id, agentInvestigationId:entry.agentInvestigationId }} />}
      <AuthoredRecordDiscovery kind={destination==='Report'?'report':'notebook'} projectId={entry.projectId}/>
      <p className="break-all text-sm">Investigation ID: {entry.agentInvestigationId}</p>
      {entry.canonicalResult && <p className="break-all text-sm">Canonical scientific source: {entry.canonicalResult.resultId}; run {entry.canonicalResult.runId}; {entry.canonicalResult.featureCount} complete features. <Link className="text-blue-700 underline" to={`/workspace/xrd?project=${entry.canonicalResult.projectId}&source=user_uploaded&upload=${entry.canonicalResult.datasetId}&canonicalRun=${entry.canonicalResult.runId}`}>Open exact source result</Link></p>}
      {typeof sampleName === 'string' && <p className="text-sm">Sample display name: {sampleName}</p>}
      <Link className="my-4 inline-block text-blue-700 underline" to={getAgentInvestigationBacklink(entry)!}>View source investigation</Link>
      {sections.map(section => <section key={section.heading} className="border-t border-slate-200 py-4">
        <h2 className="mb-2 font-semibold">{section.heading}</h2>
        {section.lines.map((line, index) => <p className="mb-2 break-words text-sm leading-6 text-slate-700" key={index}>{line}</p>)}
      </section>)}
    </div>
  </main>;
}
