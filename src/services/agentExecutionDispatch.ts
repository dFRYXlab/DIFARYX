import { executeAgentInvestigation, type OrchestrationCallbacks } from './agentOrchestrator';
import { executeXpsSurveyInvestigation, type XpsSurveyParams } from './xpsSurveyInvestigation';
import { executeFtirInvestigation, type FtirInvestigationParams } from './ftirInvestigation';
import { executeRamanInvestigation, type RamanInvestigationParams } from './ramanInvestigation';
import type { CanonicalRunSource } from '../components/agent-demo/agentRunFoundation';
import type { XrdProcessingParams } from '../agents/xrdAgent/runner';

export type WorkspaceInvestigationRequest =
  | { technique: 'XRD'; source: CanonicalRunSource; objective: string; params?: XrdProcessingParams; sampleName?: string }
  | { technique: 'XPS'; source: CanonicalRunSource; objective: string; params?: XpsSurveyParams }
  | { technique: 'FTIR'; source: CanonicalRunSource; objective: string; params?: FtirInvestigationParams }
  | { technique: 'Raman'; source: CanonicalRunSource; objective: string; params?: RamanInvestigationParams };

/** Dispatch pure execution only. Saving and technique workspace commit handlers are deliberately absent. */
export async function executeWorkspaceInvestigation(request: WorkspaceInvestigationRequest, callbacks?: OrchestrationCallbacks) {
  if (request.source.technique !== request.technique) throw new Error('Requested technique does not match the exact source.');
  if (request.technique === 'XPS') return executeXpsSurveyInvestigation(request.source, request.objective, { params: request.params, callbacks });
  if (request.technique === 'FTIR') return executeFtirInvestigation(request.source, request.objective, { params: request.params, callbacks });
  if (request.technique === 'Raman') return executeRamanInvestigation(request.source, request.objective, { params: request.params, callbacks });
  if (request.technique !== 'XRD') throw new Error('Agent execution is unavailable for this technique.');
  return executeAgentInvestigation(request.objective, { datasetId: request.source.datasetId, sampleName: request.sampleName ?? request.source.sampleIdentity,
    sourceLabel: request.source.sourceLabel, dataPoints: request.source.dataPoints.map(p => ({ ...p })) }, {
    params: request.params, callbacks, datasetProvenance: `Exact source: ${request.source.datasetId} · ${request.source.sourceLabel}`,
  });
}
