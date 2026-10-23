import { getDataset, getProcessingRun, type ProcessingRun } from '../data/demoProjects';
import { getAnalysisSession } from '../data/analysisSessions';
import { getNotebookEntry, getLatestNotebookEntry, getProcessingResult, getTechniqueRunNotebookEntryId, normalizeNotebookTemplateMode, type NotebookEntry } from '../data/workflowPipeline';
import { isAgentLinkedNotebookEntry } from '../data/agentInvestigationHandoffs';
import { getCanonicalAgentInvestigation } from '../data/agentInvestigationRepository';

/** Read-only resolution of existing Demo links. Never substitutes a latest record. */
export function resolveDemoWorkflowContext(params: URLSearchParams): {
  run: ProcessingRun | null; entry: NotebookEntry | null; error: string | null;
} {
  try {
  const projectId = params.get('project');
  const entryId = params.get('entry');
  const runId = params.get('run');
  const datasetId = params.get('dataset');
  const analysisId = params.get('analysis');
  const entry = entryId ? getNotebookEntry(entryId)
    : runId ? getNotebookEntry(getTechniqueRunNotebookEntryId(runId))
    : projectId ? getLatestNotebookEntry(projectId, params.has('template') ? normalizeNotebookTemplateMode(params.get('template')) : undefined) : null;
  const fail = (error: string) => ({ run: null, entry: null, error });
  if (entryId && !entry) return fail('The requested notebook entry is unavailable in this browser. It may belong to another browser or have been removed.');
  if (entry && projectId && entry.projectId !== projectId) return fail('The notebook entry does not belong to the selected project. Open it from its original project history.');
  // Agent handoffs have their own stored investigation contract, not a technique ProcessingRun.
  if (isAgentLinkedNotebookEntry(entry)) {
    const investigation = getCanonicalAgentInvestigation(entry.agentInvestigationId);
    if (!investigation || investigation.projectId !== entry.projectId
      || (datasetId && investigation.datasetId !== datasetId)
      || (runId && runId !== investigation.investigationId)
      || (params.has('canonicalRun') && investigation.binding.source.canonicalResult?.runId !== params.get('canonicalRun'))) {
      return fail('The saved investigation does not match this notebook, project or requested scientific source.');
    }
    return { run: null, entry, error: null };
  }
  const run = getProcessingRun(runId ?? entry?.processingResultId);
  if (runId && !run) return fail('The requested processing run is unavailable in this browser. Viewing this link has not rerun the analysis.');
  if (!run && entry) {
    const result = getProcessingResult(entry.processingResultId);
    if (!result || result.projectId !== entry.projectId) return fail('The processing record referenced by this notebook entry is unavailable. Its scientific content cannot be reopened.');
  }
  if (run) {
    if (!projectId || run.projectId !== projectId) return fail('The processing run does not match the selected project. Open the exact result from its project history.');
    if (datasetId && run.datasetId !== datasetId) return fail('The processing run does not reference the requested dataset.');
    if (entry && entry.processingResultId !== run.id) return fail('The notebook entry references a different processing run.');
    const dataset = getDataset(run.datasetId);
    if (!dataset || dataset.projectId !== run.projectId || dataset.technique !== run.technique) return fail('The source dataset for this processing run is unavailable or does not match the record.');
    if (analysisId) {
      const session = getAnalysisSession(analysisId);
      if (!session || session.projectId !== run.projectId || session.technique !== run.technique.toLowerCase()
        || session.fileName !== dataset.fileName || !session.processingLog.includes(`[processing-run] ${run.id}`)) {
        return fail('The requested analysis session is not linked to this exact processing run and source file.');
      }
    }
  } else if (datasetId || analysisId) {
    return fail('This link has no saved processing run for the requested source. Open an existing result from History.');
  }
  return { run, entry, error: null };
  } catch {
    return { run: null, entry: null, error: 'The saved scientific context could not be read. Existing browser records were not replaced. Reload to retry.' };
  }
}
