import type { AgentRunSession } from '../types/canonicalScientificRun';
import type { FtirProcessingResult } from '../agents/ftirAgent/types';

/** Structural same-session verification is separate from scientific validity. */
export function assertFtirEvidenceIntegrity(session: AgentRunSession): void {
  const fail = (message: string): never => { throw new Error(`FTIR provenance integrity: ${message}`); };
  const identity = session.sourceIdentity;
  if (!identity || identity.technique !== 'FTIR' || !session.sourceDatasetIds?.includes(identity.datasetId)) fail('Missing exact dataset identity.');
  const ids = session.toolExecutions.map(t => t.toolExecutionId);
  if (ids.some(id => !id?.startsWith(`${session.runId}:tool:`)) || new Set(ids).size !== ids.length) fail('Missing, duplicate or cross-session invocation ID.');
  const runner = session.toolExecutions.find(t => t.toolName === 'runFtirProcessing' && t.status === 'completed');
  const result = runner?.outputs?.processing as FtirProcessingResult | undefined;
  if (!result?.bands || !result.matches || !result.parametersUsed || !result.processingAlgorithmVersion) fail('Actual processing output missing.');
  const bandEvidence = session.evidence.find(e => e.evidenceType === 'peak_table');
  const features = bandEvidence?.data.peaks as Array<Record<string, unknown>> | undefined;
  if (!features || features.length !== result!.bands.length || new Set(features.map(p => p.id)).size !== features.length) fail('Feature ledger does not match returned bands.');
  features!.forEach((p, i) => {
    const band = result!.bands[i];
    if (p.id !== `${session.runId}:feature:${i}` || p.outputIndex !== i || p.runnerBandId !== band.id || p.position !== band.wavenumber
      || p.intensity !== band.intensity || p.rawIntensity !== band.rawIntensity || p.prominence !== band.prominence || p.fwhm !== band.fwhm || p.classification !== band.classification) fail('Feature measurement differs from its producing output.');
  });
  for (const e of session.evidence) {
    const producer = session.toolExecutions.find(t => t.toolExecutionId === e.producingToolExecutionId);
    if (!producer || producer.status !== 'completed' || !e.outputKey || producer.outputs?.[e.outputKey] == null) fail('Evidence has no completed producing tool output.');
    if (producer!.inputSummary?.datasetId !== identity!.datasetId || producer!.inputSummary?.projectId !== identity!.projectId
      || e.technique !== 'ftir' || e.data.datasetId !== identity!.datasetId || e.data.projectId !== identity!.projectId) fail('Evidence source identity mismatch.');
    if (['peak_table', 'processed_spectrum', 'processing_limitations'].includes(e.evidenceType) && producer !== runner) fail('Computation evidence linked to the wrong producer.');
    if (e.evidenceType === 'processed_spectrum' && (JSON.stringify(e.data.parametersUsed) !== JSON.stringify(result!.parametersUsed)
      || e.data.pointCount !== result!.signal.wavenumber.length || e.data.algorithmVersion !== result!.processingAlgorithmVersion)) fail('Applied parameters or result identity mismatch.');
    if (e.evidenceType === 'reference_context') {
      if (e.data.featureEvidenceId !== bandEvidence?.evidenceId) fail('Reference context cites a missing feature evidence record.');
      const matches = e.data.matches as Array<Record<string, unknown>>;
      if (!Array.isArray(matches) || JSON.stringify(matches) !== JSON.stringify(producer!.outputs![e.outputKey!]) || matches.length !== result!.matches.length) fail('Reference context differs from producing output.');
      matches.forEach((m, i) => {
        const actual = result!.matches[i], feature = features!.find(f => f.runnerBandId === actual.observedBand.id);
        if (!feature || m.featureId !== feature.id || m.outputIndex !== i || m.runnerBandId !== actual.observedBand.id
          || JSON.stringify(m.referenceRange) !== JSON.stringify(actual.referenceRange) || m.overallScore !== actual.overallScore
          || m.positionScore !== actual.positionScore || m.widthScore !== actual.widthScore || m.deltaFromCenter !== actual.deltaFromCenter) fail('Orphan or modified reference match.');
      });
    }
  }
  if (session.claims.some(c => c.claimLevel === 'validated' || c.confidenceScore !== undefined)) fail('Screening cannot create validated claims or confidence.');
  if (session.decision.isSufficientEvidence || session.decision.screeningAssessment?.scientificValidation !== 'NOT_RUN') fail('Screening completion cannot claim scientific sufficiency.');
}
