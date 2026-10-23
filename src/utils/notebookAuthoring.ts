import { getDataset, getProcessingRun, type ProcessingRun } from '../data/demoProjects';
import { createNotebookEntryFromTechniqueRun, getNotebookEntry, getTechniqueRunNotebookEntryId, saveNotebookEntry, type NotebookEntry } from '../data/workflowPipeline';
import type { AnalysisSession } from '../data/analysisSessions';

export const RESEARCHER_OBSERVATIONS = 'Researcher observations (unvalidated)';
export const researcherObservations = (entry: NotebookEntry) =>
  entry.sections.find(section => section.heading === RESEARCHER_OBSERVATIONS)?.lines.join('\n') ?? '';

export interface NotebookAuthoringDraft {
  entry: NotebookEntry;
  base: NotebookEntry | null;
  sourceSnapshot: string;
}

function assertSource(run: ProcessingRun, entry?: NotebookEntry | null) {
  const dataset = getDataset(run.datasetId);
  if (!dataset || dataset.projectId !== run.projectId || dataset.technique !== run.technique
    || (entry && (entry.projectId !== run.projectId || entry.processingResultId !== run.id))) {
    throw new Error('The notebook and processing source do not match. Reopen the exact result from History.');
  }
  return dataset;
}

/** Explicit Add action only. No storage writes, synthetic sessions or scientific execution. */
export function beginNotebookAuthoring(run: ProcessingRun, selected: NotebookEntry | null, session: AnalysisSession | null = null): NotebookAuthoringDraft {
  const dataset = assertSource(run, selected);
  const current = getProcessingRun(run.id);
  if (!current || JSON.stringify(current) !== JSON.stringify(run)) throw new Error('The processing source changed or is unavailable. Reopen it before authoring.');
  if (session && (session.projectId !== run.projectId || session.technique !== run.technique.toLowerCase()
    || session.fileName !== dataset.fileName || !session.processingLog.includes(`[processing-run] ${run.id}`))) {
    throw new Error('The analysis session is not linked to this exact source.');
  }
  const base = getNotebookEntry(selected?.id ?? getTechniqueRunNotebookEntryId(run.id));
  assertSource(run, base);
  if (selected && !base) throw new Error('The selected notebook entry is no longer available. Reload before editing.');
  return {
    entry: base ?? createNotebookEntryFromTechniqueRun(run, session, dataset.fileName, { sourceFile: dataset.fileName }),
    base,
    sourceSnapshot: JSON.stringify(run),
  };
}

/** Save Entry is the sole write; existing storage performs verified readback. */
export function saveNotebookAuthoring(draft: NotebookAuthoringDraft, observations: string): NotebookEntry {
  const current = getProcessingRun(draft.entry.processingResultId);
  if (!current || JSON.stringify(current) !== draft.sourceSnapshot) throw new Error('The processing source changed or is unavailable. Your draft has not been saved.');
  assertSource(current, draft.entry);
  if (JSON.stringify(getNotebookEntry(draft.entry.id)) !== JSON.stringify(draft.base)) {
    throw new Error('The saved entry changed in another view. Reload before saving; your draft has not replaced it.');
  }
  const sections = draft.entry.sections.filter(section => section.heading !== RESEARCHER_OBSERVATIONS);
  const entry = { ...draft.entry, sections: [...sections, { heading: RESEARCHER_OBSERVATIONS, lines: observations === '' ? [] : observations.split('\n') }] };
  saveNotebookEntry(entry);
  return entry;
}
