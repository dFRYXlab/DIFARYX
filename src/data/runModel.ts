import { getRecordStorage } from '../utils/recordNamespace';
import type { AnalysisModeId, CanonicalParameterContext } from './parameterDefinitions';

export interface AgentRun {
  id: string;
  projectId: string;
  createdAt: string;
  mission: string;
  workspaceParameters?: Record<string, Record<string, string | number | boolean | string[]>>;
  analysisMode?: AnalysisModeId;
  parameterContext?: CanonicalParameterContext;
  outputs: {
    phase: string;
    claimStatus?: 'strongly_supported' | 'supported' | 'partial' | 'inconclusive' | 'contradicted';
    confidence: number;
    confidenceLabel: string;
    evidence: string[];
    interpretation: string;
    caveats: string[];
    recommendations: string[];
    detectedPeaks?: Array<{
      position: number;
      intensity: number;
      label: string;
    }>;
    selectedDatasets: string[];
  };
}

const RUNS_KEY = 'difaryx_runs';

export function saveRun(run: AgentRun): void {
  const runs = getAllRuns();
  const existingIndex = runs.findIndex((r) => r.id === run.id);
  
  if (existingIndex >= 0) {
    runs[existingIndex] = run;
  } else {
    runs.push(run);
  }
  
  getRecordStorage().setItem(RUNS_KEY, JSON.stringify(runs));
}

export function getRun(runId: string): AgentRun | null {
  const runs = getAllRuns();
  return runs.find((r) => r.id === runId) ?? null;
}

export function getAllRuns(): AgentRun[] {
  try {
    const stored = getRecordStorage().getItem(RUNS_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

export function getRunsByProject(projectId: string): AgentRun[] {
  return getAllRuns().filter((r) => r.projectId === projectId);
}

export function deleteRun(runId: string): void {
  const runs = getAllRuns().filter((r) => r.id !== runId);
  getRecordStorage().setItem(RUNS_KEY, JSON.stringify(runs));
}

export function generateRunId(): string {
  return `run-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
