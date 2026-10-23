import type { AgentRunSession } from '../types/canonicalScientificRun';
import type { RamanProcessingResult } from '../agents/ramanAgent/types';

/** Same-session structural integrity, not scientific validation. */
export function assertRamanEvidenceIntegrity(session: AgentRunSession): void {
  const fail = (s: string): never => { throw new Error(`Raman provenance integrity: ${s}`); };
  const identity = session.sourceIdentity;
  if (!identity || identity.technique !== 'Raman' || !session.sourceDatasetIds?.includes(identity.datasetId)) fail('Missing exact source identity.');
  const ids = session.toolExecutions.map(t => t.toolExecutionId);
  if (ids.some(id => !id?.startsWith(`${session.runId}:tool:`)) || new Set(ids).size !== ids.length) fail('Missing, duplicate or cross-session invocation ID.');
  const runner = session.toolExecutions.find(t => t.toolName === 'runRamanProcessing' && t.status === 'completed');
  const result = runner?.outputs?.processing as RamanProcessingResult | undefined;
  if (!result?.peaks || !result.matches || !result.parametersUsed || !result.processingAlgorithmVersion) fail('Actual processing output missing.');
  const ledger = session.evidence.find(e => e.evidenceType === 'peak_table');
  const features = ledger?.data.peaks as Array<Record<string, unknown>> | undefined;
  if (!features || features.length !== result!.peaks.length || new Set(features.map(p => p.id)).size !== features.length) fail('Feature ledger differs from actual output.');
  features!.forEach((p, i) => {
    const a = result!.peaks[i];
    if (p.id !== `${session.runId}:feature:${i}` || p.outputIndex !== i || p.runnerPeakId !== a.id || p.position !== a.ramanShift || p.intensity !== a.intensity || p.rawIntensity !== a.rawIntensity || p.prominence !== a.prominence || p.fwhm !== a.fwhm || p.classification !== a.classification) fail('Feature measurement differs from producing output.');
  });
  const sourceTool = session.toolExecutions.find(t => t.toolName === 'validate_raman_source');
  const sourceOutput = sourceTool?.outputs?.source as Record<string, unknown> | undefined;
  for (const e of session.evidence) {
    const producer = session.toolExecutions.find(t => t.toolExecutionId === e.producingToolExecutionId);
    if (!producer || producer.status !== 'completed' || !e.outputKey || producer.outputs?.[e.outputKey] == null) fail('Evidence has no completed producing tool output.');
    if (producer!.inputSummary?.datasetId !== identity!.datasetId || producer!.inputSummary?.projectId !== identity!.projectId || e.technique !== 'raman' || e.data.datasetId !== identity!.datasetId || e.data.projectId !== identity!.projectId) fail('Source identity mismatch.');
    if (['peak_table', 'processed_spectrum', 'processing_limitations'].includes(e.evidenceType) && producer !== runner) fail('Wrong computation producer.');
    if (['raw_spectrum', 'input_eligibility'].includes(e.evidenceType) && producer !== sourceTool) fail('Wrong source producer.');
    if (['peak_table', 'raw_spectrum', 'processed_spectrum'].includes(e.evidenceType) && e.data.intensityUnit !== sourceOutput?.sourceIntensityUnit) fail('Intensity units differ from recorded source.');
    if (e.evidenceType === 'processed_spectrum' && (e.data.pointCount !== result!.signal.ramanShift.length || e.data.algorithmVersion !== result!.processingAlgorithmVersion || JSON.stringify(e.data.parametersUsed) !== JSON.stringify(result!.parametersUsed))) fail('Applied parameters or result identity mismatch.');
    if (e.evidenceType === 'reference_context') {
      if (e.data.featureEvidenceId !== ledger?.evidenceId) fail('Reference context cites missing feature evidence.');
      const matches = e.data.matches as Array<Record<string, unknown>>;
      if (!Array.isArray(matches) || matches.length !== result!.matches.length || JSON.stringify(matches) !== JSON.stringify(producer!.outputs![e.outputKey!])) fail('Reference context differs from producing output.');
      matches.forEach((m, i) => {
        const a = result!.matches[i], feature = features!.find(p => p.runnerPeakId === a.observedPeak.id);
        if (!feature || m.featureId !== feature.id || m.outputIndex !== i || m.runnerPeakId !== a.observedPeak.id || JSON.stringify(m.referenceMode) !== JSON.stringify(a.referenceMode) || m.overallScore !== a.overallScore || m.positionScore !== a.positionScore || m.widthScore !== a.widthScore || m.deltaFromCenter !== a.deltaFromCenter) fail('Orphan or altered reference match.');
      });
    }
  }
  if (session.claims.some(c => c.claimLevel === 'validated' || c.confidenceScore !== undefined)) fail('Screening cannot create validated claims or confidence.');
  if (session.decision.isSufficientEvidence || session.decision.screeningAssessment?.scientificValidation !== 'NOT_RUN') fail('Screening cannot establish scientific sufficiency.');
}
