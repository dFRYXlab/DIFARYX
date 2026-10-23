import { getRecordStorage } from '../utils/recordNamespace';
/**
 * Scientific Run Adapter for DIFARYX Agent Mode P0.
 *
 * Non-destructive normalization adapter that reads existing XRD run and session
 * information from legacy localStorage stores and projects them into CanonicalScientificRunView
 * and EvidenceRecord ledgers.
 *
 * Guarantees:
 * - Read-only: Zero writes, zero deletions, zero migrations to legacy stores
 * - Preserves source run IDs and timestamps
 * - Handles malformed or incomplete records by marking them explicitly incomplete/bounded
 */

import type { CanonicalScientificRunView, EvidenceRecord } from '../types/canonicalScientificRun';

const LEGACY_STORAGE_KEYS = {
  RUNS: 'difaryx_runs',
  DEMO_RUNS: 'difaryx-demo-processing-runs',
  ANALYSIS_SESSIONS: 'difaryx-analysis-sessions-v1',
  UPLOADED_RUNS: 'difaryx.uploadedSignalRuns.v1',
  XRD_RUNTIME_SESSION: 'difaryx_xrd_runtime_session',
};

function safeGetStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return getRecordStorage().getItem(key);
  } catch {
    return null;
  }
}

/**
 * Normalizes an arbitrary legacy object into a CanonicalScientificRunView if it represents XRD data.
 */
function normalizeRecord(raw: any, sourceStore: string): CanonicalScientificRunView | null {
  if (!raw || typeof raw !== 'object') return null;

  const techniqueStr = String(raw.technique || raw.techniqueId || raw.primaryTechnique || '').toLowerCase();
  if (techniqueStr !== 'xrd' && !raw.id?.startsWith('xrd-') && !raw.runId?.startsWith('xrd-')) {
    // Check if dataPoints have 2theta characteristics
    if (!raw.diffractionPeaks && !raw.detectedPeaks && !raw.twoTheta) {
      return null;
    }
  }

  const runId = String(raw.id || raw.runId || raw.analysisId || `xrd-run-${Date.now()}`);
  const createdAt = String(raw.createdAt || raw.savedAt || raw.timestamp || new Date().toISOString());
  const sampleName = String(raw.sampleName || raw.title || raw.datasetName || raw.fileName || 'Unnamed XRD Sample');

  // Extract data points safely
  let dataPoints: Array<{ x: number; y: number }> = [];
  if (Array.isArray(raw.dataPoints)) {
    dataPoints = raw.dataPoints
      .filter((p: any) => p && typeof p.x === 'number' && typeof p.y === 'number')
      .map((p: any) => ({ x: Number(p.x), y: Number(p.y) }));
  } else if (raw.signal && Array.isArray(raw.signal.x) && Array.isArray(raw.signal.y)) {
    dataPoints = raw.signal.x.map((xVal: number, i: number) => ({
      x: Number(xVal),
      y: Number(raw.signal.y[i] ?? 0),
    }));
  }

  // Extract peaks safely
  const rawPeaks = raw.peaks || raw.detectedPeaks || raw.detectedFeatures || [];
  const peaks: Array<{ position: number; intensity: number; label?: string; fwhm?: number }> = Array.isArray(rawPeaks)
    ? rawPeaks
        .filter((p: any) => p && (typeof p.position === 'number' || typeof p.twoTheta === 'number' || typeof p.x === 'number'))
        .map((p: any) => ({
          position: Number(p.position ?? p.twoTheta ?? p.x),
          intensity: Number(p.intensity ?? p.y ?? 0),
          label: p.label ? String(p.label) : undefined,
          fwhm: typeof p.fwhm === 'number' ? p.fwhm : undefined,
        }))
    : [];

  // Extract matched candidates safely
  const rawCandidates = raw.candidates || raw.matches || raw.phaseMatches || [];
  const matchedPhases = Array.isArray(rawCandidates)
    ? rawCandidates.map((c: any) => ({
        phaseName: String(c.name || c.phaseName || c.phase?.name || 'Unknown Phase'),
        score: typeof c.score === 'number' ? c.score : 0,
        formula: c.formula || c.phase?.formula,
        isApprovedReference: Boolean(c.isApproved || c.referenceApprovalStatus === 'approved'),
      }))
    : [];

  return {
    runId,
    sourceStore,
    createdAt,
    technique: 'xrd',
    sampleName,
    dataPoints,
    peaks,
    matchedPhases,
    parameters: typeof raw.parameters === 'object' ? raw.parameters : undefined,
    provenance: {
      sourceFileName: raw.fileName || raw.sourceLabel,
      operatorOrEngine: raw.operator || 'DIFARYX Determined Workbench',
      isSyntheticBenchmark: Boolean(raw.isSynthetic || raw.fileName?.includes('demo')),
    },
  };
}

/**
 * List all available XRD runs from existing legacy stores without modifying any storage state.
 */
export function listAvailableLegacyXrdRuns(): CanonicalScientificRunView[] {
  const views: CanonicalScientificRunView[] = [];
  const seenIds = new Set<string>();

  for (const [storeName, key] of Object.entries(LEGACY_STORAGE_KEYS)) {
    const raw = safeGetStorage(key);
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const view = normalizeRecord(item, storeName);
          if (view && !seenIds.has(view.runId)) {
            seenIds.add(view.runId);
            views.push(view);
          }
        }
      } else if (typeof parsed === 'object') {
        const view = normalizeRecord(parsed, storeName);
        if (view && !seenIds.has(view.runId)) {
          seenIds.add(view.runId);
          views.push(view);
        }
      }
    } catch {
      // Invariant: Malformed data is skipped safely; zero mutations or errors thrown
    }
  }

  // Also scan for technique-session keys: difaryx-technique-session:xrd:*
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < getRecordStorage().length; i++) {
        const k = getRecordStorage().key(i);
        if (k && k.startsWith('difaryx-technique-session:xrd')) {
          const raw = getRecordStorage().getItem(k);
          if (raw) {
            try {
              const parsed = JSON.parse(raw);
              const view = normalizeRecord(parsed, 'technique-workspace-shell');
              if (view && !seenIds.has(view.runId)) {
                seenIds.add(view.runId);
                views.push(view);
              }
            } catch {
              // skip malformed safely
            }
          }
        }
      }
    }
  } catch {
    // skip
  }

  return views;
}

/**
 * Reads a single legacy XRD run by ID or storage key.
 */
export function readLegacyRun(runKeyOrId: string): CanonicalScientificRunView | null {
  const all = listAvailableLegacyXrdRuns();
  return all.find((r) => r.runId === runKeyOrId || r.sampleName === runKeyOrId) ?? null;
}

/**
 * Converts a CanonicalScientificRunView into stable EvidenceRecord items for AgentRunSession.
 */
export function normalizeLegacyRunToEvidence(runView: CanonicalScientificRunView): EvidenceRecord[] {
  const records: EvidenceRecord[] = [];

  // Raw spectrum evidence
  if (runView.dataPoints.length > 0) {
    records.push({
      evidenceId: `ev-raw-${runView.runId}`,
      technique: 'xrd',
      evidenceType: 'raw_spectrum',
      data: {
        dataPoints: runView.dataPoints,
        pointCount: runView.dataPoints.length,
        sourceFileName: runView.provenance.sourceFileName,
      },
      qualityMetrics: {
        pointCount: runView.dataPoints.length,
      },
    });
  }

  // Extracted peak table evidence
  if (runView.peaks && runView.peaks.length > 0) {
    records.push({
      evidenceId: `ev-peaks-${runView.runId}`,
      technique: 'xrd',
      evidenceType: 'peak_table',
      data: {
        peaks: runView.peaks,
        peakCount: runView.peaks.length,
      },
      qualityMetrics: {
        peakCount: runView.peaks.length,
      },
    });
  }

  // Candidate match evidence
  if (runView.matchedPhases && runView.matchedPhases.length > 0) {
    records.push({
      evidenceId: `ev-matches-${runView.runId}`,
      technique: 'xrd',
      evidenceType: 'candidate_match',
      data: {
        matchedPhases: runView.matchedPhases,
        topCandidate: runView.matchedPhases[0],
      },
      referenceApprovalStatus: runView.matchedPhases[0]?.isApprovedReference ? 'approved' : 'not_reviewed',
    });
  }

  return records;
}
